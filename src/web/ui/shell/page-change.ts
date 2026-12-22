/**
 * The page change: the new content rises in, and an artist's portrait flies from its card.
 * Both animate the new page itself. A View Transition would show pictures of the page
 * instead, and the browser drops every click and scroll until those are gone.
 */
import { isLite } from "../fx/motion";

/** Parts that are the same before and after a page change: they stand still. */
const FRAME = ".topbar, .load-bar, .demo-banner, .scroll-hint";
/** The name the clicked artist card gives its picture (components/cards.tsx). */
const FLIGHT = "artist-art";
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

let from: DOMRect | null = null;

/** Before the page changes: remember where the clicked portrait is. */
export function rememberPortrait(toArtist: boolean): void {
	from = null;
	if (!toArtist) return;
	for (const art of document.querySelectorAll<HTMLElement>("#main .card-art"))
		if (art.style.viewTransitionName === FLIGHT) from = art.getBoundingClientRect();
}

/** Everything rises in, except a flying portrait and what it sits in: that would bend its path. */
function rise(part: Element, portrait: Element | null): void {
	if (part === portrait) return;
	if (portrait && part.contains(portrait)) {
		for (const child of part.children) rise(child, portrait);
		return;
	}
	part.animate({ opacity: [0, 1], transform: ["translateY(10px)", "none"] }, { duration: 260, easing: EASE });
}

/** After the new page is in place and scrolled to its start. */
export function enterPage(main: HTMLElement): void {
	const start = from;
	from = null;
	const motion =
		document.documentElement.dataset.motion === "on" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (!motion || isLite() || typeof main.animate !== "function") return;
	const portrait = start && main.querySelector<HTMLElement>(".artist-portrait");
	for (const part of main.children) if (!part.matches(FRAME)) rise(part, portrait);
	if (!start || !portrait) return;
	const end = portrait.getBoundingClientRect();
	if (end.width === 0) return;
	const x = start.left - end.left;
	const y = start.top - end.top;
	portrait.animate(
		{
			transformOrigin: ["0 0", "0 0"],
			transform: [`translate(${x}px, ${y}px) scale(${start.width / end.width})`, "none"],
		},
		{ duration: 300, easing: EASE },
	);
}
