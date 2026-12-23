/**
 * The address and the history, in one place. Everything a link can say is read and written here:
 * the page, the period, and what a page adds (the year and slide of "Your year", the choices on
 * Share). Pages read `useRoute().params` and change them with `setParams`.
 *
 * - A choice on a page replaces the address, so Back leaves the page instead of undoing choices.
 * - A link to the page that is already open scrolls to its top and adds nothing to the history.
 * - On phones an open sheet holds Back: the first step closes it, the next one leaves the page.
 * - Every history entry has an id in `history.state`. Under it the scroll position and the opened
 *   link are kept, so Back, Forward and a reload return to the same spot.
 */
import { useSyncExternalStore } from "react";
import { isDemoOn, setDemo } from "../../shared/providers/demo/demo-provider";
import { ANY_WINDOW_SOURCES, canShow, freeDays, PERIOD_IDS, type PeriodId } from "../../shared/providers/periods";
import { activeProviderId, PROVIDERS } from "../../shared/providers/registry";
import { getSetting, onSettingChange, setSetting } from "../../shared/settings/registry";
import { haptic } from "./fx/motion";
import { rememberPicture } from "./shell/page-change";
import { NO_PERIOD, PAGES, type Page } from "./shell/routes";
import { placeTop, scrollPage } from "./shell/scroll";
import { openingYear } from "./year-core";

export interface Address {
	page: Page;
	params: URLSearchParams;
	/** False when the address names no page of this app; `page` is Home then. */
	known: boolean;
}

/** Why a link couldn't be followed to the letter (Main says it in one sentence). */
export type LinkNote = { why: "page" } | { why: "period"; period: PeriodId | null } | { why: "year"; year: string };

/** Where a history entry was left. */
export interface Place {
	top: number;
	/** The link that was opened from there; the focus returns to it. */
	link?: string;
	/** Which one, where several links lead there (a song heard twice). */
	nth?: number;
	/** `Route.from` and `Route.steps` of that entry. */
	from?: string;
	steps?: number;
	/** What the page itself wants to find again, see `keepOnLeave`. */
	kept?: unknown;
}

export interface Route {
	page: Page;
	params: URLSearchParams;
	/** The id of the history entry: it changes with every navigation, not with a choice on the page. */
	visit: string;
	/** How far along this tab's history that entry is. */
	at: number;
	/** Set on Back, Forward and a reload: where this entry was left. */
	place: Place | null;
	note: LinkNote | null;
	/** The source the link was checked against: what the note says is missing is missing there. */
	noteSource?: string;
	/** The page this one was opened from, for its way back. Going on from artist to artist keeps it. */
	from?: string;
	/** How many history entries back that page is. */
	steps?: number;
}

/* ---------------- reading and writing an address ---------------- */

/** "#/tracks?period=today" in parts. Capitals and extra slashes are forgiven. */
export function parseAddress(hash: string): Address {
	const text = hash.replace(/^#/, "");
	const cut = text.indexOf("?");
	const path = (cut < 0 ? text : text.slice(0, cut)).replace(/^\/+|\/+$/g, "").toLowerCase();
	const known = Object.hasOwn(PAGES, path);
	const params = new URLSearchParams(cut < 0 ? "" : text.slice(cut + 1));
	const genre = path === "artists" && params.get("genre");
	if (genre) {
		// Where the artists of a genre were before it had a page of its own: saved links go on.
		params.delete("genre");
		params.set("name", genre);
		return { page: "genre", params, known };
	}
	return { page: (known ? path : "") as Page, params, known };
}

export function addressOf(page: Page, params: URLSearchParams): string {
	const query = params.toString();
	return `#/${page}${query ? `?${query}` : ""}`;
}

/** Parameters that make it another page (another artist, song, genre or friend) rather than another look at the same one. */
const CONTENT = ["name", "artist", "id", "t"];

/** Whether a link leads to what is already open: it asks for nothing that isn't there. */
export function isSameView(link: string, here: Pick<Address, "page" | "params">): boolean {
	const to = parseAddress(link);
	if (!to.known || to.page !== here.page) return false;
	to.params.delete("demo");
	for (const [k, v] of to.params) if (here.params.get(k) !== v) return false;
	return CONTENT.every((k) => to.params.get(k) === here.params.get(k));
}

/** The past year a Share link names ("#/share?year=2025"), if this source can answer for it. */
export function shareYear(
	at: Pick<Address, "page" | "params">,
	providerId: string,
	thisYear = new Date().getFullYear(),
): number | null {
	if (at.page !== "share" || !ANY_WINDOW_SOURCES.includes(providerId)) return null;
	const year = Number(at.params.get("year"));
	return Number.isInteger(year) && year > 1990 && year < thisYear ? year : null;
}

/** Sources that can answer for a single day of the past. */
export const DAY_SOURCES: readonly string[] = [...ANY_WINDOW_SOURCES, "listenbrainz"];

/** The past day a memory card is about ("#/share?what=memory&day=2023-12-22"), as its first moment. */
export function shareDay(at: Pick<Address, "page" | "params">, providerId: string, now = new Date()): number | null {
	const day = at.params.get("day");
	const start = at.page === "share" && DAY_SOURCES.includes(providerId) ? freeDays(`${day}..${day}`)?.first : null;
	return start && start.getTime() < new Date(now).setHours(0, 0, 0, 0) ? start.getTime() : null;
}

/** The Share link of a page opens on the card that shows the same thing; `params` are the page's own. */
export function shareLink(from: Page, params?: URLSearchParams, now = new Date()): string {
	if (from === "") return "#/share?what=glance";
	if (from === "year") {
		const thisYear = now.getFullYear();
		const year = Number(params?.get("year")) || openingYear([thisYear, thisYear - 1], now);
		return `#/share?what=glance&${year === thisYear ? "period=this-year" : `year=${year}`}`;
	}
	if (from === "genre") return "#/share?what=genres";
	if (from === "tracks" || from === "albums" || from === "genres") return `#/share?what=${from}`;
	if (from === "track") return "#/share?what=tracks";
	if (from === "album") return "#/share?what=albums";
	return from === "times" ? "#/share?what=numbers" : "#/share";
}

/** What a link asks for, checked against the source: the address to show, the period to use, and what didn't fit. */
export function follow(
	to: Address,
	source: { id: string; periods: readonly string[] },
	thisYear = new Date().getFullYear(),
): { page: Page; params: URLSearchParams; period: PeriodId | null; note: LinkNote | null } {
	const params = new URLSearchParams(to.params);
	const { page } = to;
	// Only a new tab needs it, see start().
	params.delete("demo");
	// Whatever an unknown page's parameters meant, they don't mean it on Home.
	if (!to.known) return { page, params: new URLSearchParams(), period: null, note: { why: "page" } };
	let note: LinkNote | null = null;
	const year = params.get("year");
	if (page === "share" && year !== null) {
		if (shareYear(to, source.id, thisYear) !== null) {
			// The year is the span; a period beside it would say something else.
			params.delete("period");
			return { page, params, period: null, note };
		}
		params.delete("year");
		// The running year has its cards under "This year".
		if (year === String(thisYear) && canShow(source, "this-year")) {
			params.set("period", "this-year");
			return { page, params, period: "this-year", note };
		}
		if (/^\d{4}$/.test(year)) note = { why: "year", year };
	}
	const period = params.get("period");
	if (NO_PERIOD.has(page)) params.delete("period");
	else if (period !== null) {
		if (canShow(source, period)) return { page, params, period: period as PeriodId, note };
		params.delete("period");
		if (period !== "")
			note ??= {
				why: "period",
				period: (PERIOD_IDS as readonly string[]).includes(period) || freeDays(period) ? (period as PeriodId) : null,
			};
	}
	return { page, params, period: null, note };
}

/* ---------------- the open page ---------------- */

const PLACES_KEY = "soundtrail:places";
/** More steps back than this start at the top again. */
const MAX_PLACES = 60;

let route: Route = { page: "", params: new URLSearchParams(), visit: "", at: 0, place: null, note: null };
let places = new Map<string, Place>();
/** The last link clicked on this page. */
let opened: { link: string; nth: number; el: Element } | undefined;
/** Set while a way-back link is followed: the period chosen by now stays. */
let keepPeriod = false;
let started = false;
/** Where the browser is in the history: ahead of `route.at` while the next page loads or a sheet is open. */
let at = 0;
/** The chosen periods as this tab knows them. What is stored can be the choice of another tab. */
let periods: Record<string, string> = {};
/** What the open page wants to find again, asked when it is left. */
let toKeep: (() => unknown) | null = null;
/** Closes the open sheet or menu, while there is one. */
let held: (() => void) | null = null;
/** The code of the next page is on its way; the page before stays until it is there. */
let waiting = false;
let codeOf: (page: Page) => Promise<unknown> | null = () => null;
const subs = new Set<() => void>();

function show(next: Route): void {
	route = next;
	for (const fn of subs) fn();
}

/** Whether a history entry is the one of a sheet. */
const isHeld = (state: unknown) => (state as { held?: boolean } | null)?.held === true;

/** The step out of a sheet's entry is on its way; a second one would leave the page. */
let steppingOut = false;
/** A sheet opened during that step gets its entry afterwards: the step would take a new one away. */
let enterAfter: (() => void) | null = null;

/**
 * Leaves the entry of a sheet that is no longer open, for the entry of the page below it. Otherwise
 * the next Back would seem to do nothing.
 */
function stepOut(): void {
	if (steppingOut) return;
	steppingOut = true;
	history.back();
}

/**
 * Tells the route about an open sheet. It is closed before another page is shown, so the focus is
 * free for that page. With `ownEntry` Back only closes it: the sheet gets a history entry of its
 * own, with the same address. Call the returned function when the sheet has closed another way.
 */
export function sheetOpened(close: () => void, ownEntry: boolean): () => void {
	held = close;
	const enter = () => {
		try {
			history.pushState({ visit: route.visit, at: at + 1, held: true }, "");
			at++;
		} catch {
			// Too many changes for Safari: Back leaves the page, as without a sheet.
		}
	};
	if (ownEntry && steppingOut) enterAfter = enter;
	else if (ownEntry) enter();
	return () => {
		if (held !== close) return;
		held = null;
		enterAfter = null;
		if (isHeld(history.state)) stepOut();
	};
}

/** Closes the open sheet. If it has a history entry, that stays; the caller uses it up. */
function letGo(): void {
	const close = held;
	held = null;
	enterAfter = null;
	close?.();
}

function writeAddress(): void {
	try {
		const url = `${location.pathname}${location.search}${addressOf(route.page, route.params)}`;
		// The entry of a sheet keeps its mark: Forward or a reload can come back to it without the sheet.
		history.replaceState({ visit: route.visit, at, ...(isHeld(history.state) && { held: true }) }, "", url);
	} catch {
		// Safari allows 100 changes in 30 seconds. The page is right all the same, and the next change writes it.
	}
}

function rememberPlace(): void {
	places.delete(route.visit);
	// Left by Forward, the entry keeps the link that was opened from it before.
	const { link, nth } = opened ?? route.place ?? {};
	// Left before it was complete, the page keeps what it was to find.
	const kept = toKeep ? toKeep() : route.place?.kept;
	places.set(route.visit, { top: placeTop(), link, nth, from: route.from, steps: route.steps, kept });
	for (const old of places.keys()) {
		if (places.size <= MAX_PLACES) break;
		places.delete(old);
	}
	try {
		sessionStorage.setItem(PLACES_KEY, JSON.stringify([...places]));
	} catch {
		// private mode without storage: only a reload forgets the place
	}
}

/**
 * A page that can be left in a state no address holds (the turned orbit) says here what to remember.
 * Back, Forward and a reload find it in `Route.place.kept`; it has to survive JSON. Returns the undo.
 */
export function keepOnLeave(what: () => unknown): () => void {
	toKeep = what;
	return () => {
		if (toKeep === what) toKeep = null;
	};
}

/** The places hold the links that were opened, artist names included: deleting the plays drops them too. */
export function forgetPlaces(): void {
	places.clear();
	opened = undefined;
	route.place = null;
	route.from = undefined;
	route.steps = undefined;
	try {
		sessionStorage.removeItem(PLACES_KEY);
	} catch {
		// nothing was kept either
	}
}

function readPlaces(): Map<string, Place> {
	try {
		return new Map(JSON.parse(sessionStorage.getItem(PLACES_KEY) ?? "[]") as [string, Place][]);
	} catch {
		return new Map();
	}
}

/** Where the open page leads back to. Without the period: that one is chosen for all pages. */
function wayBack(to: Page): Pick<Route, "from" | "steps"> {
	// More than one where a page was left before it had loaded.
	const steps = at - route.at;
	if (route.page === "artist" && to === "artist") return { from: route.from, steps: (route.steps ?? 0) + steps };
	const params = new URLSearchParams(route.params);
	params.delete("period");
	return { from: addressOf(route.page, params), steps };
}

/**
 * Follows the way back through the history, so the page is as it was left: at the same spot, with
 * the picture flying home. False when this page wasn't opened from another one.
 */
export function goBack(): boolean {
	if (!route.from || !route.steps) return false;
	keepPeriod = true;
	// A step out of a sheet that is on its way comes first.
	const by = route.at - route.steps - (steppingOut ? at - 1 : at);
	// Back was pressed before and that page is still loading: nothing to add, and go(0) would reload.
	if (by) history.go(by);
	return true;
}

const visitOf = (state: unknown) => (state as { visit?: string } | null)?.visit;
const atOf = (state: unknown) => (state as { at?: number } | null)?.at;

/** `load` gives null for a page that can be shown at once, otherwise its code on the way. */
export function waitForPages(load: (page: Page) => Promise<unknown> | null): void {
	codeOf = load;
}

export const useWaiting = (): boolean => useSyncExternalStore(subscribe, () => waiting);

function setWaiting(on: boolean): void {
	waiting = on;
	for (const fn of subs) fn();
}

/**
 * Holds the page change until the code of the page is there. True while it waits. Whatever the
 * address says by then is opened, and a page whose code can't be fetched says so itself.
 */
function wait(): boolean {
	const code = started ? codeOf(parseAddress(location.hash).page) : null;
	if (!code) return false;
	const go = () => {
		setWaiting(false);
		arrive(true);
	};
	try {
		// Left before it is shown, the entry still knows where it is.
		history.replaceState({ ...history.state, at }, "");
	} catch {
		// Too many changes for Safari: only the way back from here can be off.
	}
	setWaiting(true);
	code.then(go, go);
	return true;
}

const onAddress = () => arrive();

/** The address now names another entry: a link, Back or Forward, or the first page of this tab. */
function arrive(waited = false): void {
	// The browser reports a step twice (popstate, hashchange); an entry that was seen before has an id.
	const known = visitOf(history.state);
	at = atOf(history.state) ?? (started ? at + 1 : 0);
	const stepped = steppingOut;
	if (!isHeld(history.state)) {
		steppingOut = false;
		if (held && !(enterAfter && known === route.visit)) letGo();
	}
	if (started && known === route.visit) {
		// The way back ended here after all. A step out of a sheet can still be followed by it.
		if (!stepped) keepPeriod = false;
		// Forward into the entry of a sheet that was closed.
		if (isHeld(history.state) && !held) stepOut();
		// Back from a sheet: what was chosen in it isn't in the address below it yet.
		else if (location.hash !== addressOf(route.page, route.params) || isHeld(history.state)) writeAddress();
		if (!isHeld(history.state)) {
			enterAfter?.();
			enterAfter = null;
		}
		return;
	}
	if (!waited && wait()) return;
	if (started) rememberPlace();
	const clicked = opened?.el;
	opened = undefined;
	const keep = keepPeriod;
	keepPeriod = false;

	const id = activeProviderId();
	const { page, params, period, note } = follow(parseAddress(location.hash), PROVIDERS[id]);
	// The period is set before the page is shown, so nothing is loaded for the one before. On a
	// reload without a period of your own, the address only holds the one the app had picked.
	const picked = !keep && (started || !known || periods[id] !== undefined);
	if (period && picked && periods[id] !== period) setSetting("periodByProvider", { ...periods, [id]: period });

	if (started) {
		if (page !== route.page) haptic();
		rememberPicture(clicked);
	}
	const place = (known && places.get(known)) || null;
	show({
		page,
		params,
		visit: known ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
		at,
		place,
		...(place ? { from: place.from, steps: place.steps } : started ? wayBack(page) : undefined),
		note,
		noteSource: id,
	});
	writeAddress();
}

/** The links on the page that lead to an address. In a drawing they have `data-href`, see `openFrom`. */
const linksTo = (link: string) =>
	[...document.querySelectorAll<HTMLElement>('#main a[href^="#/"], #main [data-href]')].filter(
		(a) => plainLink(a.getAttribute("href") ?? a.dataset.href ?? "") === link,
	);

/** The link on this page that was opened before you came back. */
export function openedLink({ link, nth = 0 }: Pick<Place, "link" | "nth">): HTMLElement | undefined {
	if (!link) return undefined;
	const all = linksTo(link);
	return all[nth] ?? all[0];
}

const linkAt = (target: EventTarget | null) =>
	(target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#/"]') ?? null;

/** A link's address without the mark for new tabs. */
export function plainLink(href: string): string {
	const { page, params } = parseAddress(href);
	params.delete("demo");
	return addressOf(page, params);
}

/**
 * Sample data lives in one tab only. While it is on, a link carries that along, so "open in new
 * tab" shows the same page and not the connect screen. Done when a link is about to be used.
 */
function markLink(e: Event): void {
	const link = linkAt(e.target);
	const href = link?.getAttribute("href");
	if (!link || !href) return;
	const marked = /[?&]demo=1\b/.test(href);
	if (isDemoOn() && !marked) link.setAttribute("href", `${href}${href.includes("?") ? "&" : "?"}demo=1`);
	else if (!isDemoOn() && marked) link.setAttribute("href", plainLink(href));
}

function onClick(e: MouseEvent): void {
	const link = linkAt(e.target);
	if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
	if (link.target && link.target !== "_self") return;
	const href = link.getAttribute("href") ?? "";
	if (held) {
		e.preventDefault();
		navigate(href);
	} else if (isSameView(href, route)) {
		e.preventDefault();
		scrollPage(0, true);
	} else rememberLink(link, href);
}

/** Remembers which link is followed, for the way back to it. */
function rememberLink(link: HTMLElement | SVGElement, href: string): void {
	const to = plainLink(href);
	opened = { link: to, nth: Math.max(0, (linksTo(to) as Element[]).indexOf(link)), el: link };
}

/** Follows a link that is part of a drawing and no `<a>`: an element with `data-href`. */
export function openFrom(el: HTMLElement | SVGElement): void {
	const { href } = el.dataset;
	if (!href) return;
	rememberLink(el, href);
	navigate(href);
}

/** Reads the first address. Runs before the first render, which then already has the right page, period and source. */
export function startRoute(): void {
	if (started) return;
	// The page is filled after the browser would have scrolled; Main does it instead.
	history.scrollRestoration = "manual";
	places = readPlaces();
	periods = getSetting("periodByProvider");
	onSettingChange("periodByProvider", (v) => {
		periods = v;
	});
	if (parseAddress(location.hash).params.get("demo") === "1") setDemo(true);
	arrive();
	started = true;
	window.addEventListener("popstate", onAddress);
	window.addEventListener("hashchange", onAddress);
	window.addEventListener("pagehide", rememberPlace);
	document.addEventListener("pointerdown", markLink, true);
	document.addEventListener("focusin", markLink);
	document.addEventListener("click", onClick);
	// Reloaded with a sheet open: it is gone now, its entry isn't.
	if (isHeld(history.state)) stepOut();
}

function subscribe(fn: () => void): () => void {
	subs.add(fn);
	return () => subs.delete(fn);
}

export const currentRoute = (): Route => route;

export function useRoute(): Route {
	return useSyncExternalStore(subscribe, () => route);
}

/** Changes parameters of the open page; null takes one out. No new history entry. */
export function setParams(change: Record<string, string | null>): void {
	const params = new URLSearchParams(route.params);
	for (const [k, v] of Object.entries(change)) {
		if (v === null) params.delete(k);
		else params.set(k, v);
	}
	if (params.toString() === route.params.toString()) return;
	show({ ...route, params });
	// While the code of the next page is on its way, the address is that page's already: writing this
	// one's over it would lose the click.
	if (!waiting || visitOf(history.state) === route.visit) writeAddress();
}

/** Opens a page from code; the same rules as for a link. */
export function navigate(link: string): void {
	const same = isSameView(link, route);
	const ownEntry = held !== null && isHeld(history.state);
	letGo();
	if (ownEntry) {
		// The new page takes the sheet's entry, so Back leads straight to the page below it.
		if (same) history.back();
		else {
			history.replaceState({ at }, "", link);
			arrive();
		}
	} else if (!same) location.hash = link;
	if (same) scrollPage(0, true);
}

/** A period was picked: it takes the place of a year in the link, and a note about the link is settled. */
export function leaveLink(): void {
	if (route.note) show({ ...route, note: null });
	setParams({ year: null });
}
