/** The arithmetic behind the artists' orbit, without any drawing. Angles are in radians, time in ms. */
import { clamp } from "./motion";

/** What is left of a spin after one 60 Hz frame; everything below follows from it for any frame rate. */
const KEPT = 0.94;
const FRICTION = -Math.log(KEPT) / (1000 / 60);
/** Slower than this counts as standing still. */
const STILL = 0.0004 / (1000 / 60);
/** The hardest throw, so that every spin ends within two seconds. */
const FASTEST = 0.025;
/** Only the last moment of a drag gives it swing: whoever holds still before letting go wants it to stay. */
const SWING_MS = 80;

/** The same angle between -π and π: the short way round. */
export function shortWay(angle: number): number {
	return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** A spin of `v` after `dt`: how far it turned and what speed is left. The same on every screen. */
export function coast(v: number, dt: number): { turned: number; v: number } {
	const left = v * Math.exp(-FRICTION * dt);
	return { turned: (v - left) / FRICTION, v: Math.abs(left) < STILL ? 0 : left };
}

/** The speed a drag is let go with, from its latest moves. */
export function swing(moves: { at: number; by: number }[], now: number): number {
	const turned = moves.reduce((sum, m) => (now - m.at < SWING_MS ? sum + m.by : sum), 0);
	return clamp(turned / SWING_MS, -FASTEST, FASTEST);
}

export interface Place {
	/** Distance from the centre. */
	radius: number;
	/** Radius of the artist's circle. */
	size: number;
	angle: number;
	/** How far it goes when the orbit is spun by 1: inner artists are faster. */
	speed: number;
}

/** Free space between two artists when the orbit opens. */
const GAP = 4;

/**
 * Where each artist circles on a stage of w × h: the more weight, the closer and bigger, and the
 * same weight means the same distance. When all are equal they share one orbit halfway out.
 */
export function orbitPlaces(weights: number[], w: number, h: number): Place[] {
	const max = Math.max(...weights);
	const min = Math.min(...weights);
	const outer = Math.min(w, h) / 2 - 34;
	const scale = clamp(Math.min(w, h) / 400, 0.7, 1);
	const angles = spread(weights.length);
	const from = (inner: number) =>
		weights.map((weight, i): Place => {
			const far = max === min ? 0.5 : (max - weight) / (max - min);
			return {
				radius: inner + (outer - inner) * far ** 0.9,
				size: (13 + 17 * Math.sqrt(max > 0 ? weight / max : 1)) * scale,
				angle: angles[i],
				speed: 1.5 - 0.8 * far,
			};
		});
	const closest = Math.max(64, outer * 0.38);
	const middle = (closest + outer) / 2;
	let inner = closest;
	let places = from(inner);
	// Many equals near the top would lie on each other: their orbit widens until they fit.
	while (inner < middle && overlap(places)) {
		inner = Math.min(inner + 4, middle);
		places = from(inner);
	}
	return places;
}

/** Equal steps round the circle, in the order of the golden angle: neighbours in the ranking are kept apart. */
function spread(n: number): number[] {
	const golden = Array.from({ length: n }, (_, i) => (i * 2.39996) % (2 * Math.PI));
	return golden.map((a) => 0.6 + (golden.filter((b) => b < a).length * 2 * Math.PI) / n);
}

function overlap(places: Place[]): boolean {
	const at = places.map((p) => ({ x: Math.cos(p.angle) * p.radius, y: Math.sin(p.angle) * p.radius, size: p.size }));
	return at.some((a, i) => at.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.size + b.size + GAP));
}
