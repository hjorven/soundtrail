/**
 * Time windows, computed in local time. Every window is [start, end) in Unix
 * ms; "previous" is what it is compared with ("12% more than ..."): for a
 * running week, month or year the same stretch of the one before, up to the
 * same date and time; for the rolling periods the days right before.
 */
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
export type PeriodId = (typeof PERIOD_IDS)[number];

export const PERIOD_LABELS: Record<PeriodId, string> = {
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

/** Same day n months back, clamped to that month's length (31 Aug -> 28 Feb, not 3 Mar). */
function monthsBack(d: Date, n: number): Date {
	const last = new Date(d.getFullYear(), d.getMonth() - n + 1, 0).getDate();
	return new Date(d.getFullYear(), d.getMonth() - n, Math.min(d.getDate(), last));
}

function addDays(d: Date, n: number): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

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

/** What [start, end) of a period is compared with. By calendar, not by length: leap days and clock changes shift nothing. */
function previousOf(id: PeriodId, start: number, end: number): TimeSpan | undefined {
	const back: Partial<Record<PeriodId, (d: Date) => Date>> = {
		today: (d) => addDays(d, -1),
		"this-week": (d) => addDays(d, -7),
		"this-month": (d) => monthsBack(d, 1),
		"last-month": (d) => monthsBack(d, 1),
		"last-4-weeks": (d) => addDays(d, -28),
		"this-year": (d) => monthsBack(d, 12),
	};
	// Months differ in length, so the same dates half a year earlier would leave days out
	// in between: as many days as the period has, ending where it starts.
	if (id === "last-6-months")
		return { start: addDays(new Date(start), -windowDays({ id, start, end })).getTime(), end: start };
	const move = back[id];
	if (!move) return undefined;
	const from = sameTime(start, move);
	return { start: from, end: Math.max(from + 1, Math.min(sameTime(end, move), start)) };
}

/** The window up to where the data ends, compared with the same stretch of the period before. */
export function windowUpTo(w: PeriodWindow, end: number): PeriodWindow {
	if (end >= w.end || end <= w.start) return w;
	return { ...w, end, previous: w.previous && previousOf(w.id, w.start, end) };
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
