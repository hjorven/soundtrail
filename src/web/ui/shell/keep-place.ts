/**
 * Turning a tablet or phone, or resizing the window, lays the page out anew and can change what
 * scrolls. The line at the top of the page stays where it was all the same.
 */
import { useEffect } from "react";
import { isReturning, pageTop, scrollPage } from "./scroll";

interface Place {
	el: Element;
	/** How far down the element the top of the page was, from 0 to 1. */
	share: number;
}

/** The parts of a page that keep their identity in every layout, from small to large. */
const PARTS = "li, tr, h1, h2, .stat, .notice, .panel, section";
/** Measured this far under the top edge, so the gap between two rows doesn't count. */
const INSET = 12;
/** A page scrolled less than this shows its start, and goes on doing so. */
const AT_TOP = 24;
/** After the last change of size, lists may still be settling into their new columns. */
const SETTLE_MS = 500;

/** The first visible line of the page: under the top bar where it sticks. */
function topLine(main: HTMLElement): number {
	const bar = main.querySelector<HTMLElement>(".topbar");
	const sticks = bar && getComputedStyle(bar).position === "sticky";
	return Math.max(0, main.getBoundingClientRect().top) + (sticks ? bar.offsetHeight : 0) + INSET;
}

function findPlace(main: HTMLElement): Place | null {
	if (pageTop() < AT_TOP) return null;
	const y = topLine(main);
	const box = main.getBoundingClientRect();
	// A little inside the left edge: that is where rows, cards and headings start.
	for (const x of [0.1, 0.3, 0.5]) {
		const hit = document.elementFromPoint(box.left + box.width * x, y);
		if (!hit || hit === main || !main.contains(hit)) continue;
		const el = hit.closest(PARTS) ?? hit;
		if (!main.contains(el) || el === main) continue;
		const r = el.getBoundingClientRect();
		if (r.height > 0) return { el, share: (y - r.top) / r.height };
	}
	return null;
}

export function useKeepPlace(): void {
	useEffect(() => {
		let place: Place | null = null;
		let width = innerWidth;
		let reading = 0;
		let frame = 0;
		let until = 0;
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const read = () => {
			const main = document.getElementById("main");
			place = main && findPlace(main);
		};
		const onScroll = () => {
			clearTimeout(reading);
			// While the place is being held, the scrolling is ours.
			if (!frame) reading = window.setTimeout(read, 100);
		};
		const hold = () => {
			const main = document.getElementById("main");
			if (!main || !place?.el.isConnected || isReturning()) return stop();
			const r = place.el.getBoundingClientRect();
			const off = r.top + r.height * place.share - topLine(main);
			if (r.height > 0 && Math.abs(off) > 1) scrollPage(pageTop() + off);
			if (performance.now() < until) frame = requestAnimationFrame(hold);
			else stop();
		};
		const onResize = () => {
			// Only the height: a phone's address bar or keyboard comes and goes.
			if (innerWidth === width) return;
			width = innerWidth;
			clearTimeout(reading);
			until = performance.now() + SETTLE_MS;
			if (!frame) hold();
		};
		// From the first touch on, the scrolling is yours again.
		const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
		for (const name of inputs) window.addEventListener(name, stop, { capture: true, passive: true });
		window.addEventListener("scroll", onScroll, { capture: true, passive: true });
		window.addEventListener("resize", onResize);
		return () => {
			clearTimeout(reading);
			stop();
			for (const name of inputs) window.removeEventListener(name, stop, true);
			window.removeEventListener("scroll", onScroll, true);
			window.removeEventListener("resize", onResize);
		};
	}, []);
}
