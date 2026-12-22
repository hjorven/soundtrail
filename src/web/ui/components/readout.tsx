/**
 * Reading a chart: point at it, draw a finger across it or use the arrow keys, and a ring jumps to the
 * nearest mark with its value above. With the sound on, the same event plucks the bar, so what you see,
 * hear and feel is always one mark.
 *
 * Decisions:
 * - The ring is Paper, not Mint. Mint stays on the chart's own "this one" (the highest bar), and a Paper
 *   ring can be seen on it.
 * - Only a pointer that moved counts. Browsers also report a resting mouse when the page scrolls or a
 *   chart appears under it; nobody pointed at anything then.
 * - A finger reads sideways. Up and down still scrolls the page, and a touch that turns into a scroll
 *   shows and plays nothing. After lifting, the value stays for a moment, so it can be read.
 * - One tab stop per chart, a slider for screen readers: they say each value as the arrows reach it.
 */
import {
	createContext,
	type HTMLAttributes,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { haptic, useMotion } from "../fx/motion";
import { freshStrike, pluck } from "../sound";
import { cutsBetween, slotAt, stepTo } from "./readout-core";

/** The id of the chart's heading, which names the slider. */
export const ChartTitle = createContext<string | undefined>(undefined);

/** How long a value stays after the finger is lifted. */
const LINGER_MS = 2500;
/** Sideways travel that makes a touch a reading instead of a scroll. */
const SLOP = 6;

let lastMouse: { x: number; y: number } | undefined;
let moved = false;
if (typeof window !== "undefined")
	window.addEventListener(
		"pointermove",
		(e) => {
			if (e.pointerType !== "mouse") return;
			moved = lastMouse !== undefined && (e.clientX !== lastMouse.x || e.clientY !== lastMouse.y);
			lastMouse = { x: e.clientX, y: e.clientY };
		},
		{ capture: true, passive: true },
	);

/** In a pointermove handler: whether a mouse really moved, not the page under it. */
export const mouseMoved = (e: { pointerType: string }): boolean => e.pointerType === "mouse" && moved;

const ENTRANCE = ".fx-wait, .fx-in";
/** While a chart is still being drawn it can't be plucked; the value shows all the same. */
export const isEntering = (el: Element): boolean => !!(el.closest(ENTRANCE) ?? el.querySelector(ENTRANCE));

/** The bar swings the way it sounds: short ones slow and wide, tall ones fast and tight. Across its length, like a string. */
function swing(el: Element, height: number, across: "x" | "y"): void {
	if (typeof el.animate !== "function") return;
	const wide = 3 - 1.8 * height;
	const turns = 2 + 3 * height;
	const steps = 32;
	const frames = Array.from({ length: steps + 1 }, (_, k) => {
		const at = k / steps;
		const by = wide * (1 - at) ** 2 * Math.sin(2 * Math.PI * turns * at);
		return { transform: `translate${across.toUpperCase()}(${by.toFixed(2)}px)` };
	});
	el.animate(frames, { duration: 640 - 240 * height });
}

interface Options {
	/** Names the slider where the component that reads stands outside its ChartFigure. */
	label?: string;
	count: number;
	/** The mark the reading starts from: the highest one, else the latest. */
	rest: number;
	/** The one in Mint, -1 = none: it sounds fuller, and a phone ticks. */
	top: number;
	/** The value in words. */
	tip: (i: number) => string;
	/** 0..1, the share of the highest; 0 has no bar and no note. */
	height: (i: number) => number;
	/** The mark under a point on the screen. */
	at: (el: HTMLElement, x: number, y: number, now: number | null) => number;
	/** Where on the screen the value belongs: centred on x, ending above y. */
	anchor: (el: HTMLElement, i: number) => { x: number; y: number } | null;
	/** The bar that swings, and which way. */
	string?: (el: HTMLElement, i: number) => Element | null | undefined;
	across?: "x" | "y";
	/** Marks on top of each other, in a calendar. */
	column?: number;
	/** Where a key leads from mark i, null if it isn't a key of the chart; instead of one mark after the other. */
	step?: (key: string, i: number) => number | null;
	/** Whether a finger drawn sideways scrolls this chart; then only a tap reads. */
	scrolls?: (el: HTMLElement) => boolean;
	/** Before a key moves on: bring that mark into view. */
	reveal?: (el: HTMLElement, i: number) => void;
}

interface Readout {
	/** The mark being read, or null. */
	index: number | null;
	ref: React.RefObject<HTMLDivElement>;
	/** For the element that is pointed at and focused. */
	bind: HTMLAttributes<HTMLDivElement>;
	/** The value; put it inside the nearest positioned parent. */
	value: ReactNode;
}

export function useReadout(o: Options): Readout {
	const ref = useRef<HTMLDivElement>(null);
	const [read, setRead] = useState<number | null>(null);
	// What is on screen right now; several events can come before React draws again.
	const now = useRef<number | null>(null);
	const touch = useRef<{ x: number; y: number; reading: boolean } | null>(null);
	const linger = useRef(0);
	const motion = useMotion();
	const title = useContext(ChartTitle);
	const id = useId();
	useEffect(() => () => clearTimeout(linger.current), []);

	const index = read !== null && read < o.count ? read : null;
	const rest = Math.max(0, Math.min(o.count - 1, o.rest));

	const show = (i: number | null) => {
		clearTimeout(linger.current);
		now.current = i;
		setRead(i);
	};
	const answer = (i: number, finger: boolean) => {
		const el = ref.current;
		const height = o.height(i);
		if (!el || height <= 0 || isEntering(el)) return;
		if (!freshStrike(`${id}${i}`)) return;
		const bar = o.string?.(el, i);
		if (bar && motion) swing(bar, height, o.across ?? "x");
		pluck(height, i === o.top);
		if (finger && i === o.top) haptic();
	};
	const point = (e: React.PointerEvent, finger: boolean) => {
		const el = ref.current;
		if (!el) return;
		const i = o.at(el, e.clientX, e.clientY, now.current);
		clearTimeout(linger.current);
		if (i === now.current) return;
		show(i);
		answer(i, finger);
	};

	const bind: HTMLAttributes<HTMLDivElement> = {
		role: "slider",
		tabIndex: 0,
		"aria-labelledby": title,
		"aria-label": title ? undefined : o.label,
		"aria-valuemin": 1,
		"aria-valuemax": o.count,
		"aria-valuenow": (index ?? rest) + 1,
		"aria-valuetext": o.tip(index ?? rest),
		onPointerDown: (e) => {
			if (e.pointerType !== "mouse") touch.current = { x: e.clientX, y: e.clientY, reading: false };
		},
		onPointerMove: (e) => {
			if (e.pointerType === "mouse") {
				if (mouseMoved(e)) point(e, false);
				return;
			}
			const from = touch.current;
			if (!from || o.scrolls?.(e.currentTarget)) return;
			const dx = Math.abs(e.clientX - from.x);
			if (!from.reading && (dx < SLOP || dx <= Math.abs(e.clientY - from.y))) return;
			from.reading = true;
			point(e, true);
		},
		onPointerUp: (e) => {
			if (e.pointerType === "mouse" || !touch.current) return;
			touch.current = null;
			point(e, true);
			linger.current = window.setTimeout(() => show(null), LINGER_MS);
		},
		onPointerCancel: () => {
			touch.current = null;
			show(null);
		},
		onPointerLeave: (e) => {
			if (e.pointerType === "mouse") show(null);
		},
		// The page moves away under a resting mouse.
		onWheel: () => show(null),
		onFocus: (e) => {
			if (e.target !== e.currentTarget || !e.target.matches(":focus-visible")) return;
			o.reveal?.(e.currentTarget, rest);
			show(rest);
		},
		onBlur: () => show(null),
		onKeyDown: (e) => {
			if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
			if (e.key === "Escape" && now.current !== null) {
				e.preventDefault();
				show(null);
				return;
			}
			const from = now.current ?? rest;
			const to = o.step ? o.step(e.key, from) : stepTo(e.key, from, o.count, o.column);
			if (to === null) return;
			e.preventDefault();
			if (to === now.current) return;
			o.reveal?.(e.currentTarget, to);
			show(to);
			answer(to, false);
		},
	};
	return {
		index,
		ref,
		bind,
		value: index === null ? null : <Value text={o.tip(index)} at={() => ref.current && o.anchor(ref.current, index)} />,
	};
}

/** The value over its mark, kept inside the chart. */
function Value({ text, at }: { text: string; at: () => { x: number; y: number } | null }) {
	const ref = useRef<HTMLDivElement>(null);
	// After every render: the mark, the words and the width can all have changed.
	useLayoutEffect(() => {
		const el = ref.current;
		const box = el?.offsetParent?.getBoundingClientRect();
		const to = at();
		if (!el || !box || !to) return;
		const left = Math.max(0, Math.min(box.width - el.offsetWidth, to.x - box.left - el.offsetWidth / 2));
		el.style.left = `${Math.round(left)}px`;
		el.style.top = `${Math.round(to.y - box.top - el.offsetHeight)}px`;
	});
	return (
		<div ref={ref} className="read-value" aria-hidden="true">
			{text}
		</div>
	);
}

/** The borders between elements, along one axis of the screen. */
export function cutsOf(els: Iterable<Element>, axis: "x" | "y"): number[] {
	return cutsBetween(
		Array.from(els, (el) => {
			const r = el.getBoundingClientRect();
			return axis === "x" ? ([r.left, r.right] as const) : ([r.top, r.bottom] as const);
		}),
	);
}

/** Reading lying bars, one per row: the ring sits on the free end of the bar. */
export function useRowReadout({
	row,
	track,
	bar,
	end,
	...o
}: Pick<Options, "label" | "count" | "rest" | "top" | "tip" | "height"> & {
	/** Selectors of a row, of the space its bar lies in, and of the bar. */
	row: string;
	track: string;
	bar: string;
	/** Where the bar ends, 0..1 of its space. */
	end: (i: number) => number;
}): Readout {
	return useReadout({
		...o,
		at: (el, _x, y, now) => slotAt(y, cutsOf(el.querySelectorAll(row), "y"), now),
		anchor: (el, i) => {
			const r = el.querySelectorAll(track)[i]?.getBoundingClientRect();
			return r ? { x: r.left + r.width * end(i), y: r.top - 8 } : null;
		},
		string: (el, i) => el.querySelectorAll(bar)[i],
		across: "y",
	});
}
