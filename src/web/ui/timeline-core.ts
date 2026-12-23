/**
 * The time ruler without the page: days as whole numbers, where they lie on the line, and what a
 * drag or a key makes of the chosen days.
 *
 * On a long history a pixel is several days. A dragged edge then goes from week to week or from
 * month to month, so it lands on a day that means something; the arrow keys reach every day.
 */
import { freePeriod, type PeriodId, type PeriodWindow, type WeekStart } from "../../shared/providers/periods";

const DAY = 86_400_000;

/** A calendar day as a number: the next day is always one more, whatever the clocks do. */
export function dayNumber(ms: number): number {
	const d = new Date(ms);
	return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}
const parts = (n: number) => {
	const d = new Date(n * DAY);
	return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()] as const;
};
/** Local midnight of a day. */
export function dayTime(n: number): number {
	return new Date(...parts(n)).getTime();
}
const monthDay = (y: number, m: number, d = 1) => Date.UTC(y, m, d) / DAY;

/** First and last chosen day, both included. */
export interface Days {
	from: number;
	to: number;
}
/** What the ruler reaches over: the first day with plays, and today. */
export type Reach = Days;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const long = (d: Days) => d.to - d.from + 1;

type Span = Pick<PeriodWindow, "id" | "start" | "end">;

/** All days of a window, those before the first play too. Only everything begins with that play. */
export const allDaysOf = (w: Span, reach: Reach): Days =>
	w.id === "all-time" ? reach : { from: dayNumber(w.start), to: dayNumber(w.end - 1) };

/** The days of a window that lie on the ruler. */
export function daysOf(w: Span, reach: Reach): Days {
	const d = allDaysOf(w, reach);
	const to = clamp(d.to, reach.from, reach.to);
	return { from: clamp(d.from, reach.from, to), to };
}

/** As many days as these, from the first one on the ruler: where a period from before the plays comes in. */
export const firstOnRuler = (d: Days, reach: Reach): Days => ({
	from: reach.from,
	to: Math.min(reach.to, reach.from + long(d) - 1),
});

/** The period with these days. Everything is "all time", which also grows with tomorrow. */
export function periodOf(d: Days, reach: Reach): PeriodId {
	return d.from <= reach.from && d.to >= reach.to ? "all-time" : freePeriod(dayTime(d.from), dayTime(d.to));
}

export type Step = "day" | "week" | "month";

/** The smallest step that is still about four pixels wide. */
export const stepFor = (pxPerDay: number): Step => (pxPerDay >= 4 ? "day" : pxPerDay >= 0.6 ? "week" : "month");

/** The start of a step nearest to a place between two days (12.4: early on day 12). */
function nearestStart(at: number, step: Step, weekStart: WeekStart): number {
	if (step === "day") return Math.round(at);
	const day = Math.floor(at);
	let start: number;
	let next: number;
	if (step === "week") {
		// Day 0 (1 January 1970) was a Thursday.
		const into = (((day + (weekStart === "monday" ? 3 : 4)) % 7) + 7) % 7;
		start = day - into;
		next = start + 7;
	} else {
		const [y, m] = parts(day);
		start = monthDay(y, m);
		next = monthDay(y, m + 1);
	}
	return at - start < next - at ? start : next;
}

/** Drags one edge to a place on the line. The other edge stays, and at least one day is left. */
export function moveEdge(
	d: Days,
	edge: "from" | "to",
	at: number,
	reach: Reach,
	step: Step,
	weekStart: WeekStart,
): Days {
	// Past the half of the last step the edge goes to the end of the ruler, not back.
	const start = clamp(nearestStart(at, step, weekStart), reach.from, reach.to + 1);
	const end = reach.to + 1 - at < Math.abs(at - start) ? reach.to + 1 : start;
	return edge === "from" ? { ...d, from: Math.min(end, d.to) } : { ...d, to: Math.max(end - 1, d.from) };
}

/** The days between two places on the line, in whole steps. */
export function spanBetween(a: number, b: number, reach: Reach, step: Step, weekStart: WeekStart): Days {
	const from = clamp(nearestStart(Math.min(a, b), step, weekStart), reach.from, reach.to);
	const all = { from, to: reach.to };
	return moveEdge(all, "to", Math.max(a, b), reach, step, weekStart);
}

/** How many whole months these days are; 0 when they begin or end inside one. */
export function wholeMonths(d: Days): number {
	const [y, m, first] = parts(d.from);
	const [y2, m2, next] = parts(d.to + 1);
	return first === 1 && next === 1 ? (y2 - y) * 12 + m2 - m : 0;
}

/**
 * Where so many whole months can stand. The month that still runs, and the one the plays begin in,
 * aren't whole: there the nearest months move on to the end of the ruler and keep their days.
 */
function monthStops(months: number, reach: Reach): Days[] {
	const [y, m] = parts(reach.from);
	const stops: Days[] = [];
	for (let i = 0; ; i++) {
		const stop = { from: monthDay(y, m + i), to: monthDay(y, m + i + months) - 1 };
		if (stop.to > reach.to) break;
		if (stop.from >= reach.from) stops.push(stop);
	}
	if (!stops.length) return stops;
	const first = stops[0];
	const last = stops[stops.length - 1];
	if (first.from > reach.from) stops.unshift({ from: reach.from, to: reach.from + long(first) - 1 });
	if (last.to < reach.to) stops.push({ from: reach.to - long(last) + 1, to: reach.to });
	return stops;
}

/**
 * Moves the chosen days along and keeps how many they are; whole months stay whole months.
 * `months`: how many they were before they were moved to the end of the ruler, so they become whole again.
 */
export function moveBy(d: Days, by: number, reach: Reach, months = wholeMonths(d)): Days {
	const at = d.from + by;
	const stops = months ? monthStops(months, reach) : [];
	if (stops.length) return stops.reduce((a, b) => (Math.abs(b.from - at) < Math.abs(a.from - at) ? b : a));
	return moveDays(d, by, reach);
}

export type Part = "from" | "to" | "all";

/** What a key does to an edge or to the whole; null for keys that aren't ours. `months` as in `moveBy`. */
export function keyMove(d: Days, part: Part, key: string, reach: Reach, months = wholeMonths(d)): Days | null {
	const sign = { ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 }[key];
	const page = key.startsWith("Page");
	if (part === "all") {
		if (key === "Home") return moveBy(d, -long(reach), reach, months);
		if (key === "End") return moveBy(d, long(reach), reach, months);
		if (!sign) return null;
		if (!page) return moveDays(d, sign, reach);
		// By its own length: from November to October, from these 28 days to the 28 before.
		if (!months) return moveBy(d, sign * long(d), reach);
		const [y, m] = parts(d.from);
		if (wholeMonths(d)) return moveBy(d, monthDay(y, m + sign * months) - d.from, reach, months);
		// From the end of the ruler, where they aren't whole, to the first ones that are. Not to the nearest
		// ones: on 29 March that is the end itself, a day away from 1 March.
		const ahead = monthStops(months, reach).filter((stop) => sign * (stop.from - d.from) > 0);
		return ahead[sign < 0 ? ahead.length - 1 : 0] ?? d;
	}
	let to: number;
	if (key === "Home") to = reach.from;
	else if (key === "End") to = reach.to;
	else if (!sign) return null;
	else if (page) {
		const [y, m, day] = parts(d[part]);
		const last = parts(monthDay(y, m + sign + 1) - 1)[2];
		to = monthDay(y, m + sign, Math.min(day, last));
	} else to = d[part] + sign;
	return part === "from" ? { ...d, from: clamp(to, reach.from, d.to) } : { ...d, to: clamp(to, d.from, reach.to) };
}

/** Some days on, also for whole months. */
function moveDays(d: Days, by: number, reach: Reach): Days {
	const shift = clamp(by, reach.from - d.from, reach.to - d.to);
	return { from: d.from + shift, to: d.to + shift };
}

export interface Tick {
	/** 0..1 along the line. */
	at: number;
	/** The first day of that month or year. */
	day: number;
	year: boolean;
}

/** Years, or months on a short history, as many as fit with `room` pixels each. */
export function ticksFor(reach: Reach, width: number, room: number): Tick[] {
	const days = long(reach);
	const perDay = width / days;
	const months = [1, 2, 3, 6].find((n) => n * 30.44 * perDay >= room);
	const years = [1, 2, 5, 10, 20].find((n) => n * 365.25 * perDay >= room) ?? 50;
	const [y0, m0] = parts(reach.from);
	const out: Tick[] = [];
	for (let i = 0; ; i++) {
		const [y, m] = months
			? [y0, Math.floor(m0 / months) * months + i * months]
			: [Math.floor(y0 / years) * years + i * years, 0];
		const day = monthDay(y, m);
		if (day > reach.to) return out;
		// A label needs its room before the end of the line too.
		if (day >= reach.from && (reach.to + 1 - day) * perDay >= room * 0.75)
			out.push({ at: (day - reach.from) / days, day, year: !months || parts(day)[1] === 0 });
	}
}

/** Plays per dot: `n` stretches of the line, each as long as the others. */
export function dotCounts(days: readonly { date: string; count: number }[], reach: Reach, n: number): number[] {
	const out: number[] = Array(n).fill(0);
	for (const d of days) {
		const [y, m, day] = d.date.split("-").map(Number);
		// Multiplied first: 29 / 45 * 45 is a little less than 29, and that day would slip into the dot before.
		const at = Math.floor(((monthDay(y, m - 1, day) - reach.from) * n) / long(reach));
		if (at >= 0 && at < n) out[at] += d.count;
	}
	return out;
}

/** How many dots the line has: about one every 8 pixels, never more than days. */
export const dotsFor = (reach: Reach, width: number): number => clamp(Math.floor(width / 8), 1, long(reach));
