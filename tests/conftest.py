import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

TLE_DIR = Path(__file__).resolve().parents[1] / "src" / "satlink" / "core" / "assets" / "tle"


@pytest.fixture(scope="session")
def iss():
    record = json.loads((TLE_DIR / "stations.json").read_text(encoding="utf-8"))
    sat = next(s for s in record["satellites"] if s["name"].startswith("ISS"))
    sat = dict(sat)
    sat["epoch"] = datetime.fromtimestamp(record["fetched_at"], timezone.utc)
    return sat
