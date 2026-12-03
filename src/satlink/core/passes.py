from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

import numpy as np
import pandas as pd
from skyfield.api import EarthSatellite, wgs84

from satlink.core.timescale import get_timescale


def _as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class PassPredictor:
    def __init__(self, name: str, line1: str, line2: str):
        self.ts = get_timescale()
        self.satellite = EarthSatellite(line1, line2, name, self.ts)

    def _station(self, lat: float, lon: float, alt_m: float):
        if not -90.0 <= lat <= 90.0:
            raise ValueError("La latitud debe estar entre -90° y 90°.")
        if not -180.0 <= lon <= 180.0:
            raise ValueError("La longitud debe estar entre -180° y 180°.")
        return wgs84.latlon(lat, lon, elevation_m=alt_m)

    def current_look_angles(
        self, lat: float, lon: float, alt_m: float = 0.0, when: Optional[datetime] = None
    ) -> Dict:
        """Elevación, azimut y distancia del satélite en un instante (por defecto, ahora)."""
        station = self._station(lat, lon, alt_m)
        when = _as_utc(when) if when else datetime.now(timezone.utc)
        alt, az, dist = (self.satellite - station).at(self.ts.from_datetime(when)).altaz()
        return {
            "elevation": float(alt.degrees),
            "azimuth": float(az.degrees),
            "range_km": float(dist.km),
        }

    def predict_passes(
        self,
        lat: float,
        lon: float,
        alt_m: float = 0.0,
        days: float = 3,
        min_elevation_deg: float = 10.0,
        start: Optional[datetime] = None,
        lookback_minutes: float = 30.0,
    ) -> List[Dict]:
        """
        Pases sobre la estación terrestre en `days` días a partir de `start` (ahora).

        Se incluye el pase que está en curso: la búsqueda arranca `lookback_minutes`
        antes y solo se descartan los pases que ya terminaron.
        """
        station = self._station(lat, lon, alt_m)
        now = _as_utc(start) if start else datetime.now(timezone.utc)
        window_start = now - timedelta(minutes=lookback_minutes)
        t0 = self.ts.from_datetime(window_start)
        t1 = self.ts.from_datetime(now + timedelta(days=days))

        times, events = self.satellite.find_events(
            station, t0, t1, altitude_degrees=min_elevation_deg
        )
        if len(times) == 0:
            return []

        alt, az, dist = (self.satellite - station).at(times).altaz()
        alts, azs, dists = alt.degrees, az.degrees, dist.km
        datetimes = times.utc_datetime()

        passes: List[Dict] = []
        current: Optional[Dict] = None
        for i, event in enumerate(events):
            dt = datetimes[i]
            if event == 0:  # AOS
                current = {"aos_time": dt, "aos_azimuth": float(azs[i])}
            elif event == 1:  # culminación
                if current is None:  # el pase ya estaba en curso al inicio de la ventana
                    first_alt, first_az, _ = (self.satellite - station).at(t0).altaz()
                    current = {"aos_time": window_start, "aos_azimuth": float(first_az.degrees)}
                current["max_el_time"] = dt
                current["max_elevation"] = float(alts[i])
                current["max_el_azimuth"] = float(azs[i])
                current["min_range_km"] = float(dists[i])
            elif event == 2 and current is not None:  # LOS
                if "max_elevation" not in current:
                    continue
                current["los_time"] = dt
                current["los_azimuth"] = float(azs[i])
                current["duration_seconds"] = (dt - current["aos_time"]).total_seconds()
                if dt > now:
                    passes.append(current)
                current = None
        return passes

    def get_pass_trajectory(
        self,
        lat: float,
        lon: float,
        aos_time: datetime,
        los_time: datetime,
        step_seconds: int = 5,
        alt_m: float = 0.0,
    ) -> pd.DataFrame:
        """
        Puntos (azimut, elevación, distancia, velocidad radial) durante un pase,
        para el skyplot, el Doppler y el balance de enlace.
        """
        station = self._station(lat, lon, alt_m)
        start = _as_utc(aos_time).timestamp()
        end = _as_utc(los_time).timestamp()
        if end <= start:
            raise ValueError("LOS debe ser posterior a AOS.")
        timestamps = np.append(np.arange(start, end, max(1, step_seconds)), end)
        t_start = self.ts.from_datetime(_as_utc(aos_time))
        times = self.ts.tt_jd(t_start.tt + (timestamps - start) / 86400.0)
        alt, az, dist = (self.satellite - station).at(times).altaz()
        range_km = dist.km
        return pd.DataFrame(
            {
                "datetime": pd.to_datetime(timestamps, unit="s", utc=True),
                "elevation": alt.degrees,
                "azimuth": az.degrees,
                "range_km": range_km,
                "range_rate_km_s": np.gradient(range_km, timestamps),
            }
        )
