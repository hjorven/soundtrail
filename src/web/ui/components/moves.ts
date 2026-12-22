/** What moved in a ranked list since the period before: the sentence above it and the row below it. */
import type { Move } from "./cards";
import { MIN_PLAYS } from "./format";

export interface Movement {
	/** The biggest climb; of several that are as big, the one ranked highest now. */
	most?: { at: number; by: number; others: number };
	/** How many weren't in the list before. */
	fresh: number;
}

/** `moves` in list order, as the marks show them. Null when there is nothing to say. */
export function movement(moves: readonly Move[]): Movement | null {
	const climbs = moves.map((m) => (typeof m === "number" ? m : 0));
	const by = Math.max(0, ...climbs);
	const fresh = moves.filter((m) => m === "new").length;
	if (!by) return fresh ? { fresh } : null;
	return { most: { at: climbs.indexOf(by), by, others: climbs.filter((c) => c === by).length - 1 }, fresh };
}

/** Out of the first ranks before, how many of them to show at most. */
export const GONE_FROM = 20;
const GONE_MAX = 6;

/** Who was near the top before and isn't in the list at all now, best former rank first. */
export function gone<T extends { rank: number }>(
	before: readonly T[],
	now: readonly { count?: number }[],
	inList: (x: T) => boolean,
): T[] {
	// After a play or two in a new period nearly everyone is missing; that isn't news yet.
	if (now.reduce((sum, x) => sum + (x.count ?? MIN_PLAYS), 0) < MIN_PLAYS) return [];
	return before.filter((x) => x.rank <= GONE_FROM && !inList(x)).slice(0, GONE_MAX);
}
