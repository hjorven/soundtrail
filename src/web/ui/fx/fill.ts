/**
 * The end of a wait: the shapes that stood in for the data take their colours one after another,
 * from the first one on. Once, and only for what is on the screen.
 */
import { type RefObject, useLayoutEffect, useRef } from "react";

/** A placeholder seen for less than this was no wait: then the data is simply there. */
const SEEN_MS = 150;
/** Between one shape and the next. More shapes than MOST come in together with the last. */
const STEP_MS = 30;
const MOST = 24;

export function useFill(waiting: boolean, box: RefObject<HTMLElement>): void {
	const since = useRef<number>();
	if (waiting) since.current ??= performance.now();
	useLayoutEffect(() => {
		if (waiting || since.current === undefined) return;
		const seen = performance.now() - since.current;
		since.current = undefined;
		if (seen < SEEN_MS || !box.current || typeof box.current.animate !== "function") return;
		if (document.documentElement.dataset.motion !== "on") return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		let i = 0;
		for (const el of box.current.querySelectorAll<HTMLElement>(".art, .genre-tile")) {
			const { top, bottom } = el.getBoundingClientRect();
			if (bottom < 0) continue;
			if (top > window.innerHeight) break;
			// Only the opacity: entrances and moves of the same elements go on undisturbed.
			el.animate([{ opacity: 0.12 }, { opacity: 1 }], {
				duration: 240,
				delay: Math.min(i++, MOST) * STEP_MS,
				easing: "ease-out",
				fill: "backwards",
			});
		}
	}, [waiting, box]);
}
