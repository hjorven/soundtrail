/**
 * The page change: the new content rises in, and the picture of what was clicked flies from its
 * card or row into the page, and on the way back home to its place in the list.
 * Both animate the new page itself. A View Transition would show pictures of the page
 * instead, and the browser drops every click and scroll until those are gone.
 */
import type { Tone } from "../../brand";
import { isLite } from "../fx/motion";

/** Parts that are the same before and after a page change: they stand still. */
const FRAME = ".topbar, .load-bar, .demo-banner, .scroll-hint";
/** These too, but only if they were there on the page before: Sources and Settings have no time ruler. */
const KEPT = ".ruler, .status-line";
/** The large picture of an artist, album or song page. */
const PORTRAIT = ".artist-portrait";
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

let from: DOMRect | null = null;
let picture: string | undefined;
let tone: Tone | undefined;
/** The parts of the page before. */
let before = new Set<Element>();

/** The picture that belongs to a link. Only links marked with `data-fly` show their own page's picture. */
const artOf = (link: Element | undefined): Element | null =>
	link?.matches("[data-fly]")
		? (link.querySelector(".art") ?? link.closest("li")?.querySelector(".art") ?? null)
		: null;

/** Where an element is, unless none of it can be seen. */
function placeOnScreen(el: Element | null | undefined): DOMRect | null {
	const r = el?.getBoundingClientRect();
	return r && r.width > 0 && r.bottom > 0 && r.top < innerHeight ? r : null;
}

/** Before the page changes: remember where the picture of the clicked link is or, going back, the large one. */
export function rememberPicture(link: Element | undefined): void {
	const art = link ? artOf(link) : document.querySelector(`#main ${PORTRAIT}`);
	from = placeOnScreen(art);
	before = new Set(document.getElementById("main")?.children);
	const img = link && (art instanceof HTMLImageElement ? art : art?.querySelector("img"));
	picture = img?.complete && img.naturalWidth > 0 ? img.src : undefined;
	const tile = link && art?.matches(".is-empty") ? (art as HTMLElement).style : undefined;
	tone = tile && ({ bg: tile.background, ink: tile.color } as Tone);
}

/** The picture the opening page was clicked with: shown until its own is there. */
export const clickedPicture = (): string | undefined => picture;
/** The colour of the tile it was clicked with: a list shifts colours so that neighbours differ. */
export const clickedTone = (): Tone | undefined => tone;

/** Everything rises in, except a flying portrait and what it sits in: that would bend its path. */
function rise(part: Element, portrait: Element | null): void {
	if (part === portrait) return;
	if (portrait && part.contains(portrait)) {
		for (const child of part.children) rise(child, portrait);
		return;
	}
	part.animate({ opacity: [0, 1], transform: ["translateY(10px)", "none"] }, { duration: 260, easing: EASE });
}

/** After the new page is in place and scrolled to where it belongs. `link`: going back, the one that was opened there. */
export function enterPage(main: HTMLElement, link?: Element): void {
	const start = from;
	from = null;
	const motion =
		document.documentElement.dataset.motion === "on" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (!motion || isLite() || typeof main.animate !== "function") return;
	const home = start && placeOnScreen(artOf(link)) ? artOf(link) : null;
	const portrait = home ? null : start && main.querySelector(PORTRAIT);
	for (const part of main.children) {
		const stays = part.matches(FRAME) || (part.matches(KEPT) && before.has(part));
		// Around a picture on its way home the list is simply there, as it was left.
		if (!stays && !(home && part.contains(home))) rise(part, portrait);
	}
	before.clear();
	const flying = home ?? portrait;
	const end = placeOnScreen(flying);
	if (!start || !flying || !end) return;
	const scale = start.width / end.width;
	flying.animate(
		{
			transformOrigin: ["0 0", "0 0"],
			transform: [`translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${scale})`, "none"],
			// Over its neighbours while it moves.
			zIndex: [2, 2],
		},
		{ duration: 300, easing: EASE },
	);
}
