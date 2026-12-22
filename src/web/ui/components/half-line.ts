/**
 * Where a list ranked by plays reaches half of all plays: after how many items, or, when the
 * whole list isn't enough, the share it has. Null when that says nothing (a short list, no plays).
 */
export type HalfLine = { after: number } | { share: number } | null;

/** Below this many items, "half of your plays" is no goal to scroll to. */
const MIN_ITEMS = 10;

export function halfLine(counts: (number | undefined)[], total: number | undefined): HalfLine {
	if (!total || counts.length < MIN_ITEMS) return null;
	let sum = 0;
	let after = 0;
	for (const [i, n] of counts.entries()) {
		if (n === undefined) return null;
		sum += n;
		if (!after && sum * 2 >= total) after = i + 1;
	}
	// More plays than there are: list and total are from different moments.
	if (sum > total) return null;
	return after ? { after } : { share: sum / total };
}
