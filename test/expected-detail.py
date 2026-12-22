"""
Expected numbers for test/detail.test.ts, worked out without any app code.
Run: python3 test/expected-detail.py > test/expected-detail.json

The history: entry i starts i * 7 h 13 min after 1 March 2024, 00:00 UTC, up to 22 December 2026,
18:00 UTC. Every 11th entry is a skip. Entry i is song i % 9, by "Even" when i % 5 is 0, 2 or 4. An even i // 9 is the
release on "Early Album", an odd one the release on "Late Album". Entry i plays (100 + i % 60) s.
"""
import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
FIRST = datetime(2024, 3, 1, tzinfo=timezone.utc)
NOW = datetime(2026, 12, 22, 18, tzinfo=timezone.utc)
STEP = timedelta(hours=7, minutes=13)


def numbers(rows: list, zone: str) -> dict:
    local = [t.astimezone(ZoneInfo(zone)) for _, t in rows]
    now = NOW.astimezone(ZoneInfo(zone))
    periods = {
        "all-time": lambda t: True,
        "this-year": lambda t: t.year == 2026,
        "this-month": lambda t: (t.year, t.month) == (2026, 12),
        "last-month": lambda t: (t.year, t.month) == (2026, 11),
        # 22 December 2026 is a Tuesday.
        "this-week": lambda t: t.date() >= now.date() - timedelta(days=1),
        "today": lambda t: t.date() == now.date(),
    }
    hours = Counter(t.hour for t in local)
    return {
        "first": int(rows[0][1].timestamp() * 1000),
        "last": int(rows[-1][1].timestamp() * 1000),
        "hours": [hours[h] for h in range(24)],
        "months": sorted(Counter(t.strftime("%Y-%m") for t in local).items()),
        "periods": {
            name: [sum(map(inside, local)), sum(100 + i % 60 for (i, _), t in zip(rows, local) if inside(t)) * 1000]
            for name, inside in periods.items()
        },
    }


entries, t, i = [], FIRST, 0
while t <= NOW:
    entries.append((i, t))
    t, i = t + STEP, i + 1
song = [(i, t) for i, t in entries if i % 9 == 4 and i % 5 % 2 == 0]
album = [(i, t) for i, t in entries if (i // 9) % 2 == 1 and i % 5 % 2 == 0]
heard = [e for e in album if e[0] % 11]
songs = Counter(f"Song {i % 9}" for i, _ in heard)
print(
    json.dumps(
        {
            z: {
                "song": numbers([e for e in song if e[0] % 11], z),
                "skips": sum(i % 11 == 0 for i, _ in song),
                "album": numbers(heard, z),
                "songs": sorted(songs.items()),
            }
            for z in ZONES
        }
    )
)
