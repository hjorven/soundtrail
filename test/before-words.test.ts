/** What "before" means: the days a text names are the days that are counted, and a comparison that stops says so. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonId, formatDelta, periodBefore } from "../src/app/format";
import { LANG } from "../src/shared/i18n/i18n";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import {
	endsMidDay,
	freePeriod,
	type PeriodId,
	periodWindow,
	rhythmWindow,
	windowUpTo,
	yearWindow,
} from "../src/shared/providers/periods";
import type { DayCount } from "../src/shared/providers/types";
import type { PlayEvent } from "../src/shared/types/play-event";
import {
	beforeOf,
	calendarOf,
	measuredDays,
	perWeekday,
	runningWeek,
	weekdayDays,
	weeksOf,
} from "../src/web/ui/times-core";
import { soleWinner } from "../src/web/ui/winner";
import { at } from "./helpers";

const de = LANG === "de";
/** A Tuesday, 8 in the morning. */
const NOW = at(2026, 12, 22, 8);
const HOUR = 3_600_000;

const play = (startedAt: number, n: number): PlayEvent => ({
	trackUri: `spotify:track:${n}`,
	trackName: `Song ${n}`,
	artistName: "Artist",
	artistUri: "",
	albumName: "Album",
	albumUri: "",
	durationMs: 0,
	playedMs: 200_000,
	startedAt,
	endedAt: startedAt + 200_000,
	type: "play",
});

/** Every week alike: 10 plays on a Monday, 12 on a Tuesday, 4 on any other day; one at 7 am, the rest from 6 pm. */
function weekly(until: number) {
	const rows: PlayEvent[] = [];
	for (let d = 0; at(2026, 8, 1 + d) < until; d++) {
		const n = [4, 10, 12, 4, 4, 4, 4][new Date(at(2026, 8, 1 + d)).getDay()];
		for (let i = 0; i < n; i++) {
			const t = at(2026, 8, 1 + d, i ? 18 : 7, i * 5);
			if (t < until) rows.push(play(t, i));
		}
	}
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (from, to, onChunk) =>
			onChunk(rows.filter((r) => r.startedAt >= from && r.startedAt < to)),
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const { weekday } = makeHistoryProvider(store, "local", "Test");
	assert.ok(weekday);
	const count = async (id: PeriodId, span: { start: number; end: number }) =>
		(await weekday({ window: { id, ...span }, rank: "streams", limit: 10 })).counts;
	return { count, data: { firstPlayAt: rows[0].startedAt, lastEntryAt: rows[rows.length - 1].startedAt } };
}

test("the time before has the numbers of the same days picked on the ruler", async () => {
	const { count, data } = weekly(at(2026, 12, 21, 23));
	const win = periodWindow("last-4-weeks", NOW);
	// A skip this morning, so today is one of the days.
	const before = beforeOf(win, { ...data, lastEntryAt: NOW - HOUR });
	assert.ok(before);
	// 28 October to 24 November off the calendar, both of them whole.
	assert.deepEqual(before, { start: at(2026, 10, 28), end: at(2026, 11, 25) });
	const counts = await count(win.id, before);
	const free = periodWindow(freePeriod(at(2026, 10, 28), at(2026, 11, 24)), NOW);
	assert.deepEqual(counts, await count(free.id, free));
	// Four of each weekday: 4 x 10, 4 x 12, 4 x 4.
	assert.deepEqual(counts, [40, 48, 16, 16, 16, 16, 16]);
	const { avg, bars } = perWeekday(counts, weekdayDays(before.start, before.end - 1));
	assert.deepEqual([avg[0], avg[1], soleWinner(bars)], [10, 12, 1]);
});

test("the time before ends with a whole day, and never inside the chosen one", () => {
	const data = { firstPlayAt: at(2020, 1, 1), lastEntryAt: NOW };
	const days = (id: PeriodId, now = NOW) => beforeOf(rhythmWindow(periodWindow(id, now), now).win, data);
	assert.deepEqual(days("this-month"), { start: at(2026, 11, 1), end: at(2026, 11, 23) });
	assert.deepEqual(days("this-year"), { start: at(2025, 1, 1), end: at(2025, 12, 23) });
	assert.deepEqual(days("last-month"), { start: at(2026, 10, 1), end: at(2026, 11, 1) });
	assert.deepEqual(days("today"), { start: at(2026, 10, 28), end: at(2026, 11, 25) });
	assert.deepEqual(days("2026-12-01..2026-12-22"), { start: at(2026, 11, 9), end: at(2026, 12, 1) });
	// 31 March is compared with 28 February, whose midnight is where March begins.
	const march = at(2026, 3, 31, 9);
	const february = beforeOf(periodWindow("this-month", march), { ...data, lastEntryAt: march });
	assert.deepEqual(february, { start: at(2026, 2, 1), end: at(2026, 3, 1) });
	// An export that ends on 12 December at 3:52 pm: 18 days, and the 18 of the four weeks before.
	const old = beforeOf(periodWindow("last-4-weeks", NOW), { ...data, lastEntryAt: at(2026, 12, 12, 15, 52) });
	assert.deepEqual(old, { start: at(2026, 10, 28), end: at(2026, 11, 15) });
});

test("a percentage still compares up to the same time of day", () => {
	assert.deepEqual(periodWindow("last-4-weeks", NOW).previous, {
		start: at(2026, 10, 28),
		end: at(2026, 11, 24, 8) + 1,
	});
	assert.deepEqual(periodWindow("2026-12-22..2026-12-22", NOW).previous, {
		start: at(2026, 12, 21),
		end: at(2026, 12, 21, 8) + 1,
	});
});

test("a free period up to today says that its comparison stops at this time of day", () => {
	const text = (id: PeriodId, now: number, current = HOUR, before = 2 * HOUR) =>
		formatDelta(current, before, comparisonId(id, undefined, now))?.text;
	assert.equal(
		text("2026-12-22..2026-12-22", NOW),
		de
			? "50\u00a0% weniger als am Tag davor bis zu dieser Uhrzeit"
			: "50% less than the day before, up to this time of day",
	);
	assert.equal(
		text("2026-12-16..2026-12-22", NOW),
		de
			? "50\u00a0% weniger als in den 7 Tagen davor bis zu dieser Uhrzeit"
			: "50% less than the 7 days before, up to this time of day",
	);
	assert.equal(
		text("2026-12-16..2026-12-22", NOW, HOUR, 0),
		de
			? "Keine Plays in den 7 Tagen davor bis zu dieser Uhrzeit"
			: "nothing in the 7 days before, up to this time of day",
	);
	assert.equal(
		text("2026-12-22..2026-12-22", NOW, HOUR, 0),
		de ? "Keine Plays am Tag davor bis zu dieser Uhrzeit" : "nothing the day before, up to this time of day",
	);
	// The same days a second later than midnight, and days long over: whole days, short words.
	const over = at(2026, 12, 23);
	assert.equal(
		text("2026-12-22..2026-12-22", over),
		de ? "50\u00a0% weniger als am Tag davor" : "50% less than the day before",
	);
	assert.equal(
		text("2026-11-02..2026-11-08", NOW),
		de ? "50\u00a0% weniger als in den 7 Tagen davor" : "50% less than the 7 days before",
	);
	assert.equal(
		text("2026-11-02..2026-11-08", NOW, HOUR, 0),
		de ? "Keine Plays in den 7 Tagen davor" : "nothing in the 7 days before",
	);
	// March has a clock change in Berlin and New York, and 31 days.
	assert.equal(comparisonId("2026-03-01..2026-03-31", undefined, NOW), "days-31");
	assert.equal(comparisonId("2026-12-16..2026-12-22", at(2026, 12, 18), NOW), "part");
});

test("rank marks say how far the period before was counted", () => {
	const says = (id: PeriodId, dataUntil?: number) => periodBefore(periodWindow(id, NOW), dataUntil);
	const whole = de ? "im Zeitraum davor" : "in the period before";
	const running = de ? "im Zeitraum davor bis zum selben Zeitpunkt" : "in the period before, up to the same point";
	for (const id of ["today", "this-week", "this-month", "last-4-weeks", "this-year", "2026-12-01..2026-12-22"] as const)
		assert.equal(says(id), running, id);
	// These are compared with whole days, the 6 months too: they end where the 6 months begin.
	for (const id of ["last-month", "last-6-months", "2026-11-02..2026-11-08"] as const)
		assert.equal(says(id), whole, id);
	assert.equal(
		says("last-month", at(2026, 11, 20)),
		de ? "im gleichen Abschnitt davor" : "on the matching days before",
	);
	assert.equal(endsMidDay(yearWindow(2025, NOW).previous as { start: number; end: number }), false);
	assert.equal(endsMidDay(windowUpTo(periodWindow("last-month", NOW), at(2026, 11, 20, 9))), true);
});

test("a short period is measured over the days there is data for", () => {
	const win = rhythmWindow(periodWindow("today", NOW), NOW).win;
	assert.deepEqual(measuredDays(win, {}), { start: at(2026, 11, 25), end: NOW + 1 });
	const last = at(2026, 12, 12, 15, 52);
	assert.deepEqual(measuredDays(win, { first: at(2024, 1, 1), last }), { start: at(2026, 11, 25), end: last + 1 });
	// 25 November to 12 December are 18 days.
	assert.equal(
		weekdayDays(at(2026, 11, 25), last).reduce((a, n) => a + n, 0),
		18,
	);
	assert.equal(measuredDays(win, { first: at(2026, 12, 1, 9), last }).start, at(2026, 12, 1, 9));
	// Midnight is where the data ends, not a day later: nobody knows about this morning yet.
	assert.equal(measuredDays(win, { last: NOW - 7 * HOUR }).end, NOW + 1);
	assert.equal(measuredDays(win, { last: NOW - 20 * HOUR }).end, NOW - 20 * HOUR + 1);
	// Nothing at all in these days: they are still the ones that were looked at.
	assert.equal(measuredDays(win, { last: at(2024, 1, 1) }), win);
	assert.equal(measuredDays(win, { first: NOW + HOUR }), win);
});

test("a week that is over is not called running", () => {
	const days: DayCount[] = Array.from({ length: 9 }, (_, i) => {
		const d = new Date(2026, 10, 16 + i);
		return { date: `2026-11-${d.getDate()}`, count: 1, durationMs: 0 };
	});
	// Monday 16 to Tuesday 24 November 2026: the second week ends with Sunday the 29th.
	const weeks = weeksOf(days, "monday");
	assert.equal(runningWeek(weeks, at(2026, 11, 24, 12)), 1);
	assert.equal(runningWeek(weeks, at(2026, 11, 29, 23, 59)), 1);
	assert.equal(runningWeek(weeks, at(2026, 11, 30)), -1);
	assert.equal(runningWeek(weeks, at(2027, 1, 5)), -1);
	assert.equal(runningWeek([], NOW), -1);
});

test("a day without entries is outside the data from its first hour on, a quiet one with a skip is not", () => {
	const days: DayCount[] = Array.from({ length: 9 }, (_, i) => ({
		date: `2026-12-${14 + i}`,
		count: i < 8 ? 1 : 0,
		durationMs: 0,
	}));
	const today = (last: number) => calendarOf(days, "monday", { first: at(2026, 1, 1), last }).pop();
	assert.equal(today(at(2026, 12, 22, 0, 5))?.outside, undefined);
	assert.equal(today(at(2026, 12, 21, 23, 55))?.outside, true);
	assert.equal(today(at(2026, 12, 21, 19))?.outside, true);
});

test("five plays name a strongest day, also where the averages add up to a hair less than five", () => {
	// 1 to 22 December 2026. Without rounding up, these come to 4.999...
	const days = [3, 4, 3, 3, 3, 3, 3];
	assert.equal(soleWinner(perWeekday([2, 1, 1, 1, 0, 0, 0], days).bars), 0);
	assert.equal(soleWinner(perWeekday([0, 1, 2, 1, 1, 0, 0], days).bars), 2);
	// Four plays stay too few.
	assert.equal(soleWinner(perWeekday([2, 1, 1, 0, 0, 0, 0], days).bars), -1);
});
