/** The calendar arithmetic behind "Your year", kept apart from the page so it can be tested. */
import { dateKey } from "../../shared/providers/periods";
import type { DayCount, MonthCount } from "../../shared/providers/types";

/**
 * Days from 1 January of `year` up to and including today. Counted on calendar dates, not on
 * elapsed hours: summer time makes a year an hour short, which dropped 1 January after midnight.
 */
export function daysSince(year: number, now = new Date()): number {
	return (
		Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(year, 0, 1)) / 86_400_000) + 1
	);
}

export const daysIn = (year: number): number =>
	Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000);

/** Years with at least one play, newest first. */
export function yearsWithPlays(days: DayCount[]): number[] {
	const years = new Set<number>();
	for (const d of days) if (d.count > 0) years.add(Number(d.date.slice(0, 4)));
	return [...years].sort((a, b) => b - a);
}

/**
 * The year the page opens on: this one, or in January the one just finished. When that year
 * has no plays (an older export), the newest one that has. `years` is newest first.
 */
export function openingYear(years: number[], now = new Date()): number {
	const wanted = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
	return years.find((y) => y <= wanted) ?? years[0] ?? now.getFullYear();
}

export interface YearDays {
	/** The days of the year that were loaded. */
	days: DayCount[];
	/** Plays per month; undefined where at least one day of the month couldn't be loaded. */
	months: (number | undefined)[];
	/** False when the source could only load part of the year. */
	complete: boolean;
}

/** `dataUntil` (ms): an export that ends earlier says nothing about the days after it, so they don't count. */
export function yearDays(all: DayCount[], year: number, dataUntil?: number): YearDays {
	const lastDay = dataUntil === undefined ? "9999" : dateKey(dataUntil);
	const inYear = all.filter((d) => d.date.startsWith(`${year}-`) && d.date <= lastDay);
	const months: (number | undefined)[] = Array(12).fill(0);
	const unknown = new Set<number>();
	for (const d of inYear) {
		const m = Number(d.date.slice(5, 7)) - 1;
		if (d.unknown) unknown.add(m);
		else months[m] = (months[m] ?? 0) + d.count;
	}
	for (const m of unknown) months[m] = undefined;
	return { days: inYear.filter((d) => !d.unknown), months, complete: unknown.size === 0 };
}

/** The year's twelve months from monthly totals; undefined where a month couldn't be loaded. */
export function yearMonths(all: MonthCount[], year: number): (number | undefined)[] {
	const by = new Map(all.map((m) => [m.month, m.unknown ? undefined : m.count]));
	return Array.from({ length: 12 }, (_, i) => {
		const key = `${year}-${String(i + 1).padStart(2, "0")}`;
		return by.has(key) ? by.get(key) : 0;
	});
}

/* ---------------- the trail: two rows of six months, joined by a turn on the right ---------------- */

const STEP = 64;
const TURN = 60;
const LEFT = 40;
const TOP = 60;
const RIGHT = LEFT + 5 * STEP;

export const TRAIL_PATH = `M${LEFT} ${TOP} H${RIGHT} a${TURN} ${TURN} 0 0 1 0 ${2 * TURN} H${LEFT}`;
export const TRAIL_LENGTH = 10 * STEP + Math.PI * TURN;

/** How far along the trail a month (0 to 11) lies. */
export const trailAt = (month: number): number => (month < 6 ? month * STEP : (month - 1) * STEP + Math.PI * TURN);

/** The place on the drawing after `length` along the trail. */
export function trailPoint(length: number): { x: number; y: number } {
	const s = Math.max(0, Math.min(TRAIL_LENGTH, length));
	const row = 5 * STEP;
	const arc = Math.PI * TURN;
	if (s <= row) return { x: LEFT + s, y: TOP };
	if (s >= row + arc) return { x: RIGHT - (s - row - arc), y: TOP + 2 * TURN };
	const angle = (s - row) / TURN;
	return { x: RIGHT + TURN * Math.sin(angle), y: TOP + TURN - TURN * Math.cos(angle) };
}

/** The month nearest to a place on the drawing, and how far away it is. */
export function trailMonth(x: number, y: number): { month: number; distance: number } {
	let best = { month: 0, distance: Number.POSITIVE_INFINITY };
	for (let month = 0; month < 12; month++) {
		const p = trailPoint(trailAt(month));
		const distance = Math.hypot(p.x - x, p.y - y);
		if (distance < best.distance) best = { month, distance };
	}
	return best;
}

/** The last month of `year` that has begun and that the data reaches. */
export function lastMonth(year: number, dataUntil: number | undefined, now = new Date()): number {
	const end = new Date(Math.min(dataUntil ?? now.getTime(), now.getTime()));
	return end.getFullYear() > year ? 11 : end.getFullYear() < year ? 0 : end.getMonth();
}

/** Below this many plays the first months of a year are a beginning, not a review. */
const FEW_PLAYS = 50;
export const justBegun = (year: number, plays: number, now = new Date()): boolean =>
	year === now.getFullYear() && now.getMonth() < 3 && plays > 0 && plays < FEW_PLAYS;
