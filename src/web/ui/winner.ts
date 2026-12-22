import type { Buckets } from "../../shared/providers/types";

/** Fewer plays than this say nothing about a habit, so no chart names a winner. */
export const MIN_FOR_WINNER = 5;

/**
 * Index of the one highest value, or -1 where naming one would claim too much:
 * two share the top, or there are too few plays for a pattern.
 */
export function soleWinner(values: readonly number[]): number {
	if (values.reduce((a, v) => a + v, 0) < MIN_FOR_WINNER) return -1;
	const max = Math.max(...values);
	const at = values.indexOf(max);
	return values.lastIndexOf(max) === at ? at : -1;
}

/**
 * The busiest hour of a period, or -1. Hours that cover only a part of the period, or are
 * only roughly known, don't name one: on a picture there is no room to say so.
 */
export function busiestHour(hourly: Buckets | undefined): number {
	return hourly && !hourly.partial && !hourly.approx ? soleWinner(hourly.counts) : -1;
}

/** Skipped, in whole percent. Never 100 next to a play that counted. */
export function skipPercent(skipRate: number, plays: number): number {
	const p = Math.round(skipRate * 100);
	return plays > 0 ? Math.min(99, p) : p;
}
