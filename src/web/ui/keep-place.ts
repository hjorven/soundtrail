/**
 * Keeps what you are looking at in place while another period fills the page. Sentences, tiles and
 * lists above it come in one after the other and with other heights; browsers make up for only a
 * part of that, and Safari for none of it. A part that comes late waits for a moment when it pushes
 * away nothing you see.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isReturning, pageTop, scrollPage } from "./shell/scroll";

/** The parts of Home that can be held, in the order of the page. */
const PARTS = ".hero, .stat, .content > .panel, .content > .loaded > .panel, .content .shelf";
const INPUTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
/** Answers that take longer than this no longer belong to the press. */
const HOLD_MS = 4000;
/** This close to the top you see the page from its start, and it stays there. */
const AT_TOP = 24;
/** Without a scroll event for this long, the page stands still. */
const STILL_MS = 150;

interface Mark {
	el: Element;
	top: number;
}

const viewTop = () => document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;

/** What is held: the part in the middle of the visible page, else the first one that begins in it. */
function inView(): Mark[] {
	if (pageTop() < AT_TOP) return [];
	const from = viewTop();
	const middle = (from + window.innerHeight) / 2;
	const seen = [...document.querySelectorAll(`#main :is(${PARTS})`)]
		.map((el) => ({ el, box: el.getBoundingClientRect() }))
		.filter(({ box }) => box.bottom > from && box.top < window.innerHeight)
		.map(({ el, box }) => ({ el, top: box.top, over: box.top <= middle && box.bottom >= middle }));
	return [...seen.filter((m) => m.over), ...seen.filter((m) => !m.over && m.top >= from)];
}

/** Holds the first of these that is still there. Any input ends it: from then on the scrolling is yours. */
function hold(marks: Mark[]): (() => void) | undefined {
	if (!marks.length) return;
	const until = performance.now() + HOLD_MS;
	let frame = 0;
	const stop = () => {
		cancelAnimationFrame(frame);
		for (const name of INPUTS) window.removeEventListener(name, stop, true);
	};
	const step = () => {
		// A tile that this period doesn't have can't be held; the next part can.
		const mark = marks.find((m) => m.el.isConnected);
		const off = mark ? mark.el.getBoundingClientRect().top - mark.top : 0;
		if (Math.abs(off) >= 1) scrollPage(pageTop() + off);
		if (!mark || performance.now() > until) return stop();
		frame = requestAnimationFrame(step);
	};
	for (const name of INPUTS) window.addEventListener(name, stop, { capture: true, passive: true });
	step();
	return stop;
}

/** Call it in the page that changes with `key`. */
export function useKeepPlace(key: string): void {
	const shown = useRef(key);
	const marks = useRef<Mark[]>([]);
	// While rendering, the page still shows the old period: afterwards it is too late to ask.
	if (shown.current !== key) {
		shown.current = key;
		marks.current = inView();
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: another period is the event
	useLayoutEffect(() => hold(marks.current), [key]);
}

/**
 * For a part in the middle of the page whose answer can come long after the rest. It has its place
 * at `spot`, an empty element, and may appear once `ready`: at once while that place is out of
 * sight, with what you see held where it is, otherwise as soon as you have scrolled past it or
 * look at another tab.
 */
export function useLateArrival(ready: boolean): { shown: boolean; spot: RefObject<HTMLDivElement> } {
	const spot = useRef<HTMLDivElement>(null);
	// Known from the start (coming back to the page): it is simply there.
	const [shown, setShown] = useState(ready);
	const marks = useRef<Mark[]>([]);
	useEffect(() => {
		if (!ready || shown) return;
		let timer = 0;
		const look = () => {
			const at = spot.current?.getBoundingClientRect().top;
			if (at === undefined) return;
			// On its way back to where it was left, the page had this part above that place.
			const returning = isReturning();
			if (!returning && !document.hidden && at > viewTop() && at < window.innerHeight) return;
			marks.current = returning || at >= window.innerHeight ? [] : inView();
			setShown(true);
		};
		const later = () => {
			clearTimeout(timer);
			timer = window.setTimeout(look, STILL_MS);
		};
		look();
		window.addEventListener("scroll", later, { capture: true, passive: true });
		window.addEventListener("resize", later);
		document.addEventListener("visibilitychange", look);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("scroll", later, true);
			window.removeEventListener("resize", later);
			document.removeEventListener("visibilitychange", look);
		};
	}, [ready, shown]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: its appearing is the event
	useLayoutEffect(() => hold(marks.current), [shown]);
	return { shown, spot };
}
