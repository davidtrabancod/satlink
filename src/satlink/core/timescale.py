"""Shared Skyfield timescale (loading it is slow, so it is created only once)."""

from functools import lru_cache

from skyfield.api import load


@lru_cache(maxsize=1)
def get_timescale():
    return load.timescale()
