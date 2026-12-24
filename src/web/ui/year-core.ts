/** The calendar arithmetic behind "Your year", kept apart from the page so it can be tested. */
import { dateKey } from "../../shared/providers/periods";
import type { Buckets, DayCount, MonthCount, Summary } from "../../shared/providers/types";
import { soleWinner } from "./winner";

/**
 * Days from 1 January of `year` up to and including today. Counted on calendar dates, not on
 * elapsed hours: summer time makes a year an hour short, which dropped 1 January after midnight.
 */
export function daysSince(year: number, now = new Date()): number {
	return (
		Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(year, 0, 1)) / 86_400_000) + 1
	);
}

/** The start of the day that many days before today. */
export const daysAgo = (days: number, now = new Date()): number =>
	new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();

/**
 * When the plays of all time begin (ms). Without the first play a service may still have named its year, and
 * the days then count from 1 January: enough for the years after it, but in that very year nobody knows.
 */
export function beganAt(
	{ plays, windowDays, firstPlayAt }: Pick<Summary, "plays" | "windowDays" | "firstPlayAt">,
	now = new Date(),
): number | undefined {
	if (!plays) return undefined;
	// West of UTC the service's 1 January is still 31 December.
	const thisYear = new Date(daysAgo(windowDays - 2, now)).getFullYear() >= now.getFullYear();
	return firstPlayAt === undefined && thisYear ? undefined : daysAgo(windowDays - 1, now);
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
	/** The day ("2025-10-15") the data begins on, when that is after 1 January of this year. */
	from?: string;
}

/**
 * The data says nothing about the days before its first play and after its last entry, so those
 * don't count as days without music. `firstPlayAt` can be the day an account was made; plays that
 * are older than that (scrobbled later) win. Where days before those couldn't be loaded, nobody
 * knows on which day the data begins.
 */
export function yearDays(all: DayCount[], year: number, dataUntil?: number, firstPlayAt?: number): YearDays {
	const lastDay = dataUntil === undefined ? "9999" : dateKey(dataUntil);
	const ofYear = all.filter((d) => d.date.startsWith(`${year}-`) && d.date <= lastDay);
	const said = firstPlayAt === undefined ? "" : dateKey(firstPlayAt);
	const earliest = ofYear.reduce((first, d) => (d.count > 0 && d.date < first ? d.date : first), said);
	const firstDay = earliest < said && ofYear.some((d) => d.unknown && d.date < earliest) ? "" : earliest;
	// A day that couldn't be loaded stays: whether it had plays is not known.
	const inYear = ofYear.filter((d) => d.unknown || d.date >= firstDay);
	const months: (number | undefined)[] = Array(12).fill(0);
	const unknown = new Set<number>();
	for (const d of inYear) {
		const m = Number(d.date.slice(5, 7)) - 1;
		if (d.unknown) unknown.add(m);
		else months[m] = (months[m] ?? 0) + d.count;
	}
	for (const m of unknown) months[m] = undefined;
	return {
		days: inYear.filter((d) => !d.unknown),
		months,
		complete: unknown.size === 0,
		from: firstDay > `${year}-01-01` && firstDay <= `${year}-12-31` ? firstDay : undefined,
	};
}

/**
 * The first month (0 to 11) the data has something to say about; `from` as in YearDays. Without
 * `known` nobody could say when the data begins, so the months before the first play stay open.
 */
export function firstMonth(months: (number | undefined)[], from: string | undefined, known = true): number {
	if (!known)
		return Math.max(
			0,
			months.findIndex((m) => m !== 0),
		);
	if (!from) return 0;
	const month = Number(from.slice(5, 7)) - 1;
	const played = months.findIndex((m) => m !== undefined && m > 0);
	return played >= 0 ? Math.min(month, played) : month;
}

/** `from`, unless the months have plays from before it: then the days that were loaded only begin there. */
export function countedFrom(months: (number | undefined)[], from: string | undefined): string | undefined {
	return from && firstMonth(months, from) === Number(from.slice(5, 7)) - 1 ? from : undefined;
}

/**
 * The hour that stands out (-1: none) and its share in whole percent. Hours that are only roughly
 * known have no share: it is wrong even when the hour is right.
 */
export function yearHour(hourly: Buckets): { peak: number; percent?: number } {
	const { counts, approx } = hourly;
	const peak = soleWinner(counts);
	if (peak < 0 || approx) return { peak };
	return { peak, percent: Math.round((counts[peak] / counts.reduce((a, b) => a + b, 0)) * 100) };
}

/** Whether the first of a ranked list stands alone, and not level with the second. */
export const leadsAlone = (amounts: (number | undefined)[]): boolean =>
	amounts[0] === undefined || amounts[0] !== amounts[1];

/** The days with the most plays, all of them where several share the top. */
export function biggestDays(days: DayCount[]): DayCount[] {
	const most = Math.max(0, ...days.map((d) => d.count));
	return most > 0 ? days.filter((d) => d.count === most) : [];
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
