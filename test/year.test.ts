import assert from "node:assert/strict";
import { test } from "node:test";
import { dateKey } from "../src/shared/providers/periods";
import type { DayCount } from "../src/shared/providers/types";
import { daysIn, daysSince, openingYear, yearDays, yearMonths, yearsWithPlays } from "../src/web/ui/year-core";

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
