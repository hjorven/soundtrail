"""
Expected numbers for test/periods.test.ts, worked out without any app code.
Run: python3 test/expected.py > test/expected.json

The history: entry i starts i * 5 h 37 min after 1 January 2022, 00:00 UTC, up to "now".
Every 7th entry is a skip, the others are plays.
"""
import json
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
# Noon in the week clocks change, a leap day, the end of a long month, New Year's Eve, New Year's Day.
CLOCKS = ["2026-03-29T12:00", "2024-02-29T18:00", "2026-10-31T21:30", "2026-12-31T23:10", "2027-01-01T09:00"]
STEP = timedelta(hours=5, minutes=37)
FIRST = datetime(2022, 1, 1, tzinfo=timezone.utc)


def months_back(d: date, n: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 - n, 12)
    last = (date(y + (m == 11), (m + 1) % 12 + 1, 1) - timedelta(days=1)).day
    return date(y, m + 1, min(d.day, last))


def expected(zone: str, clock: str) -> dict:
    tz = ZoneInfo(zone)
    now = datetime.fromisoformat(clock)
    today = now.date()
    # Everything below compares local wall-clock times, never lengths.
    plays, t, i = [], FIRST, 0
    while t <= now.replace(tzinfo=tz):
        if i % 7:
            plays.append(t.astimezone(tz).replace(tzinfo=None))
        t, i = t + STEP, i + 1

    at = lambda d, time=datetime.min.time(): datetime.combine(d, time)
    same = lambda d: at(d, now.time()) + timedelta(milliseconds=1)
    end = now + timedelta(milliseconds=1)
    month, year = today.replace(day=1), today.replace(month=1, day=1)
    monday = today - timedelta(days=today.weekday())
    four = today - timedelta(days=27)
    half = months_back(today, 6) + timedelta(days=1)
    days = (today - half).days + 1
    week, year_ago = timedelta(days=7), months_back(today, 12)
    windows = {
        "today": (at(today), end, at(today - timedelta(days=1)), same(today - timedelta(days=1))),
        "this-week": (at(monday), end, at(monday - week), same(today - week)),
        "this-month": (at(month), end, at(months_back(month, 1)), same(months_back(today, 1))),
        "last-month": (at(months_back(month, 1)), at(month), at(months_back(month, 2)), at(months_back(month, 1))),
        "last-4-weeks": (at(four), end, at(four - 4 * week), same(today - 4 * week)),
        "last-6-months": (at(half), end, at(half - timedelta(days=days)), at(half)),
        "this-year": (at(year), end, at(months_back(year, 12)), same(year_ago)),
    }
    count = lambda a, b: sum(a <= p < b for p in plays)
    return {
        k: [count(a, b), count(pa, pb), len({p.date() for p in plays if a <= p < b})]
        for k, (a, b, pa, pb) in windows.items()
    }


print(json.dumps({z: {c: expected(z, c) for c in CLOCKS} for z in ZONES}, indent="\t"))
