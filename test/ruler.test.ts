/**
 * The time ruler and free periods. Expected days and counts are written out by hand or follow from
 * histories built of round numbers.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonId, formatDelta } from "../src/app/format";
import { LANG } from "../src/shared/i18n/i18n";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { canShow, freeDays, isOver, type PeriodId, periodLabel, periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { decodeTaste, encodeTaste, sideLabel, sideWindow } from "../src/web/ui/compare-core";
import { periodInside } from "../src/web/ui/period-words";
import { follow, parseAddress } from "../src/web/ui/route";
import {
	allDaysOf,
	dayNumber,
	daysOf,
	dayTime,
	dotCounts,
	firstOnRuler,
	keyMove,
	moveBy,
	moveEdge,
	periodOf,
	spanBetween,
	stepFor,
	ticksFor,
	wholeMonths,
} from "../src/web/ui/timeline-core";
import { at } from "./helpers";

const NOW = at(2026, 12, 22, 14);
const n = (y: number, m: number, d: number) => dayNumber(at(y, m, d));
const LOCAL = { id: "local", periods: ["today", "all-time"] };
const plain = (text: string) => text.replace(/\u00a0/g, " ");

test("a free period runs from the first midnight to the one after its last day", () => {
	const w = periodWindow("2026-03-01..2026-05-31", NOW);
	assert.deepEqual([w.start, w.end], [at(2026, 3, 1), at(2026, 6, 1)]);
	// 92 days, and the 92 days before: 29 November to 28 February.
	assert.deepEqual(w.previous, { start: at(2025, 11, 29), end: at(2026, 3, 1) });
	// Up to today: ends now, and so does what it is compared with.
	const open = periodWindow("2026-12-13..2026-12-22", NOW);
	assert.equal(open.end, NOW + 1);
	assert.deepEqual(open.previous, { start: at(2026, 12, 3), end: at(2026, 12, 12, 14) + 1 });
	// One day, over a clock change in Berlin and New York.
	const day = periodWindow("2026-10-25..2026-10-25", NOW);
	assert.deepEqual([day.start, day.end], [at(2026, 10, 25), at(2026, 10, 26)]);
});

test("only real days in the right order make a free period", () => {
	assert.ok(freeDays("2024-02-29..2024-02-29"));
	for (const bad of ["2025-02-29..2025-03-01", "2026-05-02..2026-05-01", "2026-5-1..2026-05-02", "today", "..", ""])
		assert.equal(freeDays(bad), null, bad);
	assert.equal(canShow(LOCAL, "2026-05-01..2026-05-02", NOW), true);
	assert.equal(canShow(LOCAL, "2027-05-01..2027-05-02", NOW), false);
	assert.equal(canShow({ ...LOCAL, id: "listenbrainz" }, "2026-05-01..2026-05-02", NOW), false);
	assert.equal(canShow({ ...LOCAL, id: "statsfm" }, "2026-05-01..2026-05-02", NOW), false);
});

test("a link names a free period only for sources that can show it", () => {
	const to = parseAddress("#/tracks?period=2024-03-01..2024-05-31");
	assert.equal(follow(to, LOCAL).period, "2024-03-01..2024-05-31");
	const lb = follow(to, { id: "listenbrainz", periods: ["all-time"] });
	assert.equal(lb.period, null);
	assert.deepEqual(lb.note, { why: "period", period: "2024-03-01..2024-05-31" });
	assert.deepEqual(follow(parseAddress("#/tracks?period=2026-02-31..2026-03-01"), LOCAL).note, {
		why: "period",
		period: null,
	});
});

test("a free period is called by its days", () => {
	const names: [PeriodId, string, string][] = [
		["2024-03-01..2024-03-31", "March 2024", "März 2024"],
		["2024-01-01..2024-12-31", "2024", "2024"],
		["2024-03-05..2024-03-05", "Mar 5, 2024", "5. März 2024"],
		["last-4-weeks", "Last 4 weeks", "Letzte 4 Wochen"],
	];
	for (const [id, en, de] of names) {
		const text = plain(periodLabel(id));
		// The order of day and month in English depends on the region.
		if (LANG === "de" || !/\d+, /.test(en)) assert.equal(text, LANG === "de" ? de : en);
	}
	assert.match(
		plain(periodLabel("2024-03-01..2024-06-15")),
		LANG === "de" ? /^1\. März bis 15\. Juni 2024$/ : / to .*2024$/,
	);
	assert.equal(periodInside(periodLabel("2024-03-01..2024-03-31")), periodLabel("2024-03-01..2024-03-31"));
	assert.equal(isOver("2026-12-01..2026-12-21", NOW), true);
	assert.equal(isOver("2026-12-01..2026-12-22", NOW), false);
	assert.equal(comparisonId("2026-12-01..2026-12-21", undefined, NOW), "days-21");
	assert.equal(comparisonId("2026-12-01..2026-12-21", NOW), "part");
	assert.ok(formatDelta(9e7, 6e7, "days-21"));
	assert.equal(comparisonId("2026-03-29..2026-03-29", undefined, NOW), "day");
	assert.equal(comparisonId("2026-03-29..2026-03-29", NOW), "part");
	assert.equal(
		plain(formatDelta(9e7, 6e7, "day")?.text ?? ""),
		LANG === "de" ? "50 % mehr als am Tag davor" : "50% more than the day before",
	);
});

function history(rows: PlayEvent[]) {
	const reads: number[] = [];
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (from, to, onChunk) => {
			reads.push(from);
			await onChunk(rows.filter((r) => r.startedAt >= from && r.startedAt < to));
		},
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	return { p: makeHistoryProvider(store, "local", "Test"), reads };
}
const play = (startedAt: number, i: number): PlayEvent => ({
	trackUri: `spotify:track:${i}`,
	trackName: `Song ${i}`,
	artistName: `Artist ${i % 3}`,
	artistUri: "",
	albumName: "Album",
	albumUri: "",
	durationMs: 0,
	playedMs: 120_000,
	startedAt,
	endedAt: startedAt + 120_000,
	type: "play",
});
/** Four plays a day (first and last second included) from 1 January 2025 to 22 December 2026, 14:00. */
const ROWS: PlayEvent[] = [];
for (let d = 1; at(2025, 1, d) < NOW; d++)
	for (const [i, t] of [at(2025, 1, d), at(2025, 1, d, 9), at(2025, 1, d, 20), at(2025, 1, d + 1) - 1000].entries())
		if (t < NOW) ROWS.push(play(t, i));

test("the numbers of a free period are those of exactly its days, from the disk and from memory", async () => {
	const { p, reads } = history(ROWS);
	assert.ok(p.summary && p.topArtists && p.getReady && p.timeline);
	const cases: [PeriodId, number, number][] = [
		// 92 days, and the 92 before them
		["2026-03-01..2026-05-31", 368, 368],
		// Clock change in Europe
		["2026-10-25..2026-10-25", 4, 4],
		// Clock change in the USA
		["2026-03-08..2026-03-08", 4, 4],
		// Ends today at 14:00: two plays so far, as on the last day of the 10 before
		["2026-12-13..2026-12-22", 38, 38],
	];
	const ask = async (id: PeriodId) => {
		const a = { window: periodWindow(id, NOW), rank: "streams" as const, limit: 50 };
		return { s: await p.summary?.(a), top: await p.topArtists?.(a) };
	};
	const slow: unknown[] = [];
	for (const [id, plays, before] of cases) {
		const got = await ask(id);
		assert.deepEqual([got.s?.plays, got.s?.previousPlays], [plays, before], id);
		assert.equal(got.s?.durationMs, plays * 120_000, id);
		slow.push(got);
	}
	// Songs 0 and 3 are both by Artist 0: half of the plays of a whole day.
	assert.equal((await ask("2026-03-01..2026-05-31")).top?.[0].count, 184);
	const quick = history(ROWS);
	await quick.p.getReady?.();
	const read = quick.reads.length;
	for (const [i, [id]] of cases.entries()) {
		const a = { window: periodWindow(id, NOW), rank: "streams" as const, limit: 50 };
		assert.deepEqual({ s: await quick.p.summary?.(a), top: await quick.p.topArtists?.(a) }, slow[i], id);
	}
	// Only the index over everything was read besides, not one read per period.
	assert.equal(quick.reads.length, read + 1);
	assert.ok(reads.length > read + 1);

	const line = await p.timeline({});
	assert.equal(line.firstPlayAt, at(2025, 1, 1));
	assert.equal(line.days.length, 721);
	assert.deepEqual(line.days[0], { date: "2025-01-01", count: 4 });
	assert.deepEqual(line.days[720], { date: "2026-12-22", count: 2 });
});

const REACH = { from: n(2025, 1, 10), to: n(2026, 12, 22) };

test("days are whole numbers whatever the clocks do", () => {
	assert.equal(n(2026, 10, 26) - n(2026, 10, 25), 1);
	assert.equal(n(2026, 3, 30) - n(2026, 3, 29), 1);
	assert.equal(dayTime(n(2026, 7, 4)), at(2026, 7, 4));
	assert.equal(REACH.to - REACH.from + 1, 712);
});

test("windows lie on the line, and everything is all time", () => {
	assert.deepEqual(daysOf(periodWindow("all-time", NOW), REACH), REACH);
	assert.deepEqual(daysOf(periodWindow("last-month", NOW), REACH), { from: n(2026, 11, 1), to: n(2026, 11, 30) });
	// This month reaches back before the first play.
	const short = { from: n(2026, 12, 20), to: n(2026, 12, 22) };
	assert.deepEqual(daysOf(periodWindow("this-month", NOW), short), short);
	assert.equal(periodOf(REACH, REACH), "all-time");
	assert.equal(periodOf({ from: n(2026, 3, 1), to: n(2026, 3, 9) }, REACH), "2026-03-01..2026-03-09");
});

test("a dragged edge lands on days, weeks or months", () => {
	assert.deepEqual([stepFor(9), stepFor(1), stepFor(0.2)], ["day", "week", "month"]);
	const d = { from: n(2026, 3, 1), to: n(2026, 6, 15) };
	assert.equal(moveEdge(d, "from", n(2026, 4, 10) + 0.4, REACH, "day", "monday").from, n(2026, 4, 10));
	// 8 April 2026 is a Wednesday.
	assert.equal(moveEdge(d, "from", n(2026, 4, 8), REACH, "week", "monday").from, n(2026, 4, 6));
	assert.equal(moveEdge(d, "from", n(2026, 4, 8), REACH, "week", "sunday").from, n(2026, 4, 5));
	assert.equal(moveEdge(d, "to", n(2026, 5, 25), REACH, "month", "monday").to, n(2026, 5, 31));
	// Never past the other edge, never off the line, and the ends themselves can be reached.
	assert.deepEqual(moveEdge(d, "from", n(2026, 12, 1), REACH, "month", "monday"), { from: d.to, to: d.to });
	assert.deepEqual(moveEdge(d, "to", n(2024, 1, 1), REACH, "day", "monday"), { from: d.from, to: d.from });
	assert.equal(moveEdge(d, "from", REACH.from - 50, REACH, "month", "monday").from, REACH.from);
	assert.equal(moveEdge(d, "to", REACH.to + 0.9, REACH, "month", "monday").to, REACH.to);
	assert.deepEqual(spanBetween(n(2026, 5, 30), n(2026, 3, 3), REACH, "month", "monday"), {
		from: n(2026, 3, 1),
		to: n(2026, 5, 31),
	});
});

test("moved along, the days keep their number and whole months stay whole", () => {
	const four = { from: n(2026, 11, 25), to: n(2026, 12, 22) };
	assert.deepEqual(moveBy(four, -28, REACH), { from: n(2026, 10, 28), to: n(2026, 11, 24) });
	assert.deepEqual(moveBy(four, 5, REACH), four);
	const march = { from: n(2026, 3, 1), to: n(2026, 3, 31) };
	assert.equal(wholeMonths(march), 1);
	assert.deepEqual(moveBy(march, -31, REACH), { from: n(2026, 2, 1), to: n(2026, 2, 28) });
	assert.deepEqual(moveBy(march, 245, REACH), { from: n(2026, 11, 1), to: n(2026, 11, 30) });
});

test("a whole month goes into the one that still runs, and becomes whole again on the way back", () => {
	const november = { from: n(2026, 11, 1), to: n(2026, 11, 30) };
	// December isn't over: 30 days up to today.
	const end = { from: n(2026, 11, 23), to: n(2026, 12, 22) };
	for (const key of ["End", "PageUp"]) assert.deepEqual(keyMove(november, "all", key, REACH), end, key);
	assert.deepEqual(moveBy(november, 20, REACH), end);
	assert.deepEqual(moveBy(november, 5, REACH), november);
	assert.deepEqual(moveBy({ from: n(2026, 3, 1), to: n(2026, 3, 31) }, 999, REACH), end);
	// Back again, as one month that was moved there. The same 30 days on their own stay days.
	assert.deepEqual(moveBy(end, -20, REACH, 1), november);
	assert.deepEqual(moveBy(end, 5, REACH, 1), end);
	assert.deepEqual(keyMove(end, "all", "PageDown", REACH, 1), november);
	assert.deepEqual(moveBy(end, -20, REACH), { from: n(2026, 11, 3), to: n(2026, 12, 2) });
	// At the other end the plays begin on 10 January 2025: 28 days, as February has.
	const february = { from: n(2025, 2, 1), to: n(2025, 2, 28) };
	const start = { from: n(2025, 1, 10), to: n(2025, 2, 6) };
	for (const key of ["Home", "PageDown"]) assert.deepEqual(keyMove(february, "all", key, REACH), start, key);
	assert.deepEqual(keyMove(start, "all", "PageUp", REACH, 1), february);
	// On the first days of a month the end is close, and can be reached all the same.
	const early = { from: REACH.from, to: n(2026, 12, 2) };
	assert.deepEqual(keyMove(november, "all", "End", early), { from: n(2026, 11, 3), to: n(2026, 12, 2) });
	// Months of every length, one key at a time.
	let d = february;
	for (let m = 3; m <= 23; m++) {
		d = keyMove(d, "all", "PageUp", REACH) ?? d;
		assert.deepEqual(d, { from: n(2025, m, 1), to: n(2025, m + 1, 1) - 1 });
	}
	// A whole year moves by months, and ends with today at the latest.
	const year = { from: n(2025, 2, 1), to: n(2026, 1, 31) };
	assert.deepEqual(keyMove(year, "all", "End", REACH), { from: n(2025, 12, 23), to: n(2026, 12, 22) });
});

test("a period from before the first play keeps its days, and comes in at the beginning", () => {
	const old = periodWindow("2020-01-01..2020-12-31", NOW);
	assert.deepEqual(allDaysOf(old, REACH), { from: n(2020, 1, 1), to: n(2020, 12, 31) });
	assert.deepEqual(firstOnRuler(allDaysOf(old, REACH), REACH), { from: n(2025, 1, 10), to: n(2026, 1, 10) });
	const short = { from: n(2026, 12, 20), to: REACH.to };
	assert.deepEqual(firstOnRuler(allDaysOf(old, short), short), short);
	assert.deepEqual(allDaysOf(periodWindow("this-year", NOW), short), { from: n(2026, 1, 1), to: REACH.to });
	assert.deepEqual(allDaysOf(periodWindow("all-time", NOW), REACH), REACH);
});

test("keys: a day, a month, or the period's own length", () => {
	const march = { from: n(2026, 3, 1), to: n(2026, 3, 31) };
	assert.deepEqual(keyMove(march, "from", "ArrowRight", REACH), { ...march, from: n(2026, 3, 2) });
	assert.deepEqual(keyMove(march, "to", "PageDown", REACH), { ...march, to: n(2026, 3, 1) });
	assert.deepEqual(keyMove(march, "to", "PageUp", REACH), { ...march, to: n(2026, 4, 30) });
	assert.deepEqual(keyMove(march, "to", "End", REACH), { ...march, to: REACH.to });
	assert.deepEqual(keyMove(march, "all", "ArrowLeft", REACH), { from: n(2026, 2, 28), to: n(2026, 3, 30) });
	assert.deepEqual(keyMove(march, "all", "PageDown", REACH), { from: n(2026, 2, 1), to: n(2026, 2, 28) });
	const week = { from: n(2026, 3, 9), to: n(2026, 3, 15) };
	assert.deepEqual(keyMove(week, "all", "PageUp", REACH), { from: n(2026, 3, 16), to: n(2026, 3, 22) });
	assert.equal(keyMove(week, "all", "Tab", REACH), null);
});

test("dots add up to all plays, and ticks keep their distance", () => {
	const days = [
		{ date: "2025-01-10", count: 5 },
		{ date: "2025-01-11", count: 1 },
		{ date: "2026-12-22", count: 7 },
	];
	const dots = dotCounts(days, REACH, 89);
	assert.deepEqual([dots.length, dots[0], dots[88]], [89, 6, 7]);
	for (const width of [240, 334, 670, 1500])
		for (const from of [n(2009, 5, 3), n(2025, 1, 10), n(2026, 12, 1)]) {
			// At a browser font of 16, 24 and 32 px.
			for (const room of [44, 66, 88]) {
				const ticks = ticksFor({ from, to: REACH.to }, width, room);
				for (const [i, x] of ticks.slice(1).entries())
					assert.ok((x.at - ticks[i].at) * width >= room * 0.9, `${width} ${from} ${room}`);
				assert.ok(ticks.every((x) => x.at >= 0 && x.at < 1));
			}
		}
});

test("a compare link made with a free period still opens in older versions, with its real days", () => {
	const taste = decodeTaste(
		encodeTaste({
			period: "2024-03-01..2024-05-31",
			from: "2024-03-01",
			to: "2024-05-31",
			artists: [["Ann", 3]],
			genres: [],
		}),
	);
	assert.deepEqual([taste?.period, taste?.from, taste?.to], ["last-month", "2024-03-01", "2024-05-31"]);
	assert.equal(sideWindow("2024-03-01..2024-05-31", NOW, "monday")?.start, at(2024, 3, 1));
	assert.equal(sideLabel("2024-03-01..2024-03-31"), periodLabel("2024-03-01..2024-03-31"));
});
