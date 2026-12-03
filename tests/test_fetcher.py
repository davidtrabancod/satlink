import json

import pytest

from satlink.core import fetcher

TLE_TEXT = """ISS (ZARYA)
1 25544U 98067A   26291.50000000  .00010000  00000-0  18000-3 0  9990
2 25544  51.6400 100.0000 0005000  90.0000 270.0000 15.50000000 10000
BROKEN
1 bad
"""


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path))
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    fetcher._failed_fetch_until.clear()
    yield
    fetcher._failed_fetch_until.clear()


class FakeResponse:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


def test_download_parses_only_valid_triplets(monkeypatch):
    monkeypatch.setattr(fetcher.requests, "get", lambda *a, **k: FakeResponse(TLE_TEXT))
    sats = fetcher._download_tles("stations")
    assert [s["name"] for s in sats] == ["ISS (ZARYA)"]


def test_network_failure_falls_back_to_bundled_snapshot(monkeypatch):
    def boom(*a, **k):
        raise fetcher.requests.ConnectionError("offline")

    monkeypatch.setattr(fetcher.requests, "get", boom)
    sats = fetcher.fetch_tle_by_group("stations")
    assert sats and all(s["_tle_stale"] and s["_tle_source"] == "bundled" for s in sats)


def test_failure_is_remembered_and_not_retried(monkeypatch):
    calls = []

    def boom(*a, **k):
        calls.append(1)
        raise fetcher.requests.ConnectionError("offline")

    monkeypatch.setattr(fetcher.requests, "get", boom)
    fetcher.fetch_tle_by_group("stations")
    fetcher.fetch_tle_by_group("stations")
    assert len(calls) == 1


def test_fresh_download_is_cached_on_disk(monkeypatch):
    monkeypatch.setattr(fetcher.requests, "get", lambda *a, **k: FakeResponse(TLE_TEXT))
    assert fetcher.fetch_tle_by_group("stations")[0]["name"] == "ISS (ZARYA)"
    cached = json.loads(fetcher._cache_path("stations").read_text(encoding="utf-8"))
    assert cached["satellites"][0]["name"] == "ISS (ZARYA)"


@pytest.mark.parametrize("bad", ["../etc/passwd", "a/b", "", "x" * 100])
def test_invalid_group_name_is_rejected(bad):
    with pytest.raises(ValueError):
        fetcher.fetch_tle_by_group(bad)
