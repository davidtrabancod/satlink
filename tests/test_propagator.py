import numpy as np
import pytest

from satlink.core.propagator import OrbitPropagator, latlon_to_cartesian


def test_current_state_is_plausible_for_iss(iss):
    state = OrbitPropagator(iss["name"], iss["line1"], iss["line2"]).get_current_state(iss["epoch"])
    assert -52 <= state["latitude"] <= 52
    assert -180 <= state["longitude"] <= 180
    assert 350 < state["altitude_km"] < 460
    assert 7.5 < state["speed_km_s"] < 7.8


def test_naive_datetime_is_treated_as_utc(iss):
    prop = OrbitPropagator(iss["name"], iss["line1"], iss["line2"])
    aware = prop.get_current_state(iss["epoch"])
    naive = prop.get_current_state(iss["epoch"].replace(tzinfo=None))
    assert aware["latitude"] == pytest.approx(naive["latitude"])


def test_ground_track_shape_and_columns(iss):
    track = OrbitPropagator(iss["name"], iss["line1"], iss["line2"]).get_ground_track(
        iss["epoch"], minutes_past=10, minutes_future=10, step_seconds=60
    )
    assert len(track) == 21
    assert {"timestamp_ms", "datetime", "latitude", "longitude", "altitude_km"} <= set(track.columns)
    assert track["timestamp_ms"].is_monotonic_increasing
    assert track["latitude"].between(-90, 90).all()


def test_latlon_to_cartesian_known_points():
    x, y, z = latlon_to_cartesian(0, 0, 0, r_earth=1.0)
    assert (x, y, z) == pytest.approx((1, 0, 0))
    x, y, z = latlon_to_cartesian(90, 0, 100, r_earth=6000)
    assert z == pytest.approx(6100)
    x, y, z = latlon_to_cartesian(np.array([0.0, 90.0]), np.array([90.0, 0.0]), 0, r_earth=1.0)
    assert np.allclose(np.linalg.norm([x, y, z], axis=0), 1.0)
