/**
 * The countries of the Data trail on a map: every country as a flat shape
 * (world-map-data.ts, from Natural Earth).
 *
 * Decisions:
 * - A flat map in the app's colours, not a street map: no roads, no names,
 *   no tiles to fetch from anyone. Countries are separated by a thin line
 *   in the panel colour, as bars are separated by their gap.
 * - The colours of every other chart: land you never played from is a
 *   quiet Raised, countries you did are the bar grey, the one with most
 *   plays is Mint ("this one"). Hover lifts a country to Mist, as on a bar.
 * - The map frames the main land of the countries you played from, with
 *   room around them, so a year in Europe isn't a speck on a globe.
 *   France frames Paris, not French Guiana.
 * - Countries too small to see (Monaco, Malta, Singapore) get a dot when
 *   you played from them, so they can be found and pointed at.
 * - It is a picture of the table and the list beside it, so it is hidden
 *   from screen readers; hover or tap a country for its name and share.
 */
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { COUNTRIES, MAP_HEIGHT, MAP_WIDTH } from "./world-map-data";

export interface MapCountry {
	code: string;
	plays: number;
	/** Shown in the hover card: the country's name. */
	label: string;
	/** Shown in the hover card under the name: the share, the plays. */
	detail: string;
}

/** Width over height of the map's frame. */
const ASPECT = 1.9;
/** The narrowest frame, in degrees: about the width of Europe. */
const MIN_SPAN = 40;
const ALL = Object.keys(COUNTRIES);

interface Frame {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** The part of the world that holds the main land of every country played from, with a margin. */
function frameFor(codes: string[]): Frame {
	let x0 = Number.POSITIVE_INFINITY;
	let y0 = Number.POSITIVE_INFINITY;
	let x1 = Number.NEGATIVE_INFINITY;
	let y1 = Number.NEGATIVE_INFINITY;
	for (const code of codes) {
		const c = COUNTRIES[code];
		if (!c) continue;
		x0 = Math.min(x0, c[3]);
		y0 = Math.min(y0, c[4]);
		x1 = Math.max(x1, c[5]);
		y1 = Math.max(y1, c[6]);
	}
	if (x1 < x0) {
		x0 = 0;
		y0 = 0;
		x1 = MAP_WIDTH;
		y1 = MAP_HEIGHT;
	}
	// A margin of a fifth on each side, then the frame's shape.
	let w = Math.max(MIN_SPAN, (x1 - x0) * 1.4);
	let h = (y1 - y0) * 1.4;
	if (w / h > ASPECT) h = w / ASPECT;
	else w = h * ASPECT;
	w = Math.min(w, MAP_WIDTH);
	h = Math.min(h, MAP_HEIGHT);
	const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
	return {
		x: clamp((x0 + x1) / 2 - w / 2, 0, MAP_WIDTH - w),
		y: clamp((y0 + y1) / 2 - h / 2, 0, MAP_HEIGHT - h),
		w,
		h,
	};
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
	const ref = useRef<HTMLDivElement>(null);
	// Where the pointer is, in map units, so the card follows it inside a big country.
	const [pointer, setPointer] = useState<{ code: string; x: number; y: number } | null>(null);

	const { frame, rank } = useMemo(() => {
		const played = countries.filter((c) => c.plays > 0 && COUNTRIES[c.code]);
		const rank = new Map(played.map((c, i) => [c.code, i]));
		return { frame: frameFor(played.map((c) => c.code)), rank };
	}, [countries]);

	const info = active ? countries.find((c) => c.code === active) : undefined;
	const shape = active ? COUNTRIES[active] : undefined;
	const at = active && pointer?.code === active ? pointer : shape ? { x: shape[1], y: shape[2] } : null;
	// Thin borders whatever the frame: under a pixel at the map's usual width.
	const line = frame.w / 800;
	const dot = frame.w / 110;

	const toMap = (e: React.PointerEvent): { x: number; y: number } | null => {
		const box = ref.current?.getBoundingClientRect();
		if (!box || box.width === 0) return null;
		return {
			x: frame.x + ((e.clientX - box.left) / box.width) * frame.w,
			y: frame.y + ((e.clientY - box.top) / box.height) * frame.h,
		};
	};
	const over = (code: string, e: React.PointerEvent) => {
		const p = toMap(e);
		if (p) setPointer({ code, ...p });
		if (code !== active) onActive(code);
	};
	const leave = (e: React.PointerEvent) => {
		if (e.pointerType !== "mouse") return;
		setPointer(null);
		onActive(null);
	};

	const cls = (code: string) => {
		const i = rank.get(code);
		return `wm-c${i !== undefined ? " is-played" : ""}${i === 0 ? " is-top" : ""}${code === active ? " is-on" : ""}`;
	};
	// Played countries drawn last, so their borders are whole.
	const order = [...ALL.filter((c) => !rank.has(c)), ...[...rank.keys()].reverse()];
	const x = at ? (at.x - frame.x) / frame.w : 0;
	const y = at ? (at.y - frame.y) / frame.h : 0;
	const below = y < 0.3;
	const side = x < 0.2 ? " is-left" : x > 0.8 ? " is-right" : "";
	return (
		<div ref={ref} className="wm" style={{ aspectRatio: `${frame.w} / ${frame.h}` }} onPointerLeave={leave}>
			<svg
				className="wm-svg"
				viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`}
				aria-hidden="true"
				onPointerDown={(e) => {
					// A tap on the sea puts the card away.
					if (e.target === e.currentTarget) {
						setPointer(null);
						onActive(null);
					}
				}}
			>
				<g transform="scale(0.1)" strokeWidth={line * 10}>
					{order.map((code) => (
						<path
							key={code}
							className={cls(code)}
							style={{ "--i": Math.min(rank.get(code) ?? 0, 12) } as CSSProperties}
							d={COUNTRIES[code][0]}
							onPointerMove={(e) => over(code, e)}
							onPointerDown={(e) => over(code, e)}
						/>
					))}
				</g>
				{[...rank.keys()]
					.filter((code) => COUNTRIES[code][7] === 1)
					.map((code) => (
						<circle
							key={code}
							className={cls(code)}
							cx={COUNTRIES[code][1]}
							cy={COUNTRIES[code][2]}
							r={dot}
							strokeWidth={line}
							onPointerMove={(e) => over(code, e)}
							onPointerDown={(e) => over(code, e)}
						/>
					))}
			</svg>
			{active && at && (
				<div className={`wm-tip${side}${below ? " is-below" : ""}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
					<strong>{info?.label ?? name(active)}</strong>
					<span>{info?.detail ?? none}</span>
				</div>
			)}
		</div>
	);
}
