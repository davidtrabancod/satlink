from datetime import datetime, timezone

import numpy as np
import pandas as pd
from skyfield.api import EarthSatellite, wgs84

from satlink.core.timescale import get_timescale

# Radio medio de la Tierra en kilómetros (aproximado, para visualización)
EARTH_RADIUS_KM = 6371.0


def latlon_to_cartesian(lat_deg, lon_deg, alt_km=0.0, r_earth: float = EARTH_RADIUS_KM):
    """
    Convierte latitud, longitud y altitud a coordenadas cartesianas 3D ECEF (km).
    Soporta tanto valores escalares como arrays de NumPy.
    """
    lat_rad = np.radians(lat_deg)
    lon_rad = np.radians(lon_deg)
    r = r_earth + alt_km
    x = r * np.cos(lat_rad) * np.cos(lon_rad)
    y = r * np.cos(lat_rad) * np.sin(lon_rad)
    z = r * np.sin(lat_rad)
    return x, y, z


def _as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class OrbitPropagator:
    def __init__(self, name: str, line1: str, line2: str):
        self.ts = get_timescale()
        self.satellite = EarthSatellite(line1, line2, name, self.ts)

    def get_current_state(self, dt: datetime = None) -> dict:
        """Estado del satélite: latitud, longitud, altitud y velocidad."""
        dt = _as_utc(dt) if dt else datetime.now(timezone.utc)
        geocentric = self.satellite.at(self.ts.from_datetime(dt))
        subpoint = wgs84.subpoint(geocentric)
        speed = float(np.linalg.norm(geocentric.velocity.km_per_s))
        lat = float(subpoint.latitude.degrees)
        if not np.isfinite(lat) or not np.isfinite(speed):
            raise ValueError(
                f"No se puede propagar {self.satellite.name}: el TLE ha decaído o es inválido."
            )
        return {
            "name": self.satellite.name,
            "datetime": dt,
            "latitude": lat,
            "longitude": float(subpoint.longitude.degrees),
            "altitude_km": float(subpoint.elevation.km),
            "speed_km_s": speed,
        }

    def get_ground_track(
        self,
        dt: datetime = None,
        minutes_past: int = 45,
        minutes_future: int = 45,
        step_seconds: int = 60,
    ) -> pd.DataFrame:
        """Trayectoria sobre la superficie (pasado y futuro) para mapa 2D y globo 3D."""
        dt = _as_utc(dt) if dt else datetime.now(timezone.utc)
        center = dt.timestamp()
        timestamps = np.arange(
            center - minutes_past * 60, center + minutes_future * 60 + step_seconds, step_seconds
        )
        t0 = self.ts.from_datetime(dt)
        times = self.ts.tt_jd(t0.tt + (timestamps - center) / 86400.0)
        subpoints = wgs84.subpoint(self.satellite.at(times))
        return pd.DataFrame(
            {
                "timestamp_ms": (timestamps * 1000).astype("int64"),
                "datetime": pd.to_datetime(timestamps, unit="s", utc=True),
                "latitude": subpoints.latitude.degrees,
                "longitude": subpoints.longitude.degrees,
                "altitude_km": subpoints.elevation.km,
            }
        )
