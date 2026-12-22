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
