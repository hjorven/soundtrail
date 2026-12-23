/**
 * What told plays and skips apart. A row is stored as one or the other for good, by the threshold in
 * use when it was imported or recorded, so today's setting says nothing about rows that are already
 * here or come from a backup. A sentence like "each 30 s or longer" asks the rows instead.
 */
import type { PlayEvent } from "../types/play-event";

export interface PlayLimits {
	/** In ms; -1 without a skip. */
	longestSkip: number;
	/** In ms; endless without a play. */
	shortestPlay: number;
}

export const noLimits = (): PlayLimits => ({ longestSkip: -1, shortestPlay: Number.POSITIVE_INFINITY });

export function widen(l: PlayLimits, e: Pick<PlayEvent, "playedMs" | "type">): void {
	if (e.type === "skip") l.longestSkip = Math.max(l.longestSkip, e.playedMs);
	else l.shortestPlay = Math.min(l.shortestPlay, e.playedMs);
}

/** Every play ran for `ms` or longer, and every skip was shorter. */
export const splitAt = (l: PlayLimits, ms: number): boolean => l.longestSkip < ms && l.shortestPlay >= ms;
