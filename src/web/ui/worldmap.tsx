/**
 * The countries of the Data trail as a map of dots, the logo's marks laid
 * out as the world. Each dot is a degree of longitude (world-map-data.ts).
 *
 * Decisions:
 * - Dots, not a street map: the same round marks as the trail, the
 *   calendar and the journeys, and no tiles to fetch from anyone.
 * - The colours of every other chart: land you never played from is a
 *   quiet Raised, countries you did are the bar grey, the one with most
 *   plays is Mint ("this one"). Hover lifts a country to Mist, as on a bar.
 * - The map frames the countries you played from, with room around them, so
 *   a year in Europe isn't a speck on a globe. A trip to Tokyo widens it. Wider frames sample the dots
 *   coarser so the marks stay marks; a country you played from always keeps
 *   at least one dot.
 * - It is a picture of the table and the list beside it, so it is hidden
 *   from screen readers; hover or tap a country for its name and share.
 */
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { CODES, MAP_BOXES, MAP_COLS, MAP_GRID, MAP_KEYS, MAP_ROWS, MAP_RUN } from "./world-map-data";

export interface MapCountry {
	code: string;
	plays: number;
	/** Shown in the hover card: the country's name. */
	label: string;
	/** Shown in the hover card under the name: the share, the plays. */
	detail: string;
}

const SEA = -1;
const NO_CODE = -2;

let decoded: Int16Array | null = null;
/** Country index per dot, row by row; decoded once, on the first map. */
function grid(): Int16Array {
	if (decoded) return decoded;
	const out = new Int16Array(MAP_COLS * MAP_ROWS);
	const index = new Map<string, number>();
	for (let i = 0; i < MAP_KEYS.length; i++) index.set(MAP_KEYS[i], i);
	MAP_GRID.forEach((row, r) => {
		let c = r * MAP_COLS;
		for (let i = 0; i < row.length; i += 2) {
			const ch = row[i];
			const v = ch === " " ? SEA : ch === "-" ? NO_CODE : (index.get(ch) ?? NO_CODE);
			const end = c + row.charCodeAt(i + 1) - MAP_RUN;
			out.fill(v, c, end);
			c = end;
		}
	});
	decoded = out;
	return out;
}

/** Width over height of the map's frame. */
const ASPECT = 1.9;
/** The narrowest frame, in degrees: about the width of Europe. */
const MIN_SPAN = 44;
/** The most dots across; a wider frame takes every second or third degree. */
const MAX_DOTS = 124;

interface Frame {
	c0: number;
	r0: number;
	/** Degrees per dot. */
	step: number;
	cols: number;
	rows: number;
}

/**
 * The part of the world that holds the main land of every country played
 * from, with a margin. Main land: Paris frames France, French Guiana doesn't.
 */
function frameFor(codes: string[]): Frame {
	let c0 = MAP_COLS;
	let r0 = MAP_ROWS;
	let c1 = -1;
	let r1 = -1;
	for (const code of codes) {
		const box = MAP_BOXES[code];
		if (!box) continue;
		c0 = Math.min(c0, box[0]);
		r0 = Math.min(r0, box[1]);
		c1 = Math.max(c1, box[2]);
		r1 = Math.max(r1, box[3]);
	}
	if (c1 < 0) {
		c0 = 0;
		r0 = 0;
		c1 = MAP_COLS - 1;
		r1 = MAP_ROWS - 1;
	}
	// A margin of a fifth on each side, then the frame's shape.
	let w = Math.max(MIN_SPAN, (c1 - c0 + 1) * 1.4);
	let h = (r1 - r0 + 1) * 1.4;
	if (w / h > ASPECT) h = w / ASPECT;
	else w = h * ASPECT;
	w = Math.min(w, MAP_COLS);
	h = Math.min(h, MAP_ROWS);
	const step = Math.max(1, Math.ceil(w / MAX_DOTS));
	const cols = Math.ceil(w / step);
	const rows = Math.ceil(h / step);
	const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
	return {
		c0: Math.round(clamp((c0 + c1 + 1) / 2 - (cols * step) / 2, 0, MAP_COLS - cols * step)),
		r0: Math.round(clamp((r0 + r1 + 1) / 2 - (rows * step) / 2, 0, Math.max(0, MAP_ROWS - rows * step))),
		step,
		cols,
		rows,
	};
}

/**
 * One country per dot of the frame. Where a dot covers several degrees, a
 * country played from wins over one that wasn't, the one with more plays
 * over the one with fewer, and land over sea.
 */
function sample(cells: Int16Array, f: Frame, rank: Map<number, number>): Int16Array {
	const out = new Int16Array(f.cols * f.rows).fill(SEA);
	for (let y = 0; y < f.rows; y++)
		for (let x = 0; x < f.cols; x++) {
			let best = SEA;
			let bestScore = -1;
			const count = new Map<number, number>();
			for (let dy = 0; dy < f.step; dy++)
				for (let dx = 0; dx < f.step; dx++) {
					const r = f.r0 + y * f.step + dy;
					const c = f.c0 + x * f.step + dx;
					if (r >= MAP_ROWS || c >= MAP_COLS) continue;
					const v = cells[r * MAP_COLS + c];
					if (v === SEA) continue;
					const rk = rank.get(v);
					// Played-from countries rank above all land, by their plays; other land by how much of the dot it covers.
					const n = (count.get(v) ?? 0) + 1;
					count.set(v, n);
					const score = rk !== undefined ? 1000 - rk : n;
					if (score > bestScore) {
						bestScore = score;
						best = v;
					}
				}
			// A dot of mostly sea with a corner of land stays sea, unless the land is a country played from.
			if (best !== SEA && !rank.has(best) && f.step > 1 && (count.get(best) ?? 0) * 2 < f.step * f.step) best = SEA;
			out[y * f.cols + x] = best;
		}
	return out;
}

/** Round dots as a path: "M x y h0" with round caps, one subpath per dot. */
function dots(list: number[], cols: number): string {
	let d = "";
	for (const i of list) d += `M${(i % cols) + 0.5} ${Math.floor(i / cols) + 0.5}h0`;
	return d;
}

/** The dot nearest the middle of a country's dots: where its hover card points. */
function middle(list: number[], cols: number): number {
	let sx = 0;
	let sy = 0;
	for (const i of list) {
		sx += i % cols;
		sy += Math.floor(i / cols);
	}
	const mx = sx / list.length;
	const my = sy / list.length;
	let best = list[0];
	let dist = Number.POSITIVE_INFINITY;
	for (const i of list) {
		const d = ((i % cols) - mx) ** 2 + (Math.floor(i / cols) - my) ** 2;
		if (d < dist) {
			dist = d;
			best = i;
		}
	}
	return best;
}

export function WorldMap({
	countries,
	name,
	none,
	active,
	onActive,
}: {
	/** Most plays first. */
	countries: MapCountry[];
	/** A country's name, for land you didn't play from. */
	name: (code: string) => string;
	/** The line under such a name. */
	none: string;
	/** The lifted country, shared with the list beside the map. */
	active: string | null;
	onActive: (code: string | null) => void;
}) {
	const ref = useRef<SVGSVGElement>(null);
	// The dot the pointer is on, so the card follows the pointer inside a big country.
	const [pointer, setPointer] = useState<{ code: string; at: number } | null>(null);

	const model = useMemo(() => {
		const cells = grid();
		const index = new Map(CODES.map((c, i) => [c, i]));
		const rank = new Map<number, number>();
		countries.forEach((c, i) => {
			const n = index.get(c.code);
			if (n !== undefined && c.plays > 0 && !rank.has(n)) rank.set(n, i);
		});
		const frame = frameFor(countries.filter((c) => c.plays > 0).map((c) => c.code));
		const map = sample(cells, frame, rank);
		const land: number[] = [];
		const byCountry = new Map<number, number[]>();
		map.forEach((v, i) => {
			if (v === SEA) return;
			if (v >= 0) {
				const list = byCountry.get(v);
				if (list) list.push(i);
				else byCountry.set(v, [i]);
			}
			if (!rank.has(v)) land.push(i);
		});
		const played = [...rank.entries()].sort((a, b) => a[1] - b[1]);
		return { frame, map, land, byCountry, rank, index, played };
	}, [countries]);
	const { frame, map, land, byCountry, rank, index, played } = model;

	const activeIndex = active ? index.get(active) : undefined;
	const activeDots = activeIndex !== undefined ? byCountry.get(activeIndex) : undefined;
	const at = active && pointer?.code === active ? pointer.at : activeDots ? middle(activeDots, frame.cols) : null;
	const info = active ? countries.find((c) => c.code === active) : undefined;

	/** The country under the pointer, or the nearest one a dot away (small islands). */
	const pick = (clientX: number, clientY: number) => {
		const box = ref.current?.getBoundingClientRect();
		if (!box || box.width === 0) return;
		const fx = ((clientX - box.left) / box.width) * frame.cols;
		const fy = ((clientY - box.top) / box.height) * frame.rows;
		let found = -1;
		let foundAt = 0;
		let best = Number.POSITIVE_INFINITY;
		for (let dy = -1; dy <= 1; dy++)
			for (let dx = -1; dx <= 1; dx++) {
				const x = Math.floor(fx) + dx;
				const y = Math.floor(fy) + dy;
				if (x < 0 || y < 0 || x >= frame.cols || y >= frame.rows) continue;
				const v = map[y * frame.cols + x];
				if (v < 0) continue;
				const dist = (x + 0.5 - fx) ** 2 + (y + 0.5 - fy) ** 2;
				if (dist < best) {
					best = dist;
					found = v;
					foundAt = y * frame.cols + x;
				}
			}
		if (found < 0) {
			setPointer(null);
			if (active) onActive(null);
			return;
		}
		const code = CODES[found];
		setPointer({ code, at: foundAt });
		if (code !== active) onActive(code);
	};

	const x = at === null ? 0 : (at % frame.cols) + 0.5;
	const y = at === null ? 0 : Math.floor(at / frame.cols);
	const below = y / frame.rows < 0.3;
	const side = x / frame.cols < 0.2 ? " is-left" : x / frame.cols > 0.8 ? " is-right" : "";
	return (
		<div className="wm" style={{ aspectRatio: `${frame.cols} / ${frame.rows}` }}>
			<svg
				ref={ref}
				className="wm-svg"
				viewBox={`0 0 ${frame.cols} ${frame.rows}`}
				aria-hidden="true"
				onPointerMove={(e) => pick(e.clientX, e.clientY)}
				onPointerDown={(e) => pick(e.clientX, e.clientY)}
				onPointerLeave={(e) => {
					if (e.pointerType !== "mouse") return;
					setPointer(null);
					onActive(null);
				}}
			>
				<path className="wm-land" d={dots(land, frame.cols)} />
				{played.map(([v, i]) => {
					const list = byCountry.get(v);
					if (!list) return null;
					return (
						<path
							key={v}
							className={`wm-c${i === 0 ? " is-top" : ""}${v === activeIndex ? " is-on" : ""}`}
							style={{ "--i": Math.min(i, 12) } as CSSProperties}
							d={dots(list, frame.cols)}
						/>
					);
				})}
				{activeIndex !== undefined && !rank.has(activeIndex) && activeDots && (
					<path className="wm-c is-on" d={dots(activeDots, frame.cols)} />
				)}
			</svg>
			{active && at !== null && (
				<div
					className={`wm-tip${side}${below ? " is-below" : ""}`}
					style={{
						left: `${(x / frame.cols) * 100}%`,
						top: `${((below ? y + 1 : y) / frame.rows) * 100}%`,
					}}
				>
					<strong>{info?.label ?? name(active)}</strong>
					<span>{info?.detail ?? none}</span>
				</div>
			)}
		</div>
	);
}
