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
 *   plays is Mint ("this one"), none when two share the lead. Hover lifts a country to Mist, as on a bar.
 * - The page says which part of the world to show (map-camera.ts); the map
 *   goes there in 0.65 s, or at once with motion off or on a weak device.
 * - A country smaller than a dot in the current frame gets a dot when you
 *   played from it: Malta always, Belgium when the frame is the world.
 *   Dots have a size in pixels and catch the pointer a little way around.
 * - A journey is drawn as the logo's trail: a dot per country in the order
 *   of the list, small dots between them, starting at home. It shows the
 *   order, not the route.
 * - It is a picture of the table and the list beside it, so it is hidden
 *   from screen readers; hover or tap a country for its name and share.
 */
import { type CSSProperties, memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { mouseMoved } from "./components/readout";
import { useLite, useMotion } from "./fx/motion";
import { ASPECT, between, dotOrder, type Frame, inFrame, needsDot, onMap, pointOf, waypoints } from "./map-camera";
import { COUNTRIES } from "./world-map-data";

export interface MapCountry {
	code: string;
	plays: number;
	/** Shown in the hover card: the country's name. */
	label: string;
	/** Shown in the hover card under the name: the share, the plays. */
	detail: string;
}

export interface MapTrip {
	/** Another id is another trip: it draws itself again. */
	id: number;
	/** Home first, then the countries in the order they first appeared. */
	codes: string[];
}

const ALL = Object.keys(COUNTRIES);
/** The map's width in the full layout, until it is measured. */
const USUAL_WIDTH = 656;
const CAMERA_MS = 650;
/** How far around a dot it still counts as pointed at, in pixels. */
const REACH = { mouse: 9, touch: 20 };

const same = (a: Frame, b: Frame) => a.x === b.x && a.y === b.y && a.w === b.w;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** The frame to draw now, on its way to `target`, and whether it is still moving. */
function useCamera(target: Frame): [Frame, boolean] {
	const light = useLite();
	const smooth = useMotion() && !light;
	const [view, setView] = useState(target);
	const now = useRef(view);
	useLayoutEffect(() => {
		const put = (f: Frame) => {
			now.current = f;
			setView(f);
		};
		const from = now.current;
		if (!smooth || same(from, target)) return put(target);
		const start = performance.now();
		const step = (time: number) => {
			// By the clock, not by frames: a slow device sees fewer pictures, not a longer way.
			const t = Math.max(0, (time - start) / CAMERA_MS);
			put(t >= 1 ? target : between(from, target, ease(t)));
			if (t < 1) raf = requestAnimationFrame(step);
		};
		let raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(raf);
	}, [target, smooth]);
	return [view, !same(view, target)];
}

const look = (code: string, rank: Map<string, number>, top: string | null, lifted: string | null) => {
	const i = rank.get(code);
	return {
		className: `wm-c${i !== undefined ? " is-played" : ""}${code === top ? " is-top" : ""}${code === lifted ? " is-on" : ""}`,
		style: { "--i": Math.min(i ?? 0, 12) } as CSSProperties,
	};
};

/** Apart from the rest, so the moving map only moves them. */
const Shapes = memo(function Shapes({
	rank,
	top,
	lifted,
}: {
	rank: Map<string, number>;
	top: string | null;
	lifted: string | null;
}) {
	// Played countries drawn last, so their borders are whole.
	const order = [...ALL.filter((c) => !rank.has(c)), ...[...rank.keys()].reverse()];
	return order.map(
		(code) =>
			COUNTRIES[code][0] && (
				<path key={code} data-code={code} {...look(code, rank, top, lifted)} d={COUNTRIES[code][0]} />
			),
	);
});

export function WorldMap({
	countries,
	top,
	name,
	none,
	frame,
	width,
	trip,
	lifted,
	onHover,
	onPick,
}: {
	/** Most plays first. */
	countries: MapCountry[];
	/** The one in Mint, null when none leads alone. */
	top: string | null;
	/** A country's name, for land you didn't play from. */
	name: (code: string) => string;
	/** The line under such a name. */
	none: string;
	/** The part of the world to show. Keep the object while it stays the same. */
	frame: Frame;
	/** The map's width in pixels, 0 until it is known. */
	width: number;
	trip: MapTrip | null;
	/** The lifted country, shared with the list beside the map. */
	lifted: string | null;
	/** The mouse is over this country, or over none. */
	onHover: (code: string | null) => void;
	/** A click or tap on this country, or on the sea. */
	onPick: (code: string | null) => void;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const touch = useRef(false);
	// Where the pointer is, in map units, so the card follows it inside a big country.
	const [pointer, setPointer] = useState<{ code: string; x: number; y: number } | null>(null);
	const [view, moving] = useCamera(frame);
	const [shownFrame, setShownFrame] = useState(frame);
	if (shownFrame !== frame) {
		// The map moves away from under the pointer.
		setShownFrame(frame);
		setPointer(null);
	}

	const rank = useMemo(
		() => new Map(countries.filter((c) => c.plays > 0 && onMap(c.code)).map((c, i) => [c.code, i])),
		[countries],
	);
	const px = width || USUAL_WIDTH;
	const dotPx = Math.max(4.5, Math.min(6, px / 110));
	// Decided for the frame it goes to, so dots don't come and go on the way.
	const dots = useMemo(() => {
		const codes = [...rank.keys()];
		return dotOrder(
			codes.filter((code) => needsDot(code, frame, px, dotPx * 2)),
			codes[0],
		);
	}, [rank, frame, px, dotPx]);
	const way = useMemo(() => {
		if (!trip) return null;
		const stops = trip.codes.map(pointOf);
		const small = waypoints(stops, (9 * frame.w) / px);
		const all = small.length + stops.length;
		// One count along the whole way: a stop comes after the small dots that lead to it.
		return {
			small: small.map((p, i) => ({ ...p, at: (i + p.leg) / all })),
			stops: stops.map((p, i) => ({ ...p, at: (i + small.filter((s) => s.leg <= i).length) / all })),
		};
	}, [trip, frame, px]);

	/** One screen pixel in map units, now. */
	const unit = view.w / px;
	const at = lifted && pointer?.code === lifted ? pointer : lifted && onMap(lifted) ? pointOf(lifted) : null;
	const card = lifted && at && !moving && inFrame(view, at) ? at : null;
	const info = card ? countries.find((c) => c.code === lifted) : undefined;

	/** The country under the pointer: a dot close by, else the land itself. */
	const under = (e: React.MouseEvent, reach: number): { code: string; x: number; y: number } | null => {
		const box = ref.current?.getBoundingClientRect();
		if (!box || box.width === 0) return null;
		const x = view.x + ((e.clientX - box.left) / box.width) * view.w;
		const y = view.y + ((e.clientY - box.top) / box.height) * view.h;
		let best = reach * (view.w / box.width);
		let code: string | null = null;
		for (const dot of dots) {
			const p = pointOf(dot);
			const d = Math.hypot(p.x - x, p.y - y);
			// "<=": of two on the same spot, the one on top.
			if (d <= best) [best, code] = [d, dot];
		}
		if (code) return { code, ...pointOf(code) };
		const land = (e.target as Element).getAttribute("data-code");
		return land ? { code: land, x, y } : null;
	};

	const left = card ? (card.x - view.x) / view.w : 0;
	const down = card ? (card.y - view.y) / view.h : 0;
	const side = left < 0.2 ? " is-left" : left > 0.8 ? " is-right" : "";
	return (
		<div
			ref={ref}
			className="wm"
			style={{ aspectRatio: ASPECT }}
			onPointerLeave={(e) => {
				if (e.pointerType !== "mouse") return;
				setPointer(null);
				onHover(null);
			}}
		>
			<svg
				className="wm-svg"
				viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
				aria-hidden="true"
				onPointerDown={(e) => {
					touch.current = e.pointerType !== "mouse";
				}}
				onPointerMove={(e) => {
					if (!mouseMoved(e) || moving) return;
					const hit = under(e, REACH.mouse);
					setPointer(hit);
					if ((hit?.code ?? null) !== lifted) onHover(hit?.code ?? null);
				}}
				// A click, not a press: a finger that scrolls the page over the map picks nothing.
				onClick={(e) => {
					if (moving) return;
					const hit = under(e, touch.current ? REACH.touch : REACH.mouse);
					setPointer(hit);
					onPick(hit?.code ?? null);
				}}
			>
				{/* Thin borders whatever the frame: under a pixel at the map's usual width. */}
				<g transform="scale(0.1)" strokeWidth={view.w / 80}>
					<Shapes rank={rank} top={top} lifted={lifted} />
				</g>
				{dots.map((code) => (
					<circle
						key={code}
						data-code={code}
						{...look(code, rank, top, lifted)}
						cx={pointOf(code).x}
						cy={pointOf(code).y}
						r={dotPx * unit}
						strokeWidth={unit}
					/>
				))}
				{way && trip && (
					<g key={trip.id} className="wm-trip" strokeWidth={1.5 * unit}>
						{way.small.map((p) => (
							<circle key={`${p.x} ${p.y}`} cx={p.x} cy={p.y} r={2 * unit} style={{ "--at": p.at } as CSSProperties} />
						))}
						{way.stops.map((p, i) => (
							<circle
								key={trip.codes[i]}
								className="is-stop"
								cx={p.x}
								cy={p.y}
								r={5.5 * unit}
								style={{ "--at": p.at } as CSSProperties}
							/>
						))}
					</g>
				)}
			</svg>
			{card && lifted && (
				<div
					className={`wm-tip${side}${down < 0.3 ? " is-below" : ""}`}
					style={{ left: `${left * 100}%`, top: `${down * 100}%` }}
				>
					<strong>{info?.label ?? name(lifted)}</strong>
					<span>{info?.detail ?? none}</span>
				</div>
			)}
		</div>
	);
}
