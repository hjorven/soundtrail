/**
 * Keeps what you are looking at in place while another period fills the page. Sentences, tiles and
 * lists above it come in one after the other and with other heights; browsers make up for only a
 * part of that, and Safari for none of it.
 */
import { useLayoutEffect, useRef } from "react";
import { pageTop, scrollPage } from "./shell/scroll";

/** The parts of Home that can be held, in the order of the page. */
const PARTS = ".hero, .stat, .content > .panel, .content > .loaded > .panel, .content .shelf";
const INPUTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
/** Answers that take longer than this no longer belong to the press. */
const HOLD_MS = 4000;
/** This close to the top you see the page from its start, and it stays there. */
const AT_TOP = 24;

interface Mark {
	el: Element;
	top: number;
}

/** Every part that begins inside the visible page, from the top. */
function inView(): Mark[] {
	if (pageTop() < AT_TOP) return [];
	const from = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
	return [...document.querySelectorAll(`#main :is(${PARTS})`)]
		.map((el) => ({ el, top: el.getBoundingClientRect().top }))
		.filter((m) => m.top >= from && m.top < window.innerHeight);
}

/** Call it in the page that changes with `key`. Any input ends the hold: from then on the scrolling is yours. */
export function useKeepPlace(key: string): void {
	const shown = useRef(key);
	const marks = useRef<Mark[]>([]);
	// While rendering, the page still shows the old period: afterwards it is too late to ask.
	if (shown.current !== key) {
		shown.current = key;
		marks.current = inView();
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: another period is the event
	useLayoutEffect(() => {
		if (!marks.current.length) return;
		const until = performance.now() + HOLD_MS;
		let frame = 0;
		const stop = () => {
			cancelAnimationFrame(frame);
			for (const name of INPUTS) window.removeEventListener(name, stop, true);
		};
		const step = () => {
			// A tile that this period doesn't have can't be held; the next part can.
			const mark = marks.current.find((m) => m.el.isConnected);
			const off = mark ? mark.el.getBoundingClientRect().top - mark.top : 0;
			if (Math.abs(off) >= 1) scrollPage(pageTop() + off);
			if (!mark || performance.now() > until) return stop();
			frame = requestAnimationFrame(step);
		};
		for (const name of INPUTS) window.addEventListener(name, stop, { capture: true, passive: true });
		step();
		return stop;
	}, [key]);
}
