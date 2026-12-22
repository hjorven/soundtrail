import type { Buckets } from "../../shared/providers/types";

/** What a single day adds up to, from its hours; undefined where they don't cover all of it. */
export function dayTotal(b: Buckets | undefined): { plays: number; ms: number; counts: number[] } | undefined {
	if (!b || b.partial) return undefined;
	const sum = (all: number[]) => all.reduce((a, c) => a + c, 0);
	return { plays: sum(b.counts), ms: sum(b.durationMs), counts: b.counts };
}
