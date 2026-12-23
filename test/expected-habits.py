"""
Expected numbers for test/habits-window.test.ts, worked out without any app code.
Run: python3 test/expected-habits.py > test/expected-habits.json

The history, in local clock times, from 1 October 2025:
- "Band" every day: Monday to Friday from 9:00, on weekends from 13:00 or 19:00, by the date.
- "Night" at 0:10 on the first day of every month, after an evening that is not in that month.
- "Mira" twice a day from 21 to 30 May 2026, then five times a day from 27 November 2026.
- "Nils", Monday to Friday, once a day from 1 to 17 April 2026, then on 20 October 2026 at 12:00, and from the next
  day on at 11:30 and 12:00. The clocks change in the four weeks after that (not in every zone).
"""
import json
import statistics
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

ZONES = ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"]
FIRST = date(2025, 10, 1)
EARLY = {1, 7, 15, 21, 29}
# The end of the data, and the periods asked for on that day: first and last day.
ASKED = {
    "2026-12-22": [
        ("last-month", date(2026, 11, 1), date(2026, 11, 30)),
        ("this-year", date(2026, 1, 1), date(2026, 12, 22)),
        ("2026-10-15..2026-10-31", date(2026, 10, 15), date(2026, 10, 31)),
        ("2026-11-27..2026-11-29", date(2026, 11, 27), date(2026, 11, 29)),
        ("2026-05-01..2026-05-31", date(2026, 5, 1), date(2026, 5, 31)),
        ("all-time", None, date(2026, 12, 22)),
    ],
    "2026-12-30": [
        ("last-month", date(2026, 11, 1), date(2026, 11, 30)),
        ("this-year", date(2026, 1, 1), date(2026, 12, 30)),
    ],
}


def history(last: date) -> list[tuple[datetime, str]]:
    out, day = [], FIRST
    while day <= last:
        at = lambda h, m=0: datetime(day.year, day.month, day.day, h, m)
        start = 9 if day.weekday() < 5 else 13 if day.day in EARLY else 19
        out += [(at(start, m), "Band") for m in (0, 5, 10)]
        if day.day == 1:
            out.append((at(0, 10), "Night"))
        if date(2026, 5, 21) <= day <= date(2026, 5, 30):
            out += [(at(20, m), "Mira") for m in (0, 5)]
        if day >= date(2026, 11, 27):
            out += [(at(20, m), "Mira") for m in (0, 5, 10, 15, 20)]
        workday = day.weekday() < 5
        if workday and (date(2026, 4, 1) <= day <= date(2026, 4, 17) or day >= date(2026, 10, 20)):
            out.append((at(12), "Nils"))
        if workday and day > date(2026, 10, 20):
            out.append((at(11, 30), "Nils"))
        day += timedelta(1)
    return sorted(out)


def starts(plays, first, last):
    """The first play of each day; a day runs from 5:00 to 5:00 and has to be one of the period."""
    begin = {}
    for t, _ in plays:
        own = (t - timedelta(hours=5)).date()
        if t.date() > last or (first and own < first):
            continue
        begin.setdefault(own, (t - datetime(own.year, own.month, own.day)).total_seconds() / 60)
    week = [m for d, m in begin.items() if d.weekday() < 5]
    weekend = [m for d, m in begin.items() if d.weekday() >= 5]
    return {"week": statistics.median(week), "weekend": statistics.median(weekend)} if len(weekend) >= 4 else None


def comeback(plays, first, last, tz):
    if not first:
        return None
    best = None
    for name in ("Mira", "Nils"):
        times = [t for t, a in plays if a == name]
        for before, back in zip(times, times[1:]):
            if back - before < timedelta(90) or not first <= back.date() <= last:
                continue
            until = back + timedelta(28)  # clock time: the same hour, four weeks later
            found = {
                "name": name,
                "to": back.replace(tzinfo=tz).timestamp() * 1000,
                "plays": sum(back <= t < until for t in times),
                "open": plays[-1][0] < until,
            }
            if not best or back - before > best[0]:
                best = (back - before, found)
    return best and best[1]


print(
    json.dumps(
        {
            zone: {
                end: {
                    name: {
                        "starts": starts(plays, first, last),
                        "comeback": comeback(plays, first, last, ZoneInfo(zone)),
                    }
                    for name, first, last in asked
                }
                for end, asked in ASKED.items()
                for plays in [history(date.fromisoformat(end))]
            }
            for zone in ZONES
        },
        indent="\t",
    )
)
