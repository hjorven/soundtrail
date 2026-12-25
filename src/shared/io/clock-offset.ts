/**
 * How far a computer's clock was off, from plays that both the desktop app and Spotify's export know.
 * It is worked out around each moment, not once for all: a clock is wrong for a while and then set right.
 */

/** One play in both. */
export interface Pair {
	/** By the computer's clock. */
	at: number;
	/** How far that clock was ahead of Spotify's, in ms. */
	ahead: number;
}

/** How far the clock was ahead at a moment (by that clock); 0 where nothing is known. */
export type OffsetAt = (at: number) => number;

/** As many plays before a moment and after it are asked. */
const EACH_SIDE = 5;
/** Fewer say nothing: they could be the same song twice, once on the phone and once here. */
const MIN_PAIRS = 5;

/** `jitter`: how far two of the pairs may differ and still agree. Undefined when there are too few pairs. */
export function clockOffsets(pairs: Pair[], jitter: number): OffsetAt | undefined {
	if (pairs.length < MIN_PAIRS) return undefined;
	const sorted = [...pairs].sort((a, b) => a.at - b.at);
	return (at) => {
		let low = 0;
		for (let high = sorted.length; low < high; ) {
			const mid = (low + high) >> 1;
			if (sorted[mid].at < at) low = mid + 1;
			else high = mid;
		}
		const around = sorted.slice(Math.max(0, low - EACH_SIDE), low + EACH_SIDE).map((p) => p.ahead);
		const middle = around.sort((a, b) => a - b)[Math.floor(around.length / 2)];
		const agree = around.filter((x) => Math.abs(x - middle) <= jitter).length;
		return around.length >= MIN_PAIRS && agree > around.length / 2 ? middle : 0;
	};
}
