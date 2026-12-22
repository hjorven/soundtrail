import assert from "node:assert/strict";
import { test } from "node:test";
import { freePeriod, periodWindow, rhythmWindow } from "../src/shared/providers/periods";
import type { DayCount } from "../src/shared/providers/types";
import { trailDays } from "../src/web/ui/history-core";
import {
	beforeOf,
	calendarAsk,
	calendarDays,
	calendarOf,
	DOT,
	dayLevels,
	dialSizes,
	hourAt,
	onScaleOf,
	perWeekday,
	shortTurn,
	turnTo,
	weekdayDays,
	weekdayOrder,
	weeksOf,
} from "../src/web/ui/times-core";
import { soleWinner } from "../src/web/ui/winner";
import { at } from "./helpers";

const key = (d: Date) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The answer of a source: `n` days up to `now`. */
const daysTo = (now: number, n: number, count: (date: string) => number): DayCount[] => {
	const t = new Date(now);
	return Array.from({ length: n }, (_, i) => {
		const date = key(new Date(t.getFullYear(), t.getMonth(), t.getDate() - (n - 1) + i));
		return { date, count: count(date), durationMs: 0 };
	});
};

test("the strongest weekday goes by the average, not by how often it came up", () => {
	// 1 to 22 December 2026 off a paper calendar: Tuesdays 1, 8, 15, 22; Sundays 6, 13, 20.
	const days = weekdayDays(at(2026, 12, 1), at(2026, 12, 22, 12));
	assert.deepEqual(days, [3, 4, 3, 3, 3, 3, 3]);
	const { avg, bars } = perWeekday([30, 81, 30, 30, 30, 30, 63], days);
	assert.equal(avg[1], 20.25);
	assert.equal(avg[6], 21);
	assert.equal(soleWinner(bars), 6);
	// March 2026 has the change to summer time and five Sundays, Mondays and Tuesdays.
	assert.deepEqual(weekdayDays(at(2026, 3, 1), at(2026, 3, 31, 23)), [5, 5, 4, 4, 4, 4, 5]);
	// A single day, a Wednesday; and before 1970 nothing breaks.
	assert.deepEqual(weekdayDays(at(2026, 12, 23), at(2026, 12, 23, 1)), [0, 0, 1, 0, 0, 0, 0]);
	assert.equal(
		weekdayDays(at(1969, 12, 29), at(1970, 1, 4)).every((n) => n === 1),
		true,
	);
});

test("averages keep the rule for naming a winner: five plays, and no tie", () => {
	assert.equal(soleWinner(perWeekday([0, 5, 0, 0, 0, 0, 0], [3, 4, 3, 3, 3, 3, 3]).bars), 1);
	assert.equal(soleWinner(perWeekday([0, 4, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]).bars), -1);
	assert.equal(soleWinner(perWeekday([6, 8, 0, 0, 0, 0, 0], [3, 4, 3, 3, 3, 3, 3]).bars), -1);
	assert.deepEqual(perWeekday([0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]).bars, [0, 0, 0, 0, 0, 0, 0]);
	// Plays on a weekday the period never had still count.
	assert.equal(perWeekday([2, 0, 0, 0, 0, 0, 0], [0, 1, 1, 1, 1, 1, 1]).avg[0], 2);
});

test("weeks begin on the chosen day everywhere, and there are always 26 whole ones", () => {
	// 20 December 2026 is a Sunday, 22 December a Tuesday.
	for (const [now, start, length] of [
		[at(2026, 12, 20, 12), "sunday", 25 * 7 + 1],
		[at(2026, 12, 20, 12), "monday", 26 * 7],
		[at(2026, 12, 22, 12), "sunday", 25 * 7 + 3],
		[at(2026, 12, 22, 12), "monday", 25 * 7 + 2],
	] as const) {
		assert.equal(calendarDays(start, now), length);
		const shown = calendarOf(
			daysTo(now, length, () => 1),
			start,
			null,
			now,
		);
		assert.equal(new Date(`${shown[0].date}T00:00`).getDay(), start === "sunday" ? 0 : 1);
		const weeks = weeksOf(shown, start);
		assert.equal(weeks.length, 26);
		assert.equal(weeks[0].count, 7);
	}
	assert.equal(weekdayOrder("sunday")[0], 6);
	assert.equal(weekdayOrder("monday")[0], 0);
});

test("a list saved with the other start of the week is cut to whole weeks", () => {
	const now = at(2026, 12, 22, 12);
	const shown = calendarOf(
		daysTo(now, 25 * 7 + 3, () => 1),
		"monday",
		null,
		now,
	);
	assert.equal(new Date(`${shown[0].date}T00:00`).getDay(), 1);
});

test("days before the data begins and after it ends are no days without music", () => {
	const now = at(2026, 12, 22, 12);
	const span = { first: at(2026, 12, 9, 20), last: at(2026, 12, 18, 9) };
	const days = daysTo(now, calendarDays("monday", now), (d) => (d === "2026-12-09" || d === "2026-12-18" ? 3 : 0));
	const shown = calendarOf(days, "monday", span, now);
	// 9 to 18 December: ten days that are known, eight of them silent.
	assert.equal(shown.filter((d) => !d.outside).length, 10);
	const weeks = weeksOf(shown, "monday");
	assert.deepEqual(
		weeks.slice(-4).map((w) => w.count),
		[undefined, 3, 3, undefined],
	);
	// Last entry this morning: today isn't over, so nothing is outside at the end.
	const fresh = calendarOf(days, "monday", { ...span, last: at(2026, 12, 22, 9) }, now);
	assert.equal(fresh[fresh.length - 1].outside, undefined);
});

test("an export that ended long ago shows the 26 weeks up to its end", () => {
	const now = at(2026, 12, 22, 12);
	const span = { first: at(2022, 1, 1), last: at(2024, 11, 30, 21) };
	const { days, old } = calendarAsk("monday", span, now);
	assert.equal(old, true);
	const shown = calendarOf(
		daysTo(now, days, (d) => (d <= "2024-11-30" ? 2 : 0)),
		"monday",
		span,
		now,
	);
	// 30 November 2024 was a Saturday, so its week runs from 25 November to 1 December.
	assert.equal(shown.length, 182);
	assert.equal(shown[181].date, "2024-12-01");
	assert.equal(shown[181].outside, true);
	assert.equal(shown[0].date, "2024-06-03");
	assert.equal(shown.filter((d) => d.count > 0).length, 181);
	// Still inside the last 26 weeks: they stay the last 26 weeks.
	assert.equal(calendarAsk("monday", { ...span, last: at(2026, 7, 10) }, now).old, false);
});

test("one day with 400 plays doesn't flatten the calendar", () => {
	const counts = Array.from({ length: 170 }, (_, i) => 5 + (i % 31));
	const level = dayLevels([...counts, 400, 0]);
	const used = [1, 2, 3, 4].map((l) => counts.filter((c) => level(c) === l).length);
	assert.ok(
		used.every((n) => n >= 10),
		`steps used: ${used}`,
	);
	assert.equal(level(400), 4);
	assert.equal(level(0), 0);
	// Few days: the largest sets the scale.
	assert.deepEqual([1, 2, 3, 4].map(dayLevels([1, 2, 3, 4])), [1, 2, 3, 4]);
	assert.equal(dayLevels([])(0), 0);
});

test("the dial reads the nearest hour and goes round midnight", () => {
	assert.equal(hourAt(0), 0);
	assert.equal(hourAt(90), 6);
	assert.equal(hourAt(-90), 18);
	assert.equal(hourAt(-15), 23);
	assert.equal(hourAt(353), 0);
	// 7.5 degrees is the border between 0 and 1; whoever is being read keeps it a little longer.
	assert.equal(hourAt(8), 1);
	assert.equal(hourAt(8, 0), 0);
	assert.equal(hourAt(9.5, 0), 1);
	assert.equal(shortTurn(345, 0), 15);
	assert.equal(shortTurn(0, 345), -15);
	assert.equal(shortTurn(725, 0), -5);
	assert.equal(turnTo("ArrowRight", 23), 0);
	assert.equal(turnTo("ArrowUp", 0), 23);
	assert.equal(turnTo("End", 5), 23);
	assert.equal(turnTo("a", 5), null);
});

test("the trail is solid while music goes on, dotted over a pause, and split by local days", () => {
	const play = (...t: [number, number, number, number, number]) => ({
		uri: "",
		name: "Song",
		artistName: "Artist",
		playedAt: at(...t),
	});
	const days = trailDays([
		play(2026, 12, 22, 0, 10),
		play(2026, 12, 21, 23, 55), // 15 minutes before, across midnight
		play(2026, 12, 21, 23, 25), // exactly 30 minutes
		play(2026, 12, 19, 23, 25),
	]);
	assert.deepEqual(
		days.map((d) => [d.date, d.plays.length]),
		[
			["2026-12-22", 1],
			["2026-12-21", 2],
			["2026-12-19", 1],
		],
	);
	const flat = days.flatMap((d) => d.plays);
	assert.deepEqual(
		flat.map((p) => [p.index, p.up, p.down, p.pause]),
		[
			[0, undefined, "line", undefined],
			[1, "line", "dots", 30 * 60_000],
			[2, "dots", "dots", 48 * 3_600_000],
			[3, "dots", undefined, undefined],
		],
	);
	assert.deepEqual(trailDays([]), []);
});

test("the time before is there only when the data reaches back over all of it", () => {
	const now = at(2026, 12, 22, 12);
	const four = rhythmWindow(periodWindow("last-4-weeks", now), now).win;
	// 25 November to 22 December; the 28 days before begin on 28 October.
	const before = { start: at(2026, 10, 28), end: at(2026, 11, 24, 12) + 1 };
	assert.deepEqual(beforeOf(four, { firstPlayAt: at(2026, 1, 1), lastEntryAt: now }), before);
	assert.equal(beforeOf(four, { firstPlayAt: at(2026, 11, 5), lastEntryAt: now }), undefined);
	assert.equal(beforeOf(four, { firstPlayAt: undefined, lastEntryAt: undefined }), undefined);
	// The data ends on 10 December: the same stretch before ends on 12 November.
	assert.deepEqual(beforeOf(four, { firstPlayAt: at(2026, 1, 1), lastEntryAt: at(2026, 12, 10, 9) }), {
		start: at(2026, 10, 28),
		end: at(2026, 11, 12, 9) + 1,
	});
	const all = rhythmWindow(periodWindow("all-time", now), now).win;
	assert.equal(beforeOf(all, { firstPlayAt: at(2020, 1, 1), lastEntryAt: now }), undefined);
});

test("a short period, measured over four weeks, has the four weeks before those", () => {
	const now = at(2026, 12, 22, 12);
	const data = { firstPlayAt: at(2023, 1, 1), lastEntryAt: now };
	const today = rhythmWindow(periodWindow("today", now), now).win;
	assert.deepEqual(beforeOf(today, data), { start: at(2026, 10, 28), end: at(2026, 11, 24, 12) + 1 });
	// 13 to 15 May 2024 is measured from 18 April on; the 28 days before are 21 March to 17 April.
	const may = periodWindow(freePeriod(at(2024, 5, 13), at(2024, 5, 15)), now);
	assert.deepEqual(beforeOf(rhythmWindow(may, now).win, data), { start: at(2024, 3, 21), end: at(2024, 4, 18) });
});

test("dots on the dial compare by share, and the marks keep the size the dots had", () => {
	const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
	// 100, 25 and 0 of 125 plays: a quarter of the plays is half the width.
	const alone = dialSizes([100, 25, 0]);
	near(alone.dots[0], 1);
	near(alone.dots[1], 0.5);
	near(alone.dots[2], 2 / DOT);
	assert.deepEqual(alone.marks, []);
	// Twice as many plays with the same shares: the same picture.
	const same = dialSizes([200, 50, 0], [100, 25, 0]);
	assert.deepEqual(same.dots, alone.dots);
	assert.deepEqual(same.marks, alone.dots);
	// A little more in one hour (50% to 60%) is a larger dot; the marks stay.
	const more = dialSizes([60, 40], [50, 50]);
	near(more.dots[0], Math.sqrt(1.2));
	near(more.marks[0], 1);
	// Everything in one hour doesn't fit: then both get smaller, by the same measure (1 to 0.5).
	const all = dialSizes([10, 0], [5, 5]);
	near(all.dots[0], 1.15);
	near(all.marks[0], 1.15 * Math.sqrt(0.5));
});

test("the averages of another time stand on the scale of the bars", () => {
	// 2 a day on Mondays, 4 on Tuesdays, over two weeks: 12 plays, twice the averages.
	const bars = perWeekday([4, 8], [2, 2]);
	const marks = onScaleOf([1, 6], bars);
	assert.ok(Math.abs(marks[0] - 2) < 1e-6 && Math.abs(marks[1] - 12) < 1e-6);
	assert.deepEqual(onScaleOf([3], { avg: [0], bars: [0] }), [0]);
});
