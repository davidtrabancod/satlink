from datetime import timedelta

import pytest

from satlink.core.passes import PassPredictor

GIJON = (43.5357, -5.6615, 10.0)


@pytest.fixture(scope="module")
def predictor(iss):
    return PassPredictor(iss["name"], iss["line1"], iss["line2"])


def test_passes_are_ordered_and_consistent(predictor, iss):
    passes = predictor.predict_passes(*GIJON, days=2, min_elevation_deg=10, start=iss["epoch"])
    assert passes
    for p in passes:
        assert p["aos_time"] < p["max_el_time"] < p["los_time"]
        assert p["max_elevation"] >= 10
        assert 0 < p["duration_seconds"] < 20 * 60
        assert p["los_time"] > iss["epoch"]
    assert [p["aos_time"] for p in passes] == sorted(p["aos_time"] for p in passes)


def test_pass_in_progress_is_included(predictor, iss):
    first = predictor.predict_passes(*GIJON, days=2, min_elevation_deg=10, start=iss["epoch"])[0]
    mid = first["aos_time"] + (first["los_time"] - first["aos_time"]) / 2
    passes = predictor.predict_passes(*GIJON, days=1, min_elevation_deg=10, start=mid)
    assert passes[0]["aos_time"] <= mid < passes[0]["los_time"]


def test_finished_pass_is_dropped(predictor, iss):
    first = predictor.predict_passes(*GIJON, days=2, min_elevation_deg=10, start=iss["epoch"])[0]
    passes = predictor.predict_passes(
        *GIJON, days=1, min_elevation_deg=10, start=first["los_time"] + timedelta(seconds=30)
    )
    assert all(p["los_time"] > first["los_time"] for p in passes)


def test_higher_mask_gives_fewer_passes(predictor, iss):
    low = predictor.predict_passes(*GIJON, days=3, min_elevation_deg=5, start=iss["epoch"])
    high = predictor.predict_passes(*GIJON, days=3, min_elevation_deg=30, start=iss["epoch"])
    assert len(high) < len(low)


def test_trajectory_includes_both_ends_and_range_rate(predictor, iss):
    p = predictor.predict_passes(*GIJON, days=2, start=iss["epoch"])[0]
    traj = predictor.get_pass_trajectory(*GIJON[:2], p["aos_time"], p["los_time"], alt_m=GIJON[2])
    tolerance = timedelta(milliseconds=1)
    assert abs(traj["datetime"].iloc[0] - p["aos_time"]) < tolerance
    assert abs(traj["datetime"].iloc[-1] - p["los_time"]) < tolerance
    assert traj["range_rate_km_s"].iloc[0] < 0 < traj["range_rate_km_s"].iloc[-1]
    assert traj["elevation"].max() == pytest.approx(p["max_elevation"], abs=1.0)


def test_trajectory_rejects_inverted_interval(predictor, iss):
    with pytest.raises(ValueError):
        predictor.get_pass_trajectory(0, 0, iss["epoch"], iss["epoch"] - timedelta(minutes=1))


@pytest.mark.parametrize("lat,lon", [(91, 0), (-91, 0), (0, 181), (0, -181)])
def test_invalid_coordinates_raise(predictor, iss, lat, lon):
    with pytest.raises(ValueError):
        predictor.predict_passes(lat, lon, start=iss["epoch"])
