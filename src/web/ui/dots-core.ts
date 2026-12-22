/** Where every dot of "every play a dot" goes, without a page: the part that can be tested. */

export interface DotLayout {
	/** x and y of each dot. */
	at: Float32Array;
	/** Distance between neighbouring dots. */
	pitch: number;
	/** The dots of each column, from the bottom up. */
	stacks: number[][];
	/** Width of one column's place. */
	slot: number;
}

const MAX_PITCH = 14;
const MIN_PITCH = 1.5;

/**
 * Stacks the dots in columns, as large as the fullest column allows. The dots picked out by `on`
 * come first, so they lie together at the foot of each column; the rest keeps the order of time.
 */
export function stackDots(
	column: readonly number[],
	columns: number,
	on: (dot: number) => boolean,
	width: number,
	height: number,
): DotLayout {
	const stacks: number[][] = Array.from({ length: columns }, () => []);
	column.forEach((c, i) => {
		if (on(i)) stacks[c].push(i);
	});
	column.forEach((c, i) => {
		if (!on(i)) stacks[c].push(i);
	});
	const most = Math.max(1, ...stacks.map((s) => s.length));
	const slot = width / columns;
	const gap = Math.min(10, slot * 0.2);
	const across = (q: number) => Math.max(1, Math.floor((slot - gap) / q));
	let pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, slot - gap));
	while (pitch > MIN_PITCH && Math.ceil(most / across(pitch)) * pitch > height) pitch -= 0.25;
	const per = across(pitch);
	const at = new Float32Array(column.length * 2);
	stacks.forEach((stack, c) => {
		const left = c * slot + (slot - Math.min(per, Math.max(stack.length, 1)) * pitch) / 2;
		stack.forEach((dot, k) => {
			at[dot * 2] = left + ((k % per) + 0.5) * pitch;
			at[dot * 2 + 1] = height - (Math.floor(k / per) + 0.5) * pitch;
		});
	});
	return { at, pitch, stacks, slot };
}

/** The dot nearest to a point, or -1 when none is within `reach`. */
export function nearestDot(at: Float32Array, x: number, y: number, reach: number): number {
	let best = -1;
	let least = reach * reach;
	for (let i = 0; i * 2 < at.length; i++) {
		const d = (at[i * 2] - x) ** 2 + (at[i * 2 + 1] - y) ** 2;
		if (d <= least) {
			least = d;
			best = i;
		}
	}
	return best;
}

/**
 * Where an arrow key leads from a dot: up and down along its column, left and right to the next
 * column that has dots, at the same height. Null for keys that aren't ours.
 */
export function stepDot(key: string, stacks: readonly number[][], dot: number): number | null {
	const filled = stacks.filter((s) => s.length > 0);
	const c = filled.findIndex((s) => s.includes(dot));
	if (c < 0) return null;
	const row = filled[c].indexOf(dot);
	const to = (col: number, r: number) => {
		const stack = filled[Math.max(0, Math.min(filled.length - 1, col))];
		return stack[Math.max(0, Math.min(stack.length - 1, r))];
	};
	if (key === "ArrowUp") return to(c, row + 1);
	if (key === "ArrowDown") return to(c, row - 1);
	if (key === "ArrowRight") return to(c + 1, row);
	if (key === "ArrowLeft") return to(c - 1, row);
	if (key === "Home") return to(0, 0);
	if (key === "End") return to(filled.length - 1, 0);
	return null;
}
