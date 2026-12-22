/** The scroll position of the page: the main panel scrolls beside the sidebar or rail, the window on phones. */

const panel = () => document.getElementById("main");

export const pageTop = (): number => Math.round(Math.max(panel()?.scrollTop ?? 0, window.scrollY));

export function scrollPage(top: number, smooth = false): void {
	const glide =
		smooth &&
		document.documentElement.dataset.motion === "on" &&
		!matchMedia("(prefers-reduced-motion: reduce)").matches;
	const to: ScrollToOptions = { top, behavior: glide ? "smooth" : "instant" };
	panel()?.scrollTo(to);
	window.scrollTo(to);
}

/** What the tab bar covers at the bottom. 0 beside the rail, and on a phone held sideways, where it stands at the left. */
export function tabBarHeight(): number {
	const bar = document.querySelector(".bottom-nav")?.getBoundingClientRect();
	return bar && bar.width > bar.height ? bar.height : 0;
}

/** Whether the page is on its way back to where it was left. */
export const isReturning = (): boolean => returning !== null;

/** Where the page is on its way back to, while it is. */
let returning: number | null = null;

/** The position to remember: a page left (or reloaded for an update) before it got back keeps its aim. */
export const placeTop = (): number => returning ?? pageTop();

/** The content counts as settled after this many frames without a change. */
const STILL_FRAMES = 20;
const MAX_WAIT_MS = 6000;

/**
 * Goes back to where a page was left and holds it there while its lists fill in, which can take a
 * moment. Any input ends it at once: from then on the scrolling is yours. `settled` is called when
 * the place is reached and the page has stopped changing.
 */
export function returnTo(top: number, settled: () => void): () => void {
	const started = performance.now();
	let frame = 0;
	let still = 0;
	let height = -1;
	const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
	returning = top;
	const stop = () => {
		returning = null;
		cancelAnimationFrame(frame);
		for (const name of inputs) window.removeEventListener(name, stop, true);
	};
	const step = () => {
		const main = panel();
		const now = Math.max(main?.scrollHeight ?? 0, document.documentElement.scrollHeight);
		const there = Math.abs(pageTop() - top) <= 1;
		if (!there) scrollPage(top);
		still = there && now === height && !main?.querySelector(".skeleton, .shapes") ? still + 1 : 0;
		height = now;
		if (still >= STILL_FRAMES) {
			stop();
			return settled();
		}
		if (performance.now() - started > MAX_WAIT_MS) return stop();
		frame = requestAnimationFrame(step);
	};
	for (const name of inputs) window.addEventListener(name, stop, { capture: true, passive: true });
	step();
	return stop;
}
