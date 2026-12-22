import { useCallback, useEffect, useState } from "react";
import { countPlaysAndSkips } from "../../../shared/storage/play-events";
import { DATA_CHANGED } from "../data";
import { setCountError } from "../import-store";

/**
 * Imported plays, counted as the pages count them: skips (shorter than the
 * play threshold) are kept but are no plays. The third value is the skips.
 */
export function usePlayCount(): [number | null, () => void, number] {
	const [count, setCount] = useState<{ plays: number; skips: number } | null>(null);
	const [tick, setTick] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tick re-runs the count
	useEffect(() => {
		void countPlaysAndSkips().then(
			(n) => {
				setCountError(null);
				setCount(n);
			},
			(err) => {
				// Before the zeros, so nobody takes them for an empty history.
				setCountError(err ?? new Error("count failed"));
				setCount({ plays: 0, skips: 0 });
			},
		);
	}, [tick]);
	const recount = useCallback(() => setTick((n) => n + 1), []);
	useEffect(() => {
		window.addEventListener(DATA_CHANGED, recount);
		return () => window.removeEventListener(DATA_CHANGED, recount);
	}, [recount]);
	return [count?.plays ?? null, recount, count?.skips ?? 0];
}
