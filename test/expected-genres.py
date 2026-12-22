"""
Expected genre shares for test/genre-shares.test.ts, counted play by play without any app code.
Run: python3 test/expected-genres.py > test/expected-genres.json

The history: 900 plays, play i lasts 60 + (i * 37) % 200 seconds and belongs to ARTISTS[(i * i + i // 7) % 7].
Every play is one set of genres; a genre's share is the part of all plays whose set holds it.
"""
import json
from itertools import combinations

# "Same" has rock twice, "None" has no genre at all.
ARTISTS = {
    "Rock Pop": ["rock", "pop"],
    "Same": ["rock", "rock"],
    "Pop": ["pop"],
    "House": ["house", "electronic"],
    "Synth": ["electronic", "pop", "synthwave"],
    "Jazz": ["jazz"],
    "None": [],
}

names = list(ARTISTS)
plays = [(set(ARTISTS[names[(i * i + i // 7) % 7]]), 60 + (i * 37) % 200) for i in range(900)]
genres = sorted(set().union(*(g for g, _ in plays)))


def shares(weight):
    whole = sum(weight(p) for p in plays)
    part = lambda test: round(sum(weight(p) for p in plays if test(p[0])) / whole, 6)
    return {
        "share": {g: part(lambda s: g in s) for g in genres},
        "either": {f"{a}|{b}": part(lambda s: a in s or b in s) for a, b in combinations(genres, 2)},
        "both": {f"{a}|{b}": part(lambda s: a in s and b in s) for a, b in combinations(genres, 2)},
        "tagged": part(bool),
    }


print(json.dumps({"streams": shares(lambda p: 1), "minutes": shares(lambda p: p[1])}, indent="\t"))
