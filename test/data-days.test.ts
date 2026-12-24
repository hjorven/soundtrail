/**
 * An export knows nothing after its last entry: the rest of that day has nothing to be compared with, and the
 * days after it are no days without music, from the first midnight on. The history is the same every day, one
 * play an hour from 6:00 to 23:00, so all expected numbers are counted by hand.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { artistDetailOf } from "../src/shared/providers/local/artist-detail";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { outsideData } from "../src/web/ui/artist-core";
import { calendarOf, measuredDays } from "../src/web/ui/times-core";
import { lastMonth, yearDays } from "../src/web/ui/year-core";
import { at } from "./helpers";

const PER_DAY = 18;

/** From 1 January 2025 to the play that starts at `last`. `more`: extra plays in the hour before midnight, per day. */
function rowsTo(last: number, more: Record<string, number> = {}): PlayEvent[] {
	const rows: PlayEvent[] = [];
	for (let d = 0; at(2025, 1, 1 + d) <= last; d++) {
		const date = new Date(2025, 0, 1 + d);
		const times = Array.from({ length: PER_DAY }, (_, h) => at(2025, 1, 1 + d, 6 + h));
		for (let i = 1; i <= (more[`${date.getMonth() + 1}/${date.getDate()}`] ?? 0); i++)
			times.push(at(2025, 1, 1 + d, 23, i));
		for (const startedAt of times)
			if (startedAt <= last)
				rows.push({
					trackUri: "spotify:track:1",
					trackName: "Song",
					artistName: "Artist",
					artistUri: "",
					albumName: "Album",
					albumUri: "",
					durationMs: 0,
					playedMs: 200_000,
					startedAt,
					endedAt: startedAt + 200_000,
					type: "play",
				} as PlayEvent);
	}
	return rows;
}

function history(rows: PlayEvent[]) {
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (from, to, onChunk) =>
			onChunk(rows.filter((r) => r.startedAt >= from && r.startedAt < to)),
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const provider = makeHistoryProvider(store, "local", "Test");
	const ask = (id: PeriodId, now: number) => ({ window: periodWindow(id, now), rank: "streams" as const, limit: 50 });
	return { provider, ask };
}

test("the last 6 months of an export that ends soon after they begin show no drop", async () => {
	const now = at(2026, 12, 22, 18);
	// They begin on 23 June. Seven plays up to noon on the last day, all 18 on each day before it.
	for (const [month, day, days] of [
		[6, 23, 1],
		[6, 24, 2],
		[6, 25, 3],
		[7, 7, 15],
		[8, 22, 61],
	]) {
		const { provider, ask } = history(rowsTo(at(2026, month, day, 12)));
		const a = ask("last-6-months", now);
		const s = await provider.summary?.(a);
		const plays = (days - 1) * PER_DAY + 7;
		assert.deepEqual(
			[s?.plays, s?.previousPlays, s?.previousDurationMs],
			[plays, plays, s?.durationMs],
			`${month}/${day}`,
		);
		// The list the rank marks compare with counts the same part.
		assert.ok(a.window.previous);
		const { start, end, previous } = a.window;
		const window = { id: a.window.id, ...previous, comparedWith: { start, end } };
		const before = await provider.topArtists?.({ ...a, window });
		assert.equal(before?.[0].count, plays, `${month}/${day}`);
	}
});

test("the last 6 months stay as many days as before, up to the same time", async () => {
	// 23 and 24 June up to noon are compared with 21 and 22 June up to noon: the 5 late plays on 21 June
	// count, the 9 on the evening of 22 June and the 3 on 20 June don't.
	const { provider, ask } = history(rowsTo(at(2026, 6, 24, 12), { "6/20": 3, "6/21": 5, "6/22": 9 }));
	const s = await provider.summary?.(ask("last-6-months", at(2026, 12, 22, 18)));
	assert.deepEqual([s?.plays, s?.previousPlays], [PER_DAY + 7, PER_DAY + 5 + 7]);
});

test("the morning after an export the new day is no day without music", async () => {
	const { provider, ask } = history(rowsTo(at(2026, 12, 22, 23)));
	// 1 January to 22 December are 356 days; the last 6 months began on 24 June (on the 22nd: 23 June).
	for (const [now, days] of [
		[
			at(2026, 12, 22, 23, 30),
			{ "this-month": 22, "this-week": 2, "last-4-weeks": 28, "last-6-months": 183, "this-year": 356 },
		],
		[
			at(2026, 12, 23, 0, 1),
			{ "this-month": 22, "this-week": 2, "last-4-weeks": 27, "last-6-months": 182, "this-year": 356 },
		],
		[
			at(2026, 12, 23, 9),
			{ "this-month": 22, "this-week": 2, "last-4-weeks": 27, "last-6-months": 182, "this-year": 356 },
		],
		[
			at(2026, 12, 24, 9),
			{ "this-month": 22, "this-week": 2, "last-4-weeks": 26, "last-6-months": 181, "this-year": 356 },
		],
	] as [number, Record<PeriodId, number>][])
		for (const [id, n] of Object.entries(days) as [PeriodId, number][]) {
			const s = await provider.summary?.(ask(id, now));
			assert.deepEqual([s?.activeDays, s?.windowDays, s?.knownDays], [n, n, n], `${id}, ${new Date(now)}`);
		}
	const all = await provider.summary?.(ask("all-time", at(2026, 12, 23, 9)));
	assert.deepEqual([all?.activeDays, all?.windowDays], [365 + 356, 365 + 356]);
});

test("the days a style was measured on end with the data", async () => {
	const { provider, ask } = history(rowsTo(at(2026, 12, 22, 23)));
	const h = await provider.habits?.(ask("this-week", at(2026, 12, 25, 9)));
	assert.equal(h?.style, undefined, "two days are too few");
	const month = await provider.habits?.(ask("2026-12-10..2026-12-23", at(2026, 12, 23, 9)));
	assert.equal(month?.style?.measured?.end, at(2026, 12, 22, 23) + 1);
});

test("the first morning of a month adds no empty month to an artist's page or to your year", () => {
	const last = at(2026, 11, 30, 23);
	const rows = rowsTo(last);
	const of = (now: number) =>
		artistDetailOf({ plays: rows, skips: 0, totalMs: 1, firstCountedAt: rows[0].startedAt, lastEntryAt: last }, now);
	const same = of(at(2026, 11, 30, 23, 30));
	const next = of(at(2026, 12, 1, 9));
	assert.equal(same?.dataUntil, undefined);
	assert.equal(next?.dataUntil, last);
	assert.equal(next?.months.at(-1)?.key, "2026-11");
	// "Today" is not 0 plays there, nobody knows.
	assert.ok(next);
	assert.equal(outsideData(next, periodWindow("today", at(2026, 12, 1, 9))), "after");
	assert.equal(lastMonth(2026, last, new Date(2026, 11, 1, 9)), 10);
	const days = ["2026-11-29", "2026-11-30", "2026-12-01"].map((date, i) => ({
		date,
		count: i < 2 ? 1 : 0,
		durationMs: 0,
	}));
	assert.equal(yearDays(days, 2026, last).days.length, 2);
});

test("listening times measure and mark the days up to the last entry", () => {
	const win = periodWindow("last-4-weeks", at(2026, 12, 23, 9));
	const last = at(2026, 12, 22, 23);
	assert.deepEqual(measuredDays(win, { last }), { start: at(2026, 11, 26), end: last + 1 });
	// Still the same day: the window as it is.
	const evening = periodWindow("last-4-weeks", at(2026, 12, 22, 23, 50));
	assert.equal(measuredDays(evening, { last: at(2026, 12, 22, 0, 10) }).end, evening.end);
	const days = Array.from({ length: 10 }, (_, i) => ({
		date: `2026-12-${14 + i}`,
		count: i < 9 ? 1 : 0,
		durationMs: 0,
	}));
	const shown = calendarOf(days, "monday", { first: at(2025, 1, 1), last });
	assert.deepEqual(
		shown.slice(-2).map((d) => !!d.outside),
		[false, true],
	);
	const quiet = calendarOf(days, "monday", { first: at(2025, 1, 1), last: at(2026, 12, 23, 8) });
	assert.equal(quiet.at(-1)?.outside, undefined, "a skip this morning: the day is known, and quiet so far");
});
