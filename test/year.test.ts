import assert from "node:assert/strict";
import { test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { dateKey, periodWindow } from "../src/shared/providers/periods";
import type { DayCount } from "../src/shared/providers/types";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import {
	biggestDays,
	daysAgo,
	daysIn,
	daysSince,
	firstMonth,
	openingYear,
	yearDays,
	yearMonths,
	yearsWithPlays,
} from "../src/web/ui/year-core";
import { at, entry, file } from "./helpers";

const day = (date: string, count: number, unknown = false): DayCount => ({
	date,
	count,
	durationMs: 0,
	...(unknown && { unknown }),
});

test("your year: 1 January counts all year, also just after midnight in summer time", () => {
	assert.equal(daysSince(2026, new Date(2026, 0, 1, 0, 0)), 1);
	assert.equal(daysSince(2026, new Date(2026, 5, 10, 0, 40)), 161);
	assert.equal(daysSince(2026, new Date(2026, 5, 10, 23, 59)), 161);
	assert.equal(daysSince(2026, new Date(2026, 11, 31, 12)), 365);
	assert.equal(daysSince(2024, new Date(2024, 11, 31, 12)), 366);
	assert.equal(daysSince(2025, new Date(2026, 0, 1, 0, 5)), 366);
	assert.equal(daysIn(2026), 365);
	assert.equal(daysIn(2024), 366);
	assert.equal(dateKey(daysAgo(0, new Date(2026, 5, 10, 0, 40))), "2026-06-10");
	assert.equal(dateKey(daysAgo(160, new Date(2026, 5, 10, 0, 40))), "2026-01-01");
	// The way sources count back: today minus (days - 1) has to land on 1 January.
	for (let month = 0; month < 12; month++) {
		const now = new Date(2026, month, 15, 0, 20);
		const first = new Date(2026, month, 15 - (daysSince(2026, now) - 1));
		assert.equal(dateKey(first.getTime()), "2026-01-01");
	}
});

test("your year: only years with plays, and it opens on the right one", () => {
	const days = [day("2019-05-01", 2), day("2020-01-01", 0), day("2021-12-31", 1), day("2026-01-02", 3)];
	assert.deepEqual(yearsWithPlays(days), [2026, 2021, 2019]);
	assert.equal(openingYear([2026, 2025], new Date(2026, 11, 22)), 2026);
	assert.equal(openingYear([2027, 2026], new Date(2027, 0, 2)), 2026);
	assert.equal(openingYear([2027], new Date(2027, 0, 2)), 2027);
	assert.equal(openingYear([2021, 2020, 2019], new Date(2026, 11, 22)), 2021);
	assert.equal(openingYear([], new Date(2026, 11, 22)), 2026);
});

test("your year: a month with a day that wasn't loaded has no number", () => {
	const got = yearDays(
		[
			day("2025-12-31", 9),
			day("2026-01-05", 0, true),
			day("2026-02-01", 0, true),
			day("2026-02-02", 4),
			day("2026-03-01", 5),
		],
		2026,
	);
	assert.equal(got.complete, false);
	assert.deepEqual(got.months.slice(0, 4), [undefined, undefined, 5, 0]);
	assert.deepEqual(
		got.days.map((d) => d.date),
		["2026-02-02", "2026-03-01"],
	);
	const whole = yearDays([day("2026-01-01", 1), day("2026-01-31", 2)], 2026);
	assert.equal(whole.complete, true);
	assert.equal(whole.months[0], 3);
	assert.deepEqual(
		yearMonths(
			[
				{ month: "2026-01", count: 7 },
				{ month: "2026-02", count: 0, unknown: true },
				{ month: "2025-03", count: 1 },
			],
			2026,
		).slice(0, 3),
		[7, undefined, 0],
	);
});

test("your year: days after the end of an export don't count as days without music", () => {
	const days = [day("2026-12-03", 1), day("2026-12-04", 2), day("2026-12-05", 0)];
	assert.equal(yearDays(days, 2026, at(2026, 12, 4, 18)).days.length, 2);
	assert.equal(yearDays(days, 2026).days.length, 3);
});

test("your year: days before the first play don't count as days without music", () => {
	const year = Array.from({ length: 365 }, (_, i) =>
		day(dateKey(new Date(2025, 0, 1 + i).getTime()), i >= 287 ? 1 : 0),
	);
	// 15 October to 31 December: 17 + 30 + 31 days.
	const got = yearDays(year, 2025, undefined, at(2025, 10, 15, 21));
	assert.equal(got.days.length, 78);
	assert.equal(got.from, "2025-10-15");
	assert.equal(firstMonth(got.months, got.from), 9);
	// The day the data ends still counts on the other side.
	assert.equal(yearDays(year, 2025, at(2025, 10, 20, 9), at(2025, 10, 15, 21)).days.length, 6);
	// Begun in an earlier year, on 1 January, or not known: the whole year counts.
	for (const first of [at(2024, 3, 1), at(2025, 1, 1, 0, 5), undefined]) {
		const whole = yearDays(year, 2025, undefined, first);
		assert.equal(whole.days.length, 365);
		assert.equal(whole.from, undefined);
		assert.equal(firstMonth(whole.months, whole.from), 0);
	}
	// An account made on 1 November that also holds older plays.
	assert.equal(yearDays(year, 2025, undefined, at(2025, 11, 1)).from, "2025-10-15");
	// Days that couldn't be loaded stay unknown, also before the account was made.
	const part = yearDays([day("2025-01-01", 0, true), ...year.slice(1)], 2025, undefined, at(2025, 10, 15));
	assert.equal(part.complete, false);
	assert.equal(part.months[0], undefined);
});

test("your year: days that share the top are all the biggest", () => {
	const dates = (list: DayCount[]) => biggestDays(list).map((d) => d.date);
	assert.deepEqual(dates([day("2025-01-02", 24), day("2025-03-01", 7), day("2025-05-05", 24)]), [
		"2025-01-02",
		"2025-05-05",
	]);
	assert.deepEqual(dates([day("2025-01-02", 3), day("2025-01-03", 4)]), ["2025-01-03"]);
	assert.deepEqual(dates([day("2025-01-02", 0)]), []);
});

test("your year: an old export says when it begins, so its years can be offered", async () => {
	await clearPlayEvents();
	const first = at(2019, 3, 1, 12);
	await importFile(
		file("Streaming_History_Audio_0.json", [
			entry(first, "One"),
			entry(at(2021, 12, 30, 12), "Two"),
		]) as unknown as File,
	);
	const args = { rank: "streams" as const, limit: 5 };
	const all = await localProvider.summary?.({ ...args, window: periodWindow("all-time") });
	assert.equal(all?.firstPlayAt, first);
	const days = await localProvider.daily?.({ days: daysSince(2019) });
	assert.deepEqual(yearsWithPlays(days ?? []), [2021, 2019]);
	await clearPlayEvents();
});
