/**
 * Every day in its own dot of the time ruler, and Page Down from its end to the last whole months.
 * Expected dots are counted out day by day in whole numbers, expected months come from the calendar.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Days, dayNumber, dotCounts, keyMove } from "../src/web/ui/timeline-core";
import { at } from "./helpers";

const n = (y: number, m: number, d: number) => dayNumber(at(y, m, d));
const FIRST = Date.UTC(2025, 0, 10);
const date = (i: number) => new Date(FIRST + i * 86_400_000).toISOString().slice(0, 10);
const reachOf = (days: number) => ({ from: n(2025, 1, 10), to: n(2025, 1, 10) + days - 1 });

test("as many dots as days: every day is in its own", () => {
	for (let days = 7; days <= 400; days++) {
		// Every day another number, so a day in the wrong dot can't hide.
		const plays = Array.from({ length: days }, (_, i) => ({ date: date(i), count: i + 1 }));
		assert.deepEqual(
			dotCounts(plays, reachOf(days), days),
			plays.map((d) => d.count),
			`${days} days`,
		);
	}
});

test("fewer dots than days: a day is in the dot its beginning lies in", () => {
	for (const [days, dots] of [
		[45, 40],
		[90, 83],
		[120, 48],
		[400, 83],
	]) {
		const want: number[] = Array(dots).fill(0);
		// Cut into days × dots equal pieces, a day is `dots` of them long and a dot is `days`.
		let dot = 0;
		for (let i = 0; i < days; i++) {
			while ((dot + 1) * days <= i * dots) dot++;
			want[dot]++;
		}
		const plays = Array.from({ length: days }, (_, i) => ({ date: date(i), count: 1 }));
		assert.deepEqual(dotCounts(plays, reachOf(days), dots), want, `${days} days, ${dots} dots`);
	}
});

/** Presses the keys one after the other, as the ruler does: months moved to its end are still months. */
function press(d: Days, months: number, reach: Days, ...keys: string[]): Days {
	return keys.reduce((now, key) => keyMove(now, "all", key, reach, months) ?? now, d);
}

test("Page Down leads from the end of the ruler to February on the last days of March", () => {
	const february = { from: n(2026, 2, 1), to: n(2026, 2, 28) };
	for (const today of [28, 29, 30, 31]) {
		const reach = { from: n(2025, 1, 10), to: n(2026, 3, today) };
		assert.notDeepEqual(press(february, 1, reach, "End"), february, `${today} March`);
		assert.deepEqual(press(february, 1, reach, "End", "PageDown"), february, `${today} March`);
	}
	// 29 days in a leap year.
	const leap = { from: n(2024, 2, 1), to: n(2024, 2, 29) };
	for (const today of [29, 30, 31])
		assert.deepEqual(press(leap, 1, { from: n(2023, 1, 10), to: n(2024, 3, today) }, "End", "PageDown"), leap);
});

test("the days at the end begin on the 1st: Page Down still goes to the last whole months", () => {
	// Up to 30 July: April to June are 91 days, and so are 1 May to 30 July.
	const reach = { from: n(2025, 1, 10), to: n(2026, 7, 30) };
	const spring = { from: n(2026, 4, 1), to: n(2026, 6, 30) };
	assert.deepEqual(press(spring, 3, reach, "End"), { from: n(2026, 5, 1), to: n(2026, 7, 30) });
	assert.deepEqual(press(spring, 3, reach, "End", "PageDown"), spring);
	// Whole months still move by as many as they are.
	assert.deepEqual(press(spring, 3, reach, "PageDown"), { from: n(2026, 1, 1), to: n(2026, 3, 31) });
});

test("on every day of two years, one to twelve months come back whole from both ends", () => {
	for (let i = 0; i < 731; i++) {
		const today = new Date(2026, 0, 1 + i);
		const [y, m] = [today.getFullYear(), today.getMonth() + 1];
		const lastDay = new Date(y, m, 0).getDate() === today.getDate();
		// The last month that is over; Date turns month 0 into December before.
		const over = lastDay ? m : m - 1;
		const reach = { from: n(2024, 1, 10), to: dayNumber(today.getTime()) };
		for (const months of [1, 2, 3, 6, 12]) {
			const last = { from: n(y, over - months + 1, 1), to: n(y, over + 1, 1) - 1 };
			const says = `${y}-${m}-${today.getDate()}, ${months} months`;
			const end = press(last, months, reach, "End");
			assert.equal(end.to, reach.to, says);
			if (!lastDay) assert.deepEqual(press(end, months, reach, "PageDown"), last, says);
			assert.deepEqual(press(end, months, reach, "PageUp"), end, says);
			const first = { from: n(2024, 2, 1), to: n(2024, 2 + months, 1) - 1 };
			const start = press(first, months, reach, "Home");
			assert.equal(start.from, reach.from, says);
			assert.deepEqual(press(start, months, reach, "PageUp"), first, says);
			assert.deepEqual(press(start, months, reach, "PageDown"), start, says);
		}
	}
});
