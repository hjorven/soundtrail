/**
 * What part of the world the Data trail's map shows, and the way from one
 * part to another. Only numbers, no drawing: worldmap.tsx draws them.
 *
 * All in map units (degrees, see world-map-data.ts). Every frame has the
 * same shape, so the page never moves when the map does; a frame of the
 * whole world is a little taller than the map and has sea above and below.
 */
import { COUNTRIES, MAP_HEIGHT, MAP_WIDTH } from "./world-map-data";

export interface Frame {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Point {
	x: number;
	y: number;
}

/** Width over height of every frame. */
export const ASPECT = 1.9;
/** The narrowest frame, in degrees: about the width of Europe. */
const MIN_SPAN = 40;
/** Room between a country's point and the edge, as a share of the width: half a dot on the smallest map. */
const EDGE = 0.03;
/** A country is in the first view from this share of the plays on, or from this many days. */
const MAIN_SHARE = 0.01;
const MAIN_DAYS = 3;

export const onMap = (code: string) => code in COUNTRIES;

/** The country's label point. */
export const pointOf = (code: string): Point => ({ x: COUNTRIES[code][1], y: COUNTRIES[code][2] });

/** The width or height of the country's main part, whichever is larger. */
const sizeOf = (code: string) => {
	const [, , , x0, y0, x1, y1] = COUNTRIES[code];
	return Math.max(x1 - x0, y1 - y0);
};

/**
 * The frame around the main land of these countries, with a fifth of room on each side. At the end
 * of the map (Fiji) it goes a little further, so a dot there is whole.
 */
export function frameFor(codes: string[]): Frame {
	let [x0, y0, x1, y1] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 0, 0];
	const points = codes.filter(onMap).map(pointOf);
	for (const code of codes) {
		if (!onMap(code)) continue;
		const c = COUNTRIES[code];
		x0 = Math.min(x0, c[3]);
		y0 = Math.min(y0, c[4]);
		x1 = Math.max(x1, c[5]);
		y1 = Math.max(y1, c[6]);
	}
	if (x1 < x0) [x0, y0, x1, y1] = [0, 0, MAP_WIDTH, MAP_HEIGHT];
	const land = Math.min(MAP_WIDTH, Math.max(MIN_SPAN, (x1 - x0) * 1.4, (y1 - y0) * 1.4 * ASPECT));
	const xs = points.map((p) => p.x);
	const across = points.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0;
	const w = Math.max(land, across / (1 - 2 * EDGE));
	const h = w / ASPECT;
	/** Centred on the countries, but inside the map wherever the map is large enough. */
	const place = (mid: number, size: number, room: number) =>
		size >= room ? (room - size) / 2 : Math.max(0, Math.min(room - size, mid - size / 2));
	let x = place((x0 + x1) / 2, w, MAP_WIDTH);
	if (points.length > 0) x = Math.max(Math.max(...xs) + EDGE * w - w, Math.min(Math.min(...xs) - EDGE * w, x));
	return { x, y: place((y0 + y1) / 2, h, MAP_HEIGHT), w, h };
}

export function inFrame(f: Frame, p: Point): boolean {
	return p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h;
}

/**
 * The two views of a history: `near` holds the countries that count (a share
 * of the plays or a few days), `all` every one. `outside` are the ones only
 * `all` shows; where there is little to gain, both are the same frame.
 */
export function viewsOf(countries: { code: string; plays: number; days: number }[]): {
	near: Frame;
	all: Frame;
	outside: string[];
} {
	const list = countries.filter((c) => c.plays > 0 && onMap(c.code)).sort((a, b) => b.plays - a.plays);
	const total = list.reduce((sum, c) => sum + c.plays, 0);
	const all = frameFor(list.map((c) => c.code));
	const main = list.filter((c, i) => i === 0 || c.plays >= total * MAIN_SHARE || c.days >= MAIN_DAYS);
	const near = frameFor(main.map((c) => c.code));
	if (all.w <= near.w * 1.25) return { near: all, all, outside: [] };
	return { near, all, outside: list.map((c) => c.code).filter((code) => !inFrame(near, pointOf(code))) };
}

/** Whether a country can't be made out in this frame, so the map should go there when it is picked. */
export function needsTrip(f: Frame, code: string): boolean {
	if (!onMap(code)) return false;
	return !inFrame(f, pointOf(code)) || (f.w > MIN_SPAN * 1.5 && sizeOf(code) < f.w / 40);
}

/** Whether a country is smaller than a dot of `dot` pixels when the frame is `width` pixels wide. */
export const needsDot = (code: string, f: Frame, width: number, dot: number) => (sizeOf(code) / f.w) * width < dot;

/** Largest first, so of two dots that touch the smaller country's lies on top. */
const bySize = (a: string, b: string) => sizeOf(b) - sizeOf(a);

/** The order to draw dots in: by size, and `main`, the country with most plays, over its neighbours. */
export const dotOrder = (codes: string[], main: string | undefined): string[] =>
	[...codes].sort((a, b) => Number(a === main) - Number(b === main) || bySize(a, b));

/**
 * The frame at `t` (0 to 1) on the way from `a` to `b`. Zooming by the same
 * factor in the same time looks even; a long way rises a little, so you see
 * where it goes.
 */
export function between(a: Frame, b: Frame, t: number): Frame {
	if (t <= 0) return a;
	if (t >= 1) return b;
	const base = a.w * (b.w / a.w) ** t;
	// The centre moves with the zoom: what both frames show stays in view.
	const k = Math.abs(b.w - a.w) < a.w * 0.05 ? t : (base - a.w) / (b.w - a.w);
	const mid = (f: Frame): Point => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 });
	const [p, q] = [mid(a), mid(b)];
	const far = Math.hypot(q.x - p.x, q.y - p.y) / Math.max(a.w, b.w);
	const w = Math.min(Math.max(MAP_WIDTH, a.w, b.w), base * (1 + Math.min(1.5, far * 0.5) * Math.sin(Math.PI * t)));
	const h = w / ASPECT;
	return { x: p.x + (q.x - p.x) * k - w / 2, y: p.y + (q.y - p.y) * k - h / 2, w, h };
}

/** Small dots from stop to stop, `gap` apart, in the order of the way; none on the stops themselves. */
export function waypoints(stops: Point[], gap: number): (Point & { leg: number })[] {
	const out: (Point & { leg: number })[] = [];
	for (let i = 1; i < stops.length; i++) {
		const [a, b] = [stops[i - 1], stops[i]];
		const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / gap);
		for (let k = 1; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, leg: i });
	}
	return out;
}
