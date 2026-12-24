import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonId, formatDelta, percentFits } from "../src/app/format";
import { LANG } from "../src/shared/i18n/i18n";
import { addRows, emptyAggregate } from "../src/shared/providers/local/aggregate";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { type FixedPeriod, type PeriodId, periodWindow, windowUpTo, yearWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import expected from "./expected.json";
import { at } from "./helpers";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const row = (startedAt: number, n = 0, more: Partial<PlayEvent> = {}): PlayEvent => ({
	trackUri: `spotify:track:${n}`,
	trackName: `Song ${n}`,
	artistName: `Artist ${n}`,
	artistUri: "",
	albumName: "Album",
	albumUri: "",
	durationMs: 0,
	playedMs: 200_000,
	startedAt,
	endedAt: startedAt + 200_000,
	type: "play",
	...more,
});

function history(rows: PlayEvent[]) {
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (from, to, onChunk) =>
			onChunk(rows.filter((r) => r.startedAt >= from && r.startedAt < to)),
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const p = makeHistoryProvider(store, "local", "Test");
	const { summary, topArtists, topTracks, topAlbums } = p;
	assert.ok(summary && topArtists && topTracks && topAlbums);
	return { summary, topArtists, topTracks, topAlbums };
}

/** `perDay` plays on every day from `from` to `to`, at 10:00, 11:00 and so on. */
function daily(from: [number, number, number], to: number, perDay = 12): PlayEvent[] {
	const rows: PlayEvent[] = [];
	for (let d = 0; ; d++) {
		if (at(from[0], from[1], from[2] + d) > to) return rows;
		for (let i = 0; i < perDay; i++) {
			const t = at(from[0], from[1], from[2] + d, 10 + i);
			if (t <= to) rows.push(row(t, i));
		}
	}
}

const ask = (id: PeriodId, now: number) => ({ window: periodWindow(id, now), rank: "streams" as const, limit: 50 });
/** The list the rank marks are compared with, asked for the way the pages do. */
const askBefore = (id: PeriodId, now: number) => {
	const w = periodWindow(id, now);
	assert.ok(w.previous);
	return { ...ask(id, now), window: { id, ...w.previous, comparedWith: { start: w.start, end: w.end } } };
};

test("every period has the numbers worked out in expected.py", async () => {
	const zone = process.env.TZ as keyof typeof expected;
	assert.ok(expected[zone], `run expected.py for ${zone}`);
	for (const [clock, periods] of Object.entries(expected[zone])) {
		const now = new Date(clock).getTime();
		const rows: PlayEvent[] = [];
		for (let i = 0, t = Date.UTC(2022, 0, 1); t <= now; i++, t += 5 * HOUR + 37 * 60_000)
			rows.push(row(t, i % 40, { type: i % 7 ? "play" : "skip" }));
		const { summary } = history(rows);
		for (const [id, numbers] of Object.entries(periods)) {
			const s = await summary(ask(id as PeriodId, now));
			assert.deepEqual([s.plays, s.previousPlays, s.activeDays], numbers, `${clock} ${id}`);
		}
	}
});

test("the 6 months before end where the 6 months start, with as many days", () => {
	const w = periodWindow("last-6-months", at(2026, 3, 29, 12));
	assert.equal(w.start, at(2025, 9, 30));
	// 30 September to 29 March are 181 days; 181 days earlier is 2 April.
	assert.deepEqual(w.previous, { start: at(2025, 4, 2), end: at(2025, 9, 30) });
});

test("29 February is compared with 28 February, the same time of day", () => {
	const leap = periodWindow("this-year", at(2024, 2, 29, 18));
	assert.deepEqual(leap.previous, { start: at(2023, 1, 1), end: at(2023, 2, 28, 18) + 1 });
	const after = periodWindow("this-year", at(2025, 3, 1, 18));
	assert.deepEqual(after.previous, { start: at(2024, 1, 1), end: at(2024, 3, 1, 18) + 1 });
	assert.deepEqual(yearWindow(2024, at(2026, 1, 5)).previous, { start: at(2023, 1, 1), end: at(2024, 1, 1) });
});

test("an export that ends 18 days ago shows no drop", async () => {
	const now = at(2026, 12, 22, 12);
	const last = at(2026, 12, 4, 21);
	const { summary } = history(daily([2024, 1, 1], last));
	const days: Partial<Record<FixedPeriod, number>> = {
		"this-month": 4,
		"last-4-weeks": 10,
		// 23 June to 4 December
		"last-6-months": 165,
		"this-year": 338,
	};
	for (const [id, n] of Object.entries(days)) {
		const s = await summary(ask(id as PeriodId, now));
		assert.deepEqual([s.plays, s.previousPlays], [n * 12, n * 12], id);
		assert.deepEqual([s.activeDays, s.windowDays, s.dataUntil], [n, n, last], id);
	}
	// November is complete, so nothing about it is cut.
	const november = await summary(ask("last-month", now));
	assert.deepEqual(
		[november.plays, november.previousPlays, november.windowDays, november.dataUntil],
		[360, 372, 30, undefined],
	);
	assert.equal((await summary(ask("all-time", now))).dataUntil, last);
});

test("an export from this morning or last night isn't called old", async () => {
	// Not old, but after last night's nobody knows about the 22nd: it is no day without music.
	for (const [last, days] of [
		[at(2026, 12, 22, 11), 22],
		[at(2026, 12, 21, 21), 21],
	]) {
		const s = await history(daily([2024, 1, 1], last)).summary(ask("this-month", at(2026, 12, 22, 12)));
		assert.deepEqual([s.dataUntil, s.windowDays], [undefined, days]);
	}
});

test("a window past its data is left alone", () => {
	const w = periodWindow("this-month", at(2026, 12, 22, 12));
	assert.equal(windowUpTo(w, at(2026, 11, 20)), w);
	assert.equal(windowUpTo(w, w.end + DAY), w);
});

test("nothing is new or compared when the history doesn't reach back far enough", async () => {
	const now = at(2026, 12, 22, 12);
	// Reaches back: 20 days, 130 days, two days before the year, half of last year.
	for (const from of [
		[2026, 12, 2],
		[2026, 8, 14],
		[2025, 12, 30],
		[2025, 7, 1],
	] as [number, number, number][]) {
		const { summary, topArtists, topTracks, topAlbums } = history(daily(from, now));
		const s = await summary(ask("this-year", now));
		assert.deepEqual([s.previousPlays, s.previousDurationMs, s.newArtists], [undefined, undefined, undefined]);
		for (const list of [topArtists, topTracks, topAlbums])
			assert.deepEqual(await list(askBefore("this-year", now)), [], String(from));
	}
	const { summary, topArtists } = history(daily([2024, 12, 1], now));
	const s = await summary(ask("this-year", now));
	assert.ok(s.previousPlays && s.newArtists === 0);
	assert.equal((await topArtists(askBefore("this-year", now))).length, 12);
});

test("a history that starts late on the first day before doesn't cover a short period", async () => {
	// Monday noon; the first play ever was last Monday at 20:00.
	const now = at(2026, 12, 21, 12);
	const s = await history([row(at(2026, 12, 14, 20)), row(at(2026, 12, 21, 9))]).summary(ask("this-week", now));
	assert.equal(s.previousPlays, undefined);
});

test("artists heard for the first time are counted with enough history", async () => {
	const now = at(2026, 12, 22, 12);
	const rows = [...daily([2026, 6, 1], now), row(at(2026, 12, 20, 9), 99)].sort((a, b) => a.startedAt - b.startedAt);
	const { summary } = history(rows);
	assert.equal((await summary(ask("last-4-weeks", now))).newArtists, 1);
	assert.equal((await summary(ask("last-6-months", now))).newArtists, undefined);
});

test("plays without an album name count for songs and artists, not as an album", () => {
	const total = emptyAggregate();
	const start = at(2026, 1, 1);
	addRows(total, [row(start, 1, { albumName: "", albumUri: "listening-stats:album:1" }), row(start + HOUR, 1)]);
	assert.deepEqual(
		[...total.albums.values()].map((a) => [a.name, a.count]),
		[["Album", 1]],
	);
	assert.deepEqual([total.plays, total.tracks.size, total.artists.size], [2, 1, 1]);
});

test("comparisons in words", () => {
	const de = LANG === "de";
	const text = (now: number, before: number, id: string, min?: number) => formatDelta(now, before, id, min)?.text;
	assert.equal(text(HOUR, 3 * 60_000, "today"), undefined);
	assert.equal(
		text(18 * HOUR, HOUR, "this-week"),
		de ? "18\u00a0Mal so viel wie zum selben Zeitpunkt letzte Woche" : "18 times as much as this point last week",
	);
	assert.equal(
		text(2.5 * HOUR, HOUR, "last-4-weeks"),
		de
			? "150\u00a0% mehr als in den 4 Wochen davor bis zu dieser Uhrzeit"
			: "150% more than the 4 weeks before, up to this time of day",
	);
	assert.equal(
		text(HOUR, 0, "last-4-weeks"),
		de
			? "Keine Plays in den 4 Wochen davor bis zu dieser Uhrzeit"
			: "nothing in the 4 weeks before, up to this time of day",
	);
	assert.equal(text(50, 9, "today", 10), undefined);
	assert.equal(percentFits(HOUR, 3 * 60_000), false);
	assert.equal(comparisonId("last-4-weeks", 1), "part");
	assert.equal(comparisonId("this-year", 1), "this-year");
	assert.equal(comparisonId("last-4-weeks"), "last-4-weeks");
});
