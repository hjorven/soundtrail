/** The day the imported history ends, for the places that say how far the numbers reach. */
import { useEffect, useState } from "react";
import { useApp } from "../../../app/state";
import { newestEntryAt } from "../../../shared/providers/local/newest-entry";
import { knownUntil } from "../../../shared/providers/local/one-history";

const DAY = 86_400_000;

/**
 * The last entry of the Spotify export, once it is more than a day old (the same rule as for the
 * tiles, coverage.ts); null while there is nothing to say. `count` changes with every import. The time
 * passes on an open page too, so the entry is kept and compared with now.
 */
export function useDataEnd(count: number | null): number | null {
	const { now } = useApp();
	const [end, setEnd] = useState<number | null>(null);
	useEffect(() => {
		if (!count) return setEnd(null);
		let current = true;
		newestEntryAt().then(
			(at) => current && setEnd(at),
			// Without an answer the line is left out.
			() => {},
		);
		return () => {
			current = false;
		};
	}, [count]);
	const until = end === null ? null : Math.max(end, knownUntil() ?? 0);
	return until !== null && now - until > DAY ? until : null;
}
