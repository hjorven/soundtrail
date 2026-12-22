/** Fewer plays than this say nothing about a habit, so no chart names a winner. */
export const MIN_FOR_WINNER = 5;

/**
 * Index of the one highest value, or -1 where naming one would claim too much:
 * two share the top, or there are too few plays for a pattern.
 */
export function soleWinner(values: readonly number[]): number {
	if (values.reduce((a, v) => a + v, 0) < MIN_FOR_WINNER) return -1;
	const max = Math.max(...values);
	const at = values.indexOf(max);
	return values.lastIndexOf(max) === at ? at : -1;
}
