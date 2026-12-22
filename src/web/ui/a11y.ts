/**
 * Two helpers for moments a sighted user sees and everyone else would miss:
 * where the focus goes when the pressed control disappears, and what changed.
 */

/**
 * Puts the focus on the page's heading (or the first one in `scope`), so keyboard and
 * screen-reader users go on from there. Call it whenever a press removes its own button,
 * otherwise the focus falls back to the top of the document. It never scrolls.
 * In an effect call it directly; in a click handler wait for the new page first:
 * `requestAnimationFrame(() => focusHeading())`.
 */
export function focusHeading(scope: ParentNode | null = document.getElementById("main")): void {
	const heading = scope?.querySelector<HTMLElement>("h1") ?? scope?.querySelector<HTMLElement>("h2, h3");
	if (!heading) return;
	heading.tabIndex = -1;
	heading.focus({ preventScroll: true });
}

/** The one status line for the whole app. The shell renders it, `announce` fills it. */
export const ANNOUNCER_ID = "announcer";
let timer = 0;

/**
 * Has a screen reader say a short, finished sentence ("Copied."), without moving the focus.
 * Only for news that isn't in a status region of its own; the latest call wins.
 */
export function announce(text: string): void {
	const line = document.getElementById(ANNOUNCER_ID);
	if (!line) return;
	// Emptied first: the same sentence twice in a row would otherwise be read once.
	line.textContent = "";
	window.clearTimeout(timer);
	timer = window.setTimeout(() => {
		line.textContent = text;
	}, 100);
}
