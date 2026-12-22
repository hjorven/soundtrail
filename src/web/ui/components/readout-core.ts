/** Reading a value off a chart, the part without a page: which mark is meant, and where a key leads. */

/** How far past the border between two marks the pointer has to go before the other one counts, in pixels. */
const HOLD = 3;

/**
 * The mark at `pos`, with `cuts` as the borders between neighbours. The mark being read keeps its hold
 * a little past its border, so a hand that trembles right there doesn't flip between two.
 */
export function slotAt(pos: number, cuts: readonly number[], now: number | null): number {
	let i = 0;
	while (i < cuts.length && pos >= cuts[i]) i++;
	if (now !== null && Math.abs(i - now) === 1 && Math.abs(pos - cuts[Math.min(i, now)]) < HOLD) return now;
	return i;
}

/** The borders between marks that lie at [start, end], in the middle of each gap. */
export function cutsBetween(spans: readonly (readonly [number, number])[]): number[] {
	return spans.slice(1).map(([start], i) => (spans[i][1] + start) / 2);
}

/**
 * Where a key leads from mark `i`, or null if it isn't one of ours. Right and down go on, left and up go back.
 * In a calendar (`column` marks on top of each other) left and right go to the same day of the next week.
 */
export function stepTo(key: string, i: number, count: number, column = 1): number | null {
	const by: Record<string, number> = { ArrowRight: column, ArrowLeft: -column, ArrowDown: 1, ArrowUp: -1 };
	if (key === "Home") return 0;
	if (key === "End") return count - 1;
	if (!(key in by)) return null;
	const to = i + by[key];
	return to < 0 || to >= count ? i : to;
}
