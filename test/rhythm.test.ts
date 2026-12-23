/** Hours and weekdays belong to the chosen days: which days are measured, divided by, and shown in Mint. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { storedSpan } from "../src/shared/providers/local/stored-span";
import {
	fourWeeksTo,
	freePeriod,
	isShort,
	type PeriodId,
	periodWindow,
	rhythmWindow,
	windowDays,
} from "../src/shared/providers/periods";
import { setSetting } from "../src/shared/settings/registry";
import { clearImported } from "../src/shared/storage/wipe";
import { mintWeeks, perWeekday, type Week, weekdayDays } from "../src/web/ui/times-core";
import { at, entry, file } from "./helpers";

const NOW = at(2026, 12, 22, 12);
const free = (first: number, last: number, now = NOW) => periodWindow(freePeriod(first, last), now);

beforeEach(async () => {
	await clearImported();
	setSetting("countPrivate", true);
});

test("a short period in the past is measured over the 28 days that end with it, not with today", () => {
	const r = rhythmWindow(free(at(2024, 5, 13), at(2024, 5, 15)), NOW);
	assert.equal(r.widened, true);
	assert.deepEqual(r.win, { id: "2024-04-18..2024-05-15", start: at(2024, 4, 18), end: at(2024, 5, 16) });
	// Yesterday is over as well.
	const yesterday = rhythmWindow(free(at(2026, 12, 21), at(2026, 12, 21)), NOW);
	assert.deepEqual(yesterday.win, { id: "2026-11-24..2026-12-21", start: at(2026, 11, 24), end: at(2026, 12, 22) });
});

test("a short period that ends today keeps the four weeks every source knows", () => {
	const four = periodWindow("last-4-weeks", NOW);
	const short: PeriodId[] = ["today", "this-week", freePeriod(at(2026, 12, 20), NOW)];
	for (const id of short) {
		const { win, widened } = rhythmWindow(periodWindow(id, NOW), NOW);
		assert.deepEqual([widened, win.id, win.start, win.end], [true, "last-4-weeks", four.start, four.end], id);
	}
	for (const id of ["last-4-weeks", "last-month", "this-year", "all-time"] as const)
		assert.equal(rhythmWindow(periodWindow(id, NOW), NOW).widened, false, id);
});

test("14 calendar days are long enough and 13 are not, whatever the clocks do", () => {
	// Over the changes to and from summer time in Europe and America, up to today, and an ordinary fortnight.
	for (const [y, m, d] of [
		[2026, 3, 23],
		[2026, 3, 2],
		[2025, 10, 20],
		[2025, 10, 27],
		[2026, 12, 9],
		[2026, 6, 1],
	]) {
		const start = at(y, m, d);
		const w = free(start, at(y, m, d + 13));
		assert.deepEqual([windowDays(w), isShort(w)], [14, false], w.id);
		assert.equal(rhythmWindow(w, NOW).win, w);
		assert.equal(isShort(free(start, at(y, m, d + 12))), true, w.id);
	}
	const four = fourWeeksTo(free(at(2026, 4, 1), at(2026, 4, 5)));
	assert.deepEqual([four.start, four.end], [at(2026, 3, 9), at(2026, 4, 6)]);
});

test("private sessions left out: weekdays are divided by the days since the first play that counts", async () => {
	// Private only from 1 March 2026, then as many open plays a day as the weekday's number, Monday 1.
	const rows = [];
	for (let d = 1; d <= 14; d++) rows.push(entry(at(2026, 3, d, 9), "Geheim", "P", 200_000, { incognito_mode: true }));
	for (let i = 0; i < 47; i++) {
		const day = new Date(2026, 2, 15 + i);
		for (let n = 0; n < (day.getDay() || 7); n++) rows.push(entry(at(2026, 3, 15 + i, 10, n * 5), `Lied${n}`, "O"));
	}
	await importFile(file("Streaming_History_Audio_2026.json", rows));
	const all = { window: periodWindow("all-time", at(2026, 5, 1)), rank: "streams" as const, limit: 1 };
	assert.equal((await storedSpan())?.counts, at(2026, 3, 1, 9));

	setSetting("countPrivate", false);
	const span = await storedSpan();
	assert.deepEqual([span?.first, span?.counts], [at(2026, 3, 1, 9), at(2026, 3, 15, 10)]);
	const counts = (await localProvider.weekday?.(all))?.counts ?? [];
	// Counted with Python's calendar: 7 of each day from 15 March to 30 April, but 6 Fridays and Saturdays.
	assert.deepEqual(counts, [7, 14, 21, 28, 30, 36, 49]);
	const days = weekdayDays(span?.counts ?? 0, span?.last ?? 0);
	assert.deepEqual(days, [7, 7, 7, 7, 6, 6, 7]);
	assert.deepEqual(perWeekday(counts, days).avg, [1, 2, 3, 4, 5, 6, 7]);
});

test("nothing but private sessions: nothing counts, the history still has its days", async () => {
	const secret = entry(at(2026, 3, 1, 9), "Geheim", "P", 200_000, { incognito_mode: true });
	await importFile(file("Streaming_History_Audio_2026.json", [secret]));
	setSetting("countPrivate", false);
	assert.deepEqual(await storedSpan(), { first: at(2026, 3, 1, 9), last: at(2026, 3, 1, 9), counts: null });
});

test("a day without midnight is compared from the midnight before", () => {
	const zone = process.env.TZ;
	try {
		// Expected values from Python's zoneinfo: the day before from 0:00 to 15:00.
		for (const [tz, now, start, from, to] of [
			["Africa/Cairo", 1777032000000, 1776981600000, 1776895200000, 1776949200000],
			["Asia/Beirut", 1774785600000, 1774735200000, 1774648800000, 1774702800000],
		] as const) {
			process.env.TZ = tz;
			const w = periodWindow("today", now);
			assert.equal(new Date(w.start).getHours(), 1, tz);
			assert.deepEqual([w.start, w.previous?.start], [start, from], tz);
			// The window includes "now", so its end is one millisecond later.
			assert.equal(w.previous?.end, to + 1, tz);
		}
	} finally {
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	}
});

test("what is said about Mint is what the weeks show", () => {
	/** 26 Mondays up to 21 December 2026; the first `empty` weeks have no data. */
	const weeks = (empty = 0): Week[] =>
		Array.from({ length: 26 }, (_, i) => ({
			date: "",
			start: at(2026, 6, 29 + i * 7),
			end: at(2026, 6, 36 + i * 7),
			count: i < empty ? undefined : 5,
		}));
	const all = periodWindow("all-time", NOW);
	assert.deepEqual(mintWeeks(weeks(), all), { from: 0, to: 25, says: "all" });
	// Every week lies in the period, but nothing before them does.
	const exact = { start: weeks()[0].start, end: all.end };
	assert.deepEqual(mintWeeks(weeks(), exact), { from: 0, to: 25, says: "some" });
	assert.equal(mintWeeks(weeks(23), all).says, "some");
	assert.equal(mintWeeks(weeks(25), all).says, "one");
	// May to August reaches further back, but ends in the tenth week.
	assert.deepEqual(mintWeeks(weeks(), free(at(2026, 5, 1), at(2026, 8, 31))), { from: 0, to: 9, says: "some" });
	assert.deepEqual(mintWeeks(weeks(), free(at(2025, 3, 3), at(2025, 3, 9))), { from: -1, to: -1, says: "before" });
	assert.equal(mintWeeks(weeks(), periodWindow("this-week", NOW)).says, "one");
	assert.equal(mintWeeks(weeks(20), free(at(2026, 7, 1), at(2026, 7, 20))).says, "none");
});
