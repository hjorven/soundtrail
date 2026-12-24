/**
 * Time windows, computed in local time. Every window is [start, end) in Unix
 * ms; "previous" is what it is compared with ("12% more than ..."): for a
 * running week, month or year the same stretch of the one before, up to the
 * same date and time; for the rolling periods the days right before. Data that
 * ends inside a period cuts both at the same point (`windowUpTo`).
 */
import { dateRange, monthYear, solid } from "../i18n/dates";
import { t } from "../i18n/i18n";

export const PERIOD_IDS = [
	"today",
	"this-week",
	"this-month",
	"last-month",
	"last-4-weeks",
	"last-6-months",
	"this-year",
	"all-time",
] as const;
export type FixedPeriod = (typeof PERIOD_IDS)[number];
/** Any days, first and last one included: "2024-03-01..2024-05-31". Picked on the time ruler. */
export type FreePeriod = `${string}..${string}`;
export type PeriodId = FixedPeriod | FreePeriod;

export const PERIOD_LABELS: Record<FixedPeriod, string> = {
	today: t("Today"),
	"this-week": t("This week"),
	"this-month": t("This month"),
	"last-month": t("Last month"),
	"last-4-weeks": t("Last 4 weeks"),
	"last-6-months": t("Last 6 months"),
	"this-year": t("This year"),
	"all-time": t("All time"),
};

export interface PeriodWindow {
	id: PeriodId;
	start: number;
	end: number;
	previous?: TimeSpan;
	/**
	 * Set when this window is asked for only as the "previous" of another one: that
	 * other window. A source that knows where its data begins and ends then answers
	 * with the span the two have in common, or with nothing when they can't be compared.
	 */
	comparedWith?: TimeSpan;
}

export interface TimeSpan {
	start: number;
	end: number;
}

export type WeekStart = "monday" | "sunday";

const DAY = 86_400_000;

function startOfDay(d: Date): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);

/** The first and the last day (at midnight) of a free period; null for anything else, "2026-02-31" included. */
export function freeDays(id: string): { first: Date; last: Date } | null {
	const m = /^(\d{4})-(\d\d)-(\d\d)\.\.(\d{4})-(\d\d)-(\d\d)$/.exec(id);
	if (!m) return null;
	const [first, last] = [day(+m[1], +m[2], +m[3]), day(+m[4], +m[5], +m[6])];
	return freePeriod(first.getTime(), last.getTime()) === id && first <= last ? { first, last } : null;
}

/** The free period from the day of one time to the day of another. */
export const freePeriod = (first: number, last: number): FreePeriod => `${dateKey(first)}..${dateKey(last)}`;

/** Whether an address or a saved choice names a period this source can show. */
export function canShow(source: { id: string; periods: readonly string[] }, id: string, now = Date.now()): boolean {
	if (source.periods.includes(id)) return true;
	const days = ANY_WINDOW_SOURCES.includes(source.id) ? freeDays(id) : null;
	return !!days && days.first.getTime() <= now;
}

/** Same day n months back, clamped to that month's length (31 Aug -> 28 Feb, not 3 Mar). */
function monthsBack(d: Date, n: number): Date {
	const last = new Date(d.getFullYear(), d.getMonth() - n + 1, 0).getDate();
	return new Date(d.getFullYear(), d.getMonth() - n, Math.min(d.getDate(), last));
}

function addDays(d: Date, n: number): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Midnight after the day of a time, or 1 am where a clock change skips midnight. */
const endOfDay = (ms: number): number => addDays(new Date(ms), 1).getTime();

/** The same time of day on another date; a day the month doesn't have becomes its last one. */
function sameTime(ms: number, move: (d: Date) => Date): number {
	const d = new Date(ms);
	const to = move(d);
	return new Date(
		to.getFullYear(),
		to.getMonth(),
		to.getDate(),
		d.getHours(),
		d.getMinutes(),
		d.getSeconds(),
		d.getMilliseconds(),
	).getTime();
}

/**
 * What [start, end) of a period is compared with. By calendar, not by length: leap days and clock changes shift
 * nothing. `cut`: the data ends there, so the last day is only a part of one and is compared with the same part.
 */
function previousOf(id: PeriodId, start: number, end: number, cut = false): TimeSpan | undefined {
	const back: Partial<Record<string, (d: Date) => Date>> = {
		today: (d) => addDays(d, -1),
		"this-week": (d) => addDays(d, -7),
		"this-month": (d) => monthsBack(d, 1),
		"last-month": (d) => monthsBack(d, 1),
		"last-4-weeks": (d) => addDays(d, -28),
		"this-year": (d) => monthsBack(d, 12),
	};
	// Months differ in length, so the same dates half a year earlier would leave days out
	// in between: as many days as the period has, ending where it starts.
	const half = id === "last-6-months";
	// The same number of days, right before.
	const days = half || freeDays(id) ? windowDays({ id, start, end }) : 0;
	if (half && !cut) return { start: addDays(new Date(start), -days).getTime(), end: start };
	const move = days ? (d: Date) => addDays(d, -days) : back[id];
	if (!move) return undefined;
	// A period begins where its day does. Where a clock change skips midnight that is 1 am,
	// and the day it is compared with still begins at midnight.
	const from = startOfDay(move(new Date(start))).getTime();
	return { start: from, end: Math.max(from + 1, Math.min(sameTime(end, move), start)) };
}

/** Whether a span stops in the middle of a day: what a running period is compared with ends at this time of day. */
export const endsMidDay = (s: TimeSpan): boolean => endOfDay(s.end - 1) !== s.end;

/** The same span with the whole of its last day. */
export const wholeDays = (s: TimeSpan): TimeSpan => ({ start: s.start, end: endOfDay(s.end - 1) });

/** The window up to where the data ends, compared with the same stretch of the period before. */
export function windowUpTo(w: PeriodWindow, end: number): PeriodWindow {
	if (end >= w.end || end <= w.start) return w;
	return { ...w, end, previous: w.previous && previousOf(w.id, w.start, end, true) };
}

export function periodWindow(id: PeriodId, now: number = Date.now(), weekStart: WeekStart = "monday"): PeriodWindow {
	const today = startOfDay(new Date(now));
	let end = now + 1; // include "now"
	let start: Date;
	switch (id) {
		case "today":
			start = today;
			break;
		case "this-week": {
			const dow = today.getDay(); // 0 = Sunday
			start = addDays(today, -(weekStart === "monday" ? (dow + 6) % 7 : dow));
			break;
		}
		case "this-month":
			start = new Date(today.getFullYear(), today.getMonth(), 1);
			break;
		case "last-month":
			// A finished month: fixed window, compared with the month before it.
			start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
			end = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
			break;
		case "last-4-weeks":
			start = addDays(today, -27);
			break;
		case "last-6-months":
			start = addDays(monthsBack(today, 6), 1);
			break;
		case "this-year":
			start = new Date(today.getFullYear(), 0, 1);
			break;
		case "all-time":
			return { id, start: 0, end };
		default: {
			const days = freeDays(id);
			start = days?.first ?? today;
			if (days) end = Math.max(start.getTime() + 1, Math.min(addDays(days.last, 1).getTime(), end));
		}
	}
	return { id, start: start.getTime(), end, previous: previousOf(id, start.getTime(), end) };
}

/**
 * A whole calendar year. The current year is "this year" (up to now); an
 * earlier one is the finished year, compared with the year before it.
 */
export function yearWindow(year: number, now: number = Date.now()): PeriodWindow {
	if (year >= new Date(now).getFullYear()) return periodWindow("this-year", now);
	const start = new Date(year, 0, 1).getTime();
	return {
		id: "this-year",
		start,
		end: new Date(year + 1, 0, 1).getTime(),
		previous: { start: new Date(year - 1, 0, 1).getTime(), end: start },
	};
}

/** One calendar month (0 = January), up to now while it still runs. */
export function monthWindow(year: number, month: number, now: number = Date.now()): PeriodWindow {
	return {
		id: "last-month",
		start: new Date(year, month, 1).getTime(),
		end: Math.min(new Date(year, month + 1, 1).getTime(), now + 1),
	};
}

/** Sources that can answer for any time span, not only their fixed periods: these can show a past year. */
export const ANY_WINDOW_SOURCES: readonly string[] = ["local", "demo", "lastfm"];

/** Local calendar days the window spans so far (at least 1). */
export function windowDays(w: PeriodWindow, firstDataAt?: number): number {
	const start = w.id === "all-time" ? (firstDataAt ?? w.end) : w.start;
	return Math.max(
		1,
		Math.round((startOfDay(new Date(w.end - 1)).getTime() - startOfDay(new Date(start)).getTime()) / DAY) + 1,
	);
}

/** From this many calendar days on, a period shows a pattern of its own. */
const PATTERN_DAYS = 14;

/** Whether weekdays, hours, repeats or new artists can't be told from this period alone. */
export const isShort = (w: PeriodWindow): boolean => w.id !== "all-time" && windowDays(w) < PATTERN_DAYS;

/** The 28 calendar days that end with this span, never with today unless it does. */
export const fourWeeksTo = (w: TimeSpan): TimeSpan => ({
	start: addDays(new Date(w.end - 1), -27).getTime(),
	end: w.end,
});

/**
 * Hour and weekday charts over "today" or a single Monday show one bar, which reads as broken.
 * A short period is widened to the four weeks that end with it, and the page names those days.
 */
export function rhythmWindow(w: PeriodWindow, now = Date.now()): { win: PeriodWindow; widened: boolean } {
	if (!isShort(w)) return { win: w, widened: false };
	const span = fourWeeksTo(w);
	// Sources without free periods only know the four weeks up to now, which is where their short periods end.
	const past = freeDays(w.id) && isOver(w.id, now);
	return { win: { id: past ? freePeriod(span.start, span.end - 1) : "last-4-weeks", ...span }, widened: true };
}

/** The days from one time to another: "Jan 1 to Dec 22, 2026", "November 2026", "2025". */
export function spanText(first: number, last: number): string {
	const a = new Date(first);
	const b = new Date(last);
	if (a.getDate() === 1 && addDays(b, 1).getDate() === 1 && a.getFullYear() === b.getFullYear()) {
		if (a.getMonth() === b.getMonth()) return solid(monthYear(a, "long"));
		if (a.getMonth() === 0 && b.getMonth() === 11) return String(a.getFullYear());
	}
	return dateRange(a, b);
}

/** What a period is called: "Last 4 weeks", or the days of a free one. */
export function periodLabel(id: PeriodId): string {
	const days = freeDays(id);
	return days ? spanText(days.first.getTime(), days.last.getTime()) : PERIOD_LABELS[id as FixedPeriod];
}

/** Whether the period ended before today, so nothing about "now" belongs to it. */
export function isOver(id: string, now = Date.now()): boolean {
	const days = freeDays(id);
	return id === "last-month" || (!!days && addDays(days.last, 1).getTime() <= now);
}

/** YYYY-MM-DD in local time. */
export function dateKey(ms: number): string {
	const d = new Date(ms);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Monday = 0 ... Sunday = 6 */
export function weekdayIndex(ms: number): number {
	return (new Date(ms).getDay() + 6) % 7;
}

/** Maps v2's saved period ids onto v3's. */
export function fromV2PeriodId(id: string): PeriodId | undefined {
	const map: Record<string, PeriodId> = {
		today: "today",
		"this-week": "this-week",
		"this-month": "this-month",
		"all-time": "all-time",
		"last-6-months": "last-6-months",
		"sfm-today": "today",
		"sfm-weeks": "last-4-weeks",
		"sfm-months": "last-6-months",
		"sfm-all-time": "all-time",
		"7day": "this-week",
		"1month": "last-4-weeks",
		"3month": "last-6-months",
		"6month": "last-6-months",
		"12month": "this-year",
		overall: "all-time",
	};
	return map[id];
}
