"""
Expected numbers for test/genre-detail.test.ts, counted play by play without any app code.
Run: python3 test/expected-genre-detail.py > test/expected-genre-detail.json

The history: entry i starts i * 5 h 47 min after 1 March 2024, 00:00 UTC, up to 22 December 2026, 18:00 UTC.
Every 13th entry is a skip, every 7th a private session. Entry i is by ARTISTS[(i * i + i // 7) % 5], song i % 4,
and plays (90 + i % 50) s. "Late" is first heard in entry 1000: before that its entries are by "None".
"""
import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
FIRST = datetime(2024, 3, 1, tzinfo=timezone.utc)
NOW = datetime(2026, 12, 22, 18, tzinfo=timezone.utc)
STEP = timedelta(hours=5, minutes=47)
ARTISTS = {"Both": {"indie", "pop"}, "Indie": {"indie"}, "Late": {"late"}, "None": set(), "Pop": {"pop"}}
names = list(ARTISTS)

plays = []
i = 0
while FIRST + i * STEP <= NOW:
    artist = names[(i * i + i // 7) % 5]
    if artist == "Late" and i < 1000:
        artist = "None"
    if i % 13:
        plays.append((FIRST + i * STEP, artist, f"Song {i % 4}", 90 + i % 50, i % 7 == 0))
    i += 1


def numbers(zone: str, genre: str, private: bool) -> dict:
    local = [(t.astimezone(ZoneInfo(zone)), a, s, sec) for t, a, s, sec, p in plays if private or not p]
    theirs = [p for p in local if genre in ARTISTS[p[1]]]
    year = [p for p in theirs if p[0].year == 2025]
    songs = Counter(f"{s} - {a}" for _, a, s, _ in year)
    time = Counter()
    for _, a, s, sec in year:
        time[f"{s} - {a}"] += sec
    everyone = Counter(t.strftime("%Y-%m") for t, *_ in local)
    months = Counter(t.strftime("%Y-%m") for t, *_ in theirs)
    first = min(months)
    return {
        "first": int(theirs[0][0].timestamp() * 1000),
        "last": int(theirs[-1][0].timestamp() * 1000),
        "months": [[m, months[m], everyone[m]] for m in sorted(everyone) if m >= first],
        "songs2025": dict(sorted(songs.items())),
        "seconds2025": dict(sorted(time.items())),
        "artists2025": dict(sorted(Counter(a for _, a, *_ in year).items())),
    }


print(
    json.dumps(
        {
            z: {g: {"all": numbers(z, g, True), "open": numbers(z, g, False)} for g in ("indie", "pop", "late")}
            for z in ZONES
        },
        separators=(",", ":"),
    )
)
