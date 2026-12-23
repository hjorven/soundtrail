/** How long it was quiet between two plays, from stored rows that say when each one ended. */
import type { PlayEvent } from "../../types/play-event";

/**
 * For each of `plays` the longest silence since the one before it. `rows` are all entries of that time, newest
 * first, `plays` those of them that are shown: whatever else ran in between (skips, a private session that is
 * left out) was no silence. The first play has none before it.
 */
export function silences(rows: readonly PlayEvent[], plays: ReadonlySet<PlayEvent>): Map<PlayEvent, number> {
	const found = new Map<PlayEvent, number>();
	let begun = false;
	/** When the music so far ended. Two devices can overlap, so that is not always the last entry's end. */
	let end = Number.POSITIVE_INFINITY;
	let longest = 0;
	for (let i = rows.length - 1; i >= 0; i--) {
		const e = rows[i];
		longest = Math.max(longest, e.startedAt - end);
		end = Math.max(Number.isFinite(end) ? end : 0, e.startedAt, e.endedAt);
		if (!plays.has(e)) continue;
		if (begun) found.set(e, longest);
		begun = true;
		longest = 0;
	}
	return found;
}
