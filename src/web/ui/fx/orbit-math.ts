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

/** Where each artist circles on a stage of w × h: the more weight, the closer and bigger. */
export function orbitPlaces(weights: number[], w: number, h: number): Place[] {
	const max = Math.max(...weights);
	const min = Math.min(...weights);
	const outer = Math.min(w, h) / 2 - 34;
	const inner = Math.max(64, outer * 0.38);
	const scale = clamp(Math.min(w, h) / 400, 0.7, 1);
	return weights.map((weight, i) => {
		const far = max === min ? i / Math.max(1, weights.length - 1) : (max - weight) / (max - min);
		return {
			radius: inner + (outer - inner) * far ** 0.9,
			size: (13 + 17 * Math.sqrt(max > 0 ? weight / max : 1)) * scale,
			// The golden angle: neighbours in the ranking never sit next to each other.
			angle: i * 2.39996 + 0.6,
			speed: 1.5 - 0.8 * far,
		};
	});
}
