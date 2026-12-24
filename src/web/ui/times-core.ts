/** Listening times, the part without a page: weeks, averages per weekday, calendar steps, the hour dial. */
import { comparable } from "../../shared/providers/local/coverage";
import {
	dateKey,
	type PeriodWindow,
	periodWindow,
	type TimeSpan,
	type WeekStart,
	wholeDays,
} from "../../shared/providers/periods";
import type { DayCount } from "../../shared/providers/types";

/** From the first to the last entry of an imported history (ms). */
export interface Span {
	first: number;
	last: number;
	/** The first entry that counts, when private sessions are left out; null when none does. */
	counts?: number | null;
}

/** A day of the calendar; `outside`: before the data begins or after it ends, so nobody knows. */
export interface CalendarDay extends DayCount {
	outside?: boolean;
}

const DAY = 86_400_000;
export const WEEKS = 26;

const midnight = (date: string) => new Date(`${date}T00:00`);
/** Counts calendar days, so a clock change is no shorter or longer day. */
const dayNumber = (ms: number) => {
	const d = new Date(ms);
	return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
};
/** Days since the week began: 0 on its first day. */
const intoWeek = (day: number, start: WeekStart) => (day - (start === "sunday" ? 0 : 1) + 7) % 7;

/** Monday = 0 ... Sunday = 6, in the order the week is read. */
export const weekdayOrder = (start: WeekStart): number[] =>
	start === "sunday" ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];

/** How often each weekday (Monday first) comes up from the day of `start` to the day of `last`. */
export function weekdayDays(start: number, last: number): number[] {
	const from = dayNumber(start);
	const days = Math.max(0, dayNumber(last) - from + 1);
	// Day 0, 1 January 1970, was a Thursday.
	const first = (((from + 3) % 7) + 7) % 7;
	return Array.from({ length: 7 }, (_, i) => Math.floor((days + 6 - ((i - first + 7) % 7)) / 7));
}

/**
 * Plays per weekday as an average per day, so five Tuesdays don't beat four Sundays by being five.
 * `bars` are the same values on the scale of the total, which is what decides whether there are
 * enough plays to name a winner.
 */
export function perWeekday(counts: readonly number[], days: readonly number[]): { avg: number[]; bars: number[] } {
	// A source that counts in another time zone can have plays on a weekday the period only touches.
	const avg = counts.map((c, i) => c / Math.max(1, days[i]));
	const sum = avg.reduce((a, v) => a + v, 0);
	const total = counts.reduce((a, v) => a + v, 0);
	// A hair above, so rounding never turns five plays into 4.999.
	const scale = sum > 0 ? (total / sum) * (1 + 1e-9) : 0;
	return { avg, bars: avg.map((v) => v * scale) };
}

/** Another average on the scale `to` was brought to, so both can stand on one bar. */
export function onScaleOf(avg: readonly number[], to: { avg: number[]; bars: number[] }): number[] {
	const sum = (values: readonly number[]) => values.reduce((a, v) => a + v, 0);
	const scale = sum(to.avg) > 0 ? sum(to.bars) / sum(to.avg) : 0;
	return avg.map((v) => v * scale);
}

/**
 * The time before a measured window, when the data reaches back over all of it: up to where the data
 * ends, like everywhere else (coverage.ts). The four weeks a short period is widened to have four before them.
 * "12% more" stops at this time of day on the last day before; here that day is named and counts as one
 * in the averages, so it is there from midnight to midnight.
 */
export function beforeOf(
	win: PeriodWindow,
	data: { firstPlayAt: number | undefined; lastEntryAt: number | undefined },
): TimeSpan | undefined {
	const previous = win.previous ?? periodWindow(win.id, win.end - 1).previous;
	const { window, previous: covered } = comparable({ ...win, previous }, data);
	return covered && window.previous && wholeDays(window.previous);
}

/**
 * The days of a window there is data for: from the first play, up to the last entry when the data ends
 * more than a day before the window does. The window itself when it lies outside the data.
 */
export function measuredDays(win: TimeSpan, data: { first?: number; last?: number }): TimeSpan {
	const start = Math.max(win.start, data.first ?? 0);
	const end = data.last !== undefined && win.end - data.last > DAY ? data.last + 1 : win.end;
	return start < end ? { start, end } : win;
}

/** The week the calendar ends with, while it is still running; -1 when it is over (an older copy, or an export that ended). */
export function runningWeek(weeks: readonly Week[], now = Date.now()): number {
	const last = weeks.length - 1;
	return last >= 0 && now < weeks[last].end ? last : -1;
}

/** Whole weeks ending today: the calendar's last column is the current week. */
export function calendarDays(start: WeekStart, now = Date.now(), weeks = WEEKS): number {
	return (weeks - 1) * 7 + intoWeek(new Date(now).getDay(), start) + 1;
}

/**
 * How many days up to today to ask for, and whether that is an older half-year: a history that ended
 * before the last 26 weeks shows the 26 weeks up to its end instead of an empty calendar.
 */
export function calendarAsk(start: WeekStart, span: Span | null, now = Date.now()): { days: number; old: boolean } {
	const days = calendarDays(start, now);
	const since = span ? dayNumber(now) - dayNumber(span.last) : 0;
	if (!span || since < days) return { days, old: false };
	return { days: since + calendarDays(start, span.last), old: true };
}

/**
 * The days on show: whole weeks from the first day of a week, 26 at most, with everything outside the
 * data marked. The end only counts as one when it is more than a day old (as in coverage.ts).
 */
export function calendarOf(
	days: readonly DayCount[],
	start: WeekStart,
	span: Span | null,
	now = Date.now(),
): CalendarDay[] {
	const from = days.findIndex((d) => intoWeek(midnight(d.date).getDay(), start) === 0);
	const shown = days.slice(Math.max(0, from), Math.max(0, from) + WEEKS * 7);
	if (!span) return shown;
	const first = dateKey(span.first);
	const last = now - span.last > DAY ? dateKey(span.last) : "9999";
	return shown.map((d) =>
		d.count === 0 && (d.date < first || d.date > last) ? { ...d, unknown: true, outside: true } : d,
	);
}

/**
 * Four fixed steps instead of opacity, so every cell is one of five solid colours. The steps divide
 * the range up to the 95th percentile: one day with 400 plays is the darkest like the other big days,
 * and doesn't push all the rest to the lightest.
 */
export function dayLevels(counts: readonly number[]): (count: number) => number {
	const active = counts.filter((c) => c > 0).sort((a, b) => a - b);
	// In less than a week of days one of them is no exception yet.
	const top = active[active.length < 7 ? active.length - 1 : Math.floor((active.length - 1) * 0.95)] ?? 1;
	return (count) => (count <= 0 ? 0 : Math.min(4, Math.ceil((count / top) * 4)));
}

export interface Week {
	/** Its first day in the list. */
	date: string;
	start: number;
	end: number;
	/** undefined when none of its days is known. */
	count: number | undefined;
}

/** Each day joins the week it belongs to by date, so a short or shifted list can't move every week. */
export function weeksOf(days: readonly DayCount[], start: WeekStart): Week[] {
	const weeks: Week[] = [];
	for (const day of days) {
		const d = midnight(day.date);
		const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - intoWeek(d.getDay(), start));
		let week = weeks[weeks.length - 1];
		if (week?.start !== at.getTime()) {
			// Calendar arithmetic, so a week with a clock change still ends at midnight.
			const end = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 7).getTime();
			week = { date: day.date, start: at.getTime(), end, count: undefined };
			weeks.push(week);
		}
		if (!day.unknown) week.count = (week.count ?? 0) + day.count;
	}
	return weeks;
}

/**
 * What the weeks on show have to do with the chosen period: `from` and `to` are the first and last week
 * it touches (-1 for none), `says` is what is true of the picture. Weeks without data have no point, so
 * they are neither in Mint nor part of "all".
 */
export function mintWeeks(
	weeks: readonly Week[],
	win: { start: number; end: number },
): { from: number; to: number; says: "all" | "one" | "some" | "before" | "none" } {
	const inside = weeks.map((w) => w.start < win.end && w.end > win.start);
	const from = inside.indexOf(true);
	const to = inside.lastIndexOf(true);
	const mint = weeks.filter((w, i) => inside[i] && w.count !== undefined).length;
	const says = () => {
		if (weeks.length > 0 && win.end <= weeks[0].start) return "before";
		if (mint === 0) return "none";
		if (mint === 1) return "one";
		return mint === weeks.length && win.start < weeks[0].start ? "all" : "some";
	};
	return { from, to, says: says() };
}

/** Degrees from one hour to the next on the dial. */
export const HOUR_DEG = 15;
/** Radius of the largest dot, in the dial's own units. */
export const DOT = 13;
/** Next to marks a dot may grow past them by this much, before all of them have to shrink. */
const ROOM = 1.15;

/**
 * How large the dots on the dial are, 1 = DOT. By area, as the eye compares dots, and an hour with
 * plays is always larger than one without. `marks` is a second time drawn around them: then both go
 * by their share of all plays, on one scale, and the marks have the size they have as dots.
 */
export function dialSizes(counts: readonly number[], marks?: readonly number[]): { dots: number[]; marks: number[] } {
	const shares = (values: readonly number[]) => {
		const total = values.reduce((a, v) => a + v, 0) || 1;
		return values.map((v) => v / total);
	};
	const dots = shares(counts);
	const around = shares(marks ?? []);
	const top = marks ? Math.max(...around, Math.max(...dots) / ROOM ** 2) : Math.max(...dots);
	const size = (v: number) => (v > 0 ? Math.max(4 / DOT, Math.sqrt(v / top)) : 2 / DOT);
	return { dots: dots.map(size), marks: around.map(size) };
}

/** How far past the border the finger has to go before the next hour counts. */
const HOLD_DEG = 1.5;

/** The short way round from one angle to another, -180..180. */
export const shortTurn = (from: number, to: number) => ((((to - from + 180) % 360) + 360) % 360) - 180;

/** The hour at an angle, midnight on top and clockwise. The one being read keeps its hold a little past its border. */
export function hourAt(deg: number, now: number | null = null): number {
	if (now !== null && Math.abs(shortTurn(now * HOUR_DEG, deg)) < HOUR_DEG / 2 + HOLD_DEG) return now;
	return ((Math.round(deg / HOUR_DEG) % 24) + 24) % 24;
}

/** Where a key leads on the dial; past 11 pm comes midnight. */
export function turnTo(key: string, hour: number): number | null {
	if (key === "Home") return 0;
	if (key === "End") return 23;
	if (key === "ArrowRight" || key === "ArrowDown") return (hour + 1) % 24;
	if (key === "ArrowLeft" || key === "ArrowUp") return (hour + 23) % 24;
	return null;
}
