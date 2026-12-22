import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { type PeriodId, periodWindow, yearWindow } from "../src/shared/providers/periods";
import type { Summary, TopArtist, TopTrack } from "../src/shared/providers/types";
import { clamp, fit, whole, wrap } from "../src/web/ui/share/canvas";
import { type Card, describe, pictureUrls } from "../src/web/ui/share/card";
import { glanceOf } from "../src/web/ui/share/card-glance";
import { periodInside, periodText } from "../src/web/ui/share/period-text";

const base = { title: "Title", kicker: "2025", footer: "soundtrail.jorven.de" };

test("share card in words: ranks, artists and plays are all there", () => {
	const rows = [
		{ rank: 1, name: "Halo", sub: "Beyoncé", value: "12 plays", image: "https://x.test/a.jpg" },
		{ rank: 2, name: "Who?" },
	];
	assert.equal(describe({ ...base, rows }), "Title, 2025. 1. Halo, Beyoncé, 12 plays. 2. Who? soundtrail.jorven.de");
	assert.deepEqual(pictureUrls({ ...base, rows }), ["https://x.test/a.jpg", undefined]);
});

test("share card in words: a receipt with and without counts", () => {
	const card: Card = {
		...base,
		receipt: {
			column: "Plays",
			items: [{ name: "Says", sub: "Nils Frahm", value: "3" }, { name: "Halo" }],
			totals: [["Total", "9"]],
			stamp: "1/1/2025",
		},
	};
	assert.equal(describe(card), "Title, 2025. 1. Says, Nils Frahm, Plays: 3. 2. Halo. Total: 9. soundtrail.jorven.de");
});

test("share card in words: genres, lineup and numbers", () => {
	const share = LANG === "de" ? "50 %" : "50%";
	const text = describe({ ...base, genres: [{ name: "r&b", share: 0.5 }] }).replace(/\u00a0/g, " ");
	assert.equal(text, `Title, 2025. R&B: ${share}. soundtrail.jorven.de`);
	// Without shares only the order is known, and no number stands in for them.
	assert.equal(
		describe({ ...base, genres: [{ name: "pop" }, { name: "r&b" }] }),
		"Title, 2025. 1. Pop. 2. R&B. soundtrail.jorven.de",
	);
	assert.equal(describe({ ...base, lineup: ["A", "B"] }), "Title, 2025. A, B. soundtrail.jorven.de");
	assert.equal(
		describe({ ...base, numbers: { big: "9 h", bigLabel: "of music", facts: [["Plays", "7"]] } }),
		"Title, 2025. 9 h of music. Plays: 7. soundtrail.jorven.de",
	);
});

/** One px per character, so the expected lines can be counted by hand. */
const ctx = { font: "", measureText: (x: string) => ({ width: x.length }) } as unknown as CanvasRenderingContext2D;

test("share card text: an emoji is cut whole or not at all", () => {
	const family = "👨‍👩‍👧‍👦"; // 11 code units, one character
	assert.equal(fit(ctx, `ab${family}${family}`, 15), `ab${family}…`);
	assert.equal(fit(ctx, "🔥🔥🔥🔥", 6), "🔥🔥…");
	assert.equal(fit(ctx, "short", 5), "short");
});

test("share card text: long words and scripts without spaces use every line", () => {
	assert.deepEqual(wrap(ctx, "AnnenMayKantereit", 12), ["AnnenMay-", "Kantereit"]);
	assert.deepEqual(wrap(ctx, "東京は夜の七時そして朝", 5), ["東京は夜の", "七時そして", "朝"]);
	assert.deepEqual(clamp(ctx, "one two three four", 8, 2), ["one two", "three f…"]);
	assert.deepEqual(wrap(ctx, "Bohemian Rhapsody - Mono", 19), ["Bohemian Rhapsody\u00a0-", "Mono"]);
	assert.equal(whole(ctx, "AnnenMayKantereit", 12, 3), false);
	assert.equal(whole(ctx, "Red Hot Chili Peppers", 13, 2), true);
});

test("share card period: real dates instead of 'this year'", () => {
	const de = LANG === "de";
	const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();
	const now = at(2026, 12, 22, 14);
	const text = (id: PeriodId, s = {}) => periodText(periodWindow(id, now), s).replace(/\u00a0/g, " ");
	assert.equal(text("this-year"), de ? "1. Jan. bis 22. Dez. 2026" : "Jan 1 to Dec 22, 2026");
	assert.equal(text("this-month"), de ? "1. bis 22. Dez. 2026" : "Dec 1 to 22, 2026");
	assert.equal(text("today"), de ? "22. Dez. 2026" : "Dec 22, 2026");
	assert.equal(text("last-month"), "November 2026");
	assert.equal(periodText(yearWindow(2025, now)), "2025");
	// An export that ends earlier ends the dates too.
	assert.equal(
		text("this-year", { dataUntil: at(2026, 3, 4, 9) }),
		de ? "1. Jan. bis 4. März 2026" : "Jan 1 to Mar 4, 2026",
	);
	const early = periodText(periodWindow("last-4-weeks", at(2027, 1, 3, 9))).replace(/\u00a0/g, " ");
	assert.equal(early, de ? "7. Dez. 2026 bis 3. Jan. 2027" : "Dec 7, 2026 to Jan 3, 2027");
	assert.equal(text("all-time"), de ? "Gesamte Zeit" : "All time");
	const since = text("all-time", { firstPlayAt: at(2021, 3, 5) });
	assert.equal(since, de ? "Seit März 2021" : "Since March 2021");
	assert.equal(periodInside(since), de ? "seit März 2021" : "since March 2021");
	assert.equal(periodInside("Dec 22, 2026"), "Dec 22, 2026");
	const closed = text("all-time", { firstPlayAt: at(2021, 3, 5), dataUntil: at(2023, 6, 1) });
	assert.equal(closed, de ? "März 2021 bis Juni 2023" : "March 2021 to June 2023");
});

test("share card at a glance: only what the source knows", () => {
	const artists: TopArtist[] = [{ rank: 1, uri: "", name: "Queen", count: 1 }];
	const tracks = ["a", "b", "c", "d"].map((name, i) => ({ rank: i + 1, name, artistName: "Queen" }));
	const counts = Array(24).fill(0);
	counts[21] = 5;
	const hours = { counts, durationMs: counts };
	const s: Summary = { plays: 1234, windowDays: 7 };
	const g = glanceOf(s, artists, tracks as TopTrack[], hours, true, "streams");
	assert.equal(g?.tracks.length, 3);
	assert.equal(g?.big, LANG === "de" ? "1.234" : "1,234");
	assert.equal(g?.bigLabel, LANG === "de" ? "Plays, am meisten um 21:00" : "plays, mostly around 21:00");
	assert.equal(g?.artist.value, LANG === "de" ? "1\u00a0Play" : "1 play");
	assert.equal(glanceOf({ ...s, plays: 0 }, artists, tracks as TopTrack[], hours, true, "streams"), null);
	assert.equal(glanceOf(s, [], tracks as TopTrack[], hours, true, "streams"), null);
});
