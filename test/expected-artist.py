"""
Expected numbers for test/artist.test.ts, worked out without any app code.
Run: python3 test/expected-artist.py > test/expected-artist.json

The history: entry i starts i * 9 h 41 min after 1 March 2016, 00:00 UTC, up to 22 December 2026,
18:00 UTC. Every 11th entry is a skip. The artist has every 5th entry, and in 2019 every 2nd.
A play lasts 200 s for the artist and 100 s for everyone else.
"""
import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
FIRST = datetime(2016, 3, 1, tzinfo=timezone.utc)
NOW = datetime(2026, 12, 22, 18, tzinfo=timezone.utc)
STEP = timedelta(hours=9, minutes=41)


def expected(zone: str) -> dict:
    tz = ZoneInfo(zone)
    theirs, others, t, i = [], 0, FIRST, 0
    while t <= NOW:
        if i % 11:
            if i % 5 == 0 or (t.year == 2019 and i % 2 == 0):
                theirs.append(t)
            else:
                others += 1
        t, i = t + STEP, i + 1
    local = [p.astimezone(tz) for p in theirs]
    months = Counter(p.strftime("%Y-%m") for p in local)
    quarters = Counter(f"{p.year}-{(p.month - 1) // 3 + 1}" for p in local)
    year, last = local[0].year, NOW.astimezone(tz)
    keys = [f"{y}-{m:02}" for y in range(year, last.year + 1) for m in range(1, 13)]
    keys = [k for k in keys if local[0].strftime("%Y-%m") <= k <= last.strftime("%Y-%m")]
    return {
        "plays": len(theirs),
        "share": len(theirs) * 200 / (len(theirs) * 200 + others * 100),
        "months": [[k, months[k]] for k in keys],
        "quarters": [quarters[k] for k in sorted({f"{k[:4]}-{(int(k[5:]) - 1) // 3 + 1}" for k in keys})],
        "hundredth": int(theirs[99].timestamp() * 1000),
        "thousandth": int(theirs[999].timestamp() * 1000),
        "thisYear": sum(p.year == 2026 for p in local),
        "november": months["2026-11"],
        "today": sum(p.date() == last.date() for p in local),
    }


print(json.dumps({z: expected(z) for z in ZONES}))
