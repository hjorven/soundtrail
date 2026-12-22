/** Where the drops of ink rest, how two of them add up, and how fast they move. No canvas here. */
import { GENRE_PAIRS } from "../../../shared/providers/types";

export const MAX_DROPS = GENRE_PAIRS;

const HOMES_WIDE = [
	[0.17, 0.36],
	[0.42, 0.3],
	[0.7, 0.36],
	[0.28, 0.74],
	[0.55, 0.72],
	[0.83, 0.7],
];
const HOMES_NARROW = [
	[0.29, 0.2],
	[0.72, 0.24],
	[0.28, 0.5],
	[0.72, 0.53],
	[0.3, 0.8],
	[0.72, 0.82],
];

/** Two drops start to flow into each other at about 1.19 times the sum of their radii. */
export const APART = 1.32;
/** Room for a name under a drop that is too small to hold it. */
export const NAME_ROOM = 20;
const EDGE = 6;

export interface Drop {
	x: number;
	y: number;
	r: number;
}

/**
 * Resting places: the drops start from their homes and push each other away until no two
 * touch. Where that can't work they all get a little smaller and try again. Areas follow
 * the shares, down to a size that can still be read and grabbed.
 */
export function placeDrops(shares: number[], w: number, h: number): Drop[] {
	const narrow = w < 560;
	const homes = narrow ? HOMES_NARROW : HOMES_WIDE;
	const top = Math.max(...shares) || 1;
	const max = 68 * (narrow ? 0.8 : Math.min(1, Math.max(0.7, w / 820)));
	let drops: Drop[] = [];
	for (let size = 1; size > 0.5; size -= 0.05) {
		drops = shares.slice(0, MAX_DROPS).map((s, i) => ({
			x: homes[i][0] * w,
			y: homes[i][1] * h,
			r: Math.max(Math.sqrt(s / top) * max * size, 24),
		}));
		for (let round = 0; round < 200; round++) {
			let moved = false;
			for (let i = 0; i < drops.length; i++)
				for (let j = 0; j < i; j++) {
					const a = drops[i];
					const b = drops[j];
					const dx = a.x - b.x;
					const dy = a.y - b.y;
					const d = Math.hypot(dx, dy) || 1;
					const short = (a.r + b.r) * APART + NAME_ROOM / 2 - d;
					if (short <= 0.5) continue;
					moved = true;
					const push = short / 2 / d;
					a.x += dx * push;
					a.y += dy * push;
					b.x -= dx * push;
					b.y -= dy * push;
				}
			for (const d of drops) {
				d.x = Math.min(w - d.r - EDGE, Math.max(d.r + EDGE, d.x));
				d.y = Math.min(h - d.r - NAME_ROOM, Math.max(d.r + EDGE, d.y));
			}
			if (!moved) return drops;
		}
	}
	return drops;
}

export interface Mix {
	/** Part of the plays that is one of the two or both. A range when the overlap is unknown. */
	from: number;
	to: number;
	/** Part that is both at once; undefined when unknown. */
	both?: number;
	/** 0 (nothing in common) to 1 (the smaller one lies inside the bigger one). */
	depth: number;
}

/** What two genres have together. Plays that are both count once. */
export function mix(a: number, b: number, both: number | undefined): Mix {
	const more = Math.max(a, b);
	if (both === undefined) return { from: more, to: Math.min(1, a + b), depth: 0 };
	const either = Math.min(1, a + b - both);
	return { from: either, to: either, both, depth: Math.min(1, both / (Math.min(a, b) || 1)) };
}

/** Physics runs in steps of 1/60 s, so a drop is as fast on a 120 Hz screen as on a 30 Hz one. */
export const STEP_MS = 1000 / 60;

/** Counts the steps due since the last frame. After a pause it goes on instead of catching up. */
export function stepClock() {
	let last = 0;
	let rest = 0;
	return {
		steps(now: number): number {
			rest += last ? Math.min(100, Math.max(0, now - last)) : STEP_MS;
			last = now;
			// A hair of tolerance: 16.6 ms frames are one step each, not none and then two.
			const n = Math.floor(rest / STEP_MS + 0.01);
			rest = Math.max(0, rest - n * STEP_MS);
			return n;
		},
		stop() {
			last = 0;
			rest = 0;
		},
	};
}
