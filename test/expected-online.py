"""
Expected hours and weekdays for test/online-lists.test.ts, and totals and lists for
test/listenbrainz-count.test.ts, worked out without any app code.
Run: python3 test/expected-online.py > test/expected-online.json && pnpm exec biome format --write test/expected-online.json

The account: moment i is i * 29 min after 30 December 2025, 00:00 UTC, up to 22 December 2026, 12:00 UTC.
It is a play when (i * 7) % 24 is below its hour in UTC, so evenings have more plays than mornings.
Play number n (0 is the oldest) is song n * n % 97, by artist song % 13, on album song % 26.
"""
import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
FIRST = datetime(2025, 12, 30, tzinfo=timezone.utc)
LAST = datetime(2026, 12, 22, 12, tzinfo=timezone.utc)

plays, t, i = [], FIRST, 0
while t <= LAST:
    if i * 7 % 24 < t.hour:
        plays.append(t)
    t, i = t + timedelta(minutes=29), i + 1

PERIODS = {
    "all-time": lambda d: True,
    "this-year": lambda d: d.year == 2026,
    "last-month": lambda d: (d.year, d.month) == (2026, 11),
}


def expected(zone: str) -> dict:
    local = [p.astimezone(ZoneInfo(zone)) for p in plays]
    out = {}
    for name, inside in PERIODS.items():
        mine = [d for d in local if inside(d)]
        out[name] = {
            "hours": [sum(d.hour == h for d in mine) for h in range(24)],
            "weekdays": [sum(d.weekday() == w for d in mine) for w in range(7)],
        }
    return out


# Tuesday, 22 December 2026, 12:30 UTC is the 22nd in all four zones, and the week began on Monday the 21st.
TOTALS = {
    "today": lambda d: str(d.date()) == "2026-12-22",
    "this-week": lambda d: str(d.date()) >= "2026-12-21",
    "this-month": lambda d: (d.year, d.month) == (2026, 12),
    "last-4-weeks": lambda d: str(d.date()) >= "2026-11-25",
    **PERIODS,
}


def totals(zone: str) -> dict:
    local = [(p.astimezone(ZoneInfo(zone)), n * n % 97) for n, p in enumerate(plays)]
    out = {}
    for name, inside in TOTALS.items():
        mine = [(d, song) for d, song in local if inside(d)]
        songs = Counter(song for _, song in mine)
        out[name] = {
            "plays": len(mine),
            "days": len({d.date() for d, _ in mine}),
            "songs": len(songs),
            "topSongs": sorted(songs.values(), reverse=True)[:5],
            "artists": {f"Artist {a}": n for a, n in sorted(Counter(song % 13 for _, song in mine).items())},
            "topAlbums": sorted(Counter(song % 26 for _, song in mine).values(), reverse=True)[:5],
        }
    return out


print(json.dumps({"plays": len(plays), "zones": {z: expected(z) for z in ZONES}, "totals": {z: totals(z) for z in ZONES}}))
