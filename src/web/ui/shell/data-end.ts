/** The day the imported history ends, for the places that say how far the numbers reach. */
import { useEffect, useState } from "react";
import { newestEntryAt } from "../../../shared/providers/local/newest-entry";

const DAY = 86_400_000;

/**
 * The last entry of the Spotify export, once it is more than a day old (the same rule as for the
 * tiles, coverage.ts); null while there is nothing to say. `count` changes with every import.
 */
export function useDataEnd(count: number | null): number | null {
	const [end, setEnd] = useState<number | null>(null);
	useEffect(() => {
		if (!count) return setEnd(null);
		let current = true;
		newestEntryAt().then(
			(at) => current && setEnd(at !== null && Date.now() - at > DAY ? at : null),
			// Without an answer the line is left out.
			() => {},
		);
		return () => {
			current = false;
		};
	}, [count]);
	return end;
}
