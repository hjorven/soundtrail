/**
 * A small query cache: each widget asks for one key, sees cached data at
 * once, and gets fresh data as soon as its own request finishes. Results are
 * also saved to IndexedDB: when a request fails with nothing on screen yet
 * (stats.fm down, offline), that saved copy is shown with the error. A copy
 * knows which days it is about, and stays away once a new day, week, month or
 * year has begun.
 *
 * When a service or the network fails, one timer for the whole page asks again:
 * first with a single request, and with the rest once that one got an answer.
 *
 * Entries are replaced (never mutated) so useSyncExternalStore sees changes.
 */
import { HttpError, liftPauses } from "../../shared/net/http";
import type { TimeSpan } from "../../shared/providers/periods";
import { req, txDone } from "../../shared/storage/idb";
import { getV3Db, v3Get, v3Put } from "../../shared/storage/v3-db";
import { withoutPictures } from "./pictures";

export type Status = "loading" | "success" | "error";

export interface Entry<T = unknown> {
	status: Status;
	data?: T;
	error?: unknown;
	/** When `data` was fetched (ms). */
	fetchedAt?: number;
	/** The time `data` is about; an older copy ends earlier than the period on screen does now. */
	span?: TimeSpan;
	/** There is a saved copy, but from before this period began. */
	outdated?: boolean;
	/** What `data` was counted from has changed since (an import, a deletion), so it is wrong until the new answer is in. */
	superseded?: boolean;
	/** A request is running while older data is shown. */
	refreshing: boolean;
}

/** What a query knows about its time and about its copies. */
export interface Asked {
	/** What is asked for right now. */
	span: TimeSpan;
	/** What a saved copy is about (older ones don't say); null when it doesn't answer this question any more. */
	copySpan(saved: TimeSpan | undefined, at: number): TimeSpan | null;
	/** Puts right what an earlier version saved differently. */
	mend?(data: unknown): unknown;
}

/** How one widget on screen asks for a key: its own request, up to its own end. */
interface Asker {
	fetcher: (signal: AbortSignal) => Promise<unknown>;
	asked?: () => Asked | undefined;
}

interface Slot {
	entry: Entry;
	listeners: Set<() => void>;
	inflight?: Promise<void>;
	/** Everyone who asks for this key right now. The request up to the latest end is used, see `newestAsker`. */
	askers: Asker[];
	persist: boolean;
	/** Name of the saved copy. */
	saveAs?: string;
	stale: boolean;
	/** Bumped by every invalidation; a fetch that started before a bump is outdated. */
	gen: number;
}

const slots = new Map<string, Slot>();
const LOADING: Entry = { status: "loading", refreshing: false };
/** Fresh data younger than this isn't refetched just because a widget mounted. */
const FRESH_MS = 60_000;
/** Results kept in memory; the ones on screen always stay. */
const MAX_SLOTS = 120;

function slot(key: string): Slot {
	let s = slots.get(key);
	if (!s) {
		s = { entry: LOADING, listeners: new Set(), askers: [], persist: false, stale: true, gen: 0 };
		slots.set(key, s);
	}
	return s;
}

function set(key: string, entry: Entry): void {
	const s = slot(key);
	s.entry = entry;
	for (const l of s.listeners) l();
	changed();
}

export function getEntry<T>(key: string): Entry<T> {
	return slot(key).entry as Entry<T>;
}

export function subscribe(key: string, fn: () => void): () => void {
	const s = slot(key);
	s.listeners.add(fn);
	changed();
	return () => {
		s.listeners.delete(fn);
		changed();
	};
}

/** Whoever asks up to the latest end speaks for all; of several, the last one. */
function newestAsker(s: Slot): Asker | undefined {
	const end = (a: Asker) => a.asked?.()?.span.end ?? 0;
	return s.askers.reduce<Asker | undefined>((a, b) => (a && end(a) > end(b) ? a : b), undefined);
}

/** `quiet`: nothing on screen says that it is being asked for. */
async function run(key: string, quiet = false): Promise<void> {
	const s = slot(key);
	const asker = newestAsker(s);
	if (s.inflight || !asker) return s.inflight;
	const startGen = s.gen;
	const startDrops = drops;
	/** Pictures were deleted while this ran: what it brings may still name them. */
	const clean = <T>(data: T): T => (drops === startDrops ? data : withoutPictures(data));
	// Kept for the whole request: the widget can be gone when the answer comes.
	const asked = asker.asked?.();
	const span = asked?.span;
	const prev = s.entry;
	if (prev.status === "success" && !quiet) set(key, { ...prev, refreshing: true });
	const ctrl = new AbortController();
	s.inflight = (async () => {
		try {
			const data = clean(await asker.fetcher(ctrl.signal));
			if (slots.get(key) !== s) return; // forgotten meanwhile
			// Invalidated while this request ran (e.g. a play was recorded): the
			// result is already outdated, so keep it stale and fetch again below.
			s.stale = s.gen !== startGen;
			const { error: failedBefore, superseded } = s.entry;
			set(key, {
				status: "success",
				data,
				fetchedAt: Date.now(),
				span,
				superseded: s.stale && superseded,
				refreshing: s.stale,
			});
			if (failedBefore !== undefined) recoveredAt = Date.now();
			if (s.persist && !closed) void save(s.saveAs ?? key, data, span);
		} catch (error) {
			// Keep showing the last good data, or fall back to the saved copy; the
			// widget shows the error next to it.
			const saved =
				s.persist && s.entry.data === undefined
					? await v3Get<Saved>("cache", s.saveAs ?? key).catch(() => undefined)
					: undefined;
			if (slots.get(key) !== s) return;
			const cur = slot(key).entry;
			const of = saved && asked?.copySpan(saved.span, saved.at);
			if (saved && of !== null && cur.data === undefined)
				set(key, {
					status: "success",
					data: clean(asked?.mend ? asked.mend(saved.data) : saved.data),
					fetchedAt: saved.at,
					span: of,
					error,
					refreshing: false,
				});
			else
				set(key, {
					...cur,
					status: cur.data !== undefined ? "success" : "error",
					error,
					outdated: of === null || undefined,
					refreshing: false,
				});
			if (s.listeners.size > 0 && isTemporary(error)) planRetry(error);
		} finally {
			s.inflight = undefined;
			changed();
		}
		if (s.gen !== startGen && s.listeners.size > 0) await run(key);
	})();
	return s.inflight;
}

/**
 * Registers a widget's request for `key` and starts it if needed. Returns how to take it back when
 * the widget goes, so nothing is asked for in its name any more.
 */
export function ensure(
	key: string,
	fetcher: (signal: AbortSignal) => Promise<unknown>,
	persist: boolean,
	saveAs?: string,
	asked?: () => Asked | undefined,
): () => void {
	const s = slot(key);
	const asker: Asker = { fetcher, asked };
	s.askers.push(asker);
	s.persist = persist;
	s.saveAs = saveAs;
	// Last in the map = used last, so the first ones are the ones to drop.
	slots.delete(key);
	slots.set(key, s);
	dropOldSlots();
	const e = s.entry;
	const fresh = e.status === "success" && !s.stale && Date.now() - (e.fetchedAt ?? 0) < FRESH_MS;
	if (!fresh && !s.inflight) void run(key);
	return () => {
		s.askers = s.askers.filter((a) => a !== asker);
	};
}

export function refetch(key: string): Promise<void> {
	const s = slot(key);
	s.stale = true;
	s.gen++;
	// Asked for by hand: a paused host gets one more chance.
	if (s.entry.error !== undefined) liftPauses();
	if (s.entry.status === "error") set(key, { ...LOADING, refreshing: false });
	return run(key);
}

/** Marks matching keys stale; ones on screen refetch right away. `asked`: the time they are asked about by now. `superseded`: those whose data is wrong from now on. */
export function invalidate(
	match: (key: string, entry: Entry, asked?: TimeSpan) => boolean,
	superseded: (key: string) => boolean = () => false,
): void {
	for (const [key, s] of slots) {
		if (!match(key, s.entry, newestAsker(s)?.asked?.()?.span)) continue;
		s.stale = true;
		s.gen++;
		if (s.entry.data !== undefined && superseded(key))
			// A quiet request that runs already is not quiet any more.
			set(key, { ...s.entry, superseded: true, refreshing: s.entry.refreshing || s.inflight !== undefined });
		if (s.listeners.size > 0) void run(key);
	}
}

/**
 * Asks again for what is on screen and matches, without a word: for data in this browser, whose answer
 * is there at once. `asked` is the time the question is about by now, `entry.span` that of the answer.
 * A request that runs already was perhaps asked before the device woke up, so its answer is looked at too.
 */
export function renew(match: (key: string, entry: Entry, asked: TimeSpan) => boolean): void {
	for (const [key, s] of slots) {
		const look = () => {
			const asked = newestAsker(s)?.asked?.()?.span;
			if (asked && s.listeners.size > 0 && match(key, s.entry, asked)) void run(key, true);
		};
		if (s.inflight) void s.inflight.then(look);
		else look();
	}
}

function dropOldSlots(): void {
	if (slots.size <= MAX_SLOTS) return;
	for (const [key, s] of slots) {
		if (slots.size <= MAX_SLOTS) return;
		if (s.listeners.size === 0 && !s.inflight) slots.delete(key);
	}
}

// --- saved copies -------------------------------------------------------------

interface Saved {
	data: unknown;
	at: number;
	/** The time `data` is about. Copies from before this was saved don't have it. */
	span?: TimeSpan;
}

/** Saved copies of web results; the oldest go first. */
export const MAX_SAVED = 150;
/** Copies of data this browser holds anyway: saved by earlier versions, never needed. */
const OWN_DATA = /^web:(local|demo)\b/;
let saves = 0;

async function save(name: string, data: unknown, span?: TimeSpan): Promise<void> {
	try {
		await v3Put("cache", { data, at: Date.now(), span } satisfies Saved, name);
		// Once per visit and every now and then.
		if (saves++ % 40 === 0) await tidySaved();
	} catch {
		// Without storage there is simply no copy for later.
	}
}

/** Set before everything is deleted: a late answer must not be written back. */
let closed = false;
export function stopSaving(): void {
	closed = true;
}

/** Drops all results of a source, in memory and saved: its account was disconnected, or its plays were deleted. */
export async function forgetSource(id: string): Promise<void> {
	const own = new RegExp(`^web:${id}[@:]`);
	for (const [key, s] of slots) {
		if (!own.test(key)) continue;
		s.gen++;
		s.stale = true;
		s.persist = false;
		if (s.listeners.size === 0) slots.delete(key);
	}
	const db = await getV3Db();
	const tx = db.transaction("cache", "readwrite");
	const done = txDone(tx);
	// "@" and ":" both come before "A".
	tx.objectStore("cache").delete(IDBKeyRange.bound(`web:${id}:`, `web:${id}A`, false, true));
	await done;
}

let drops = 0;

/** Takes every picture address out of the results of all sources, in memory and saved. Their numbers stay, for when there is no network. */
export async function forgetPictures(): Promise<void> {
	drops++;
	for (const [key, s] of slots) {
		const data = withoutPictures(s.entry.data);
		if (data !== s.entry.data) set(key, { ...s.entry, data });
	}
	const db = await getV3Db();
	const tx = db.transaction("cache", "readwrite");
	const done = txDone(tx);
	const store = tx.objectStore("cache");
	const range = IDBKeyRange.bound("web:", "web;", false, true);
	const [keys, values] = await Promise.all([req(store.getAllKeys(range)), req(store.getAll(range))]);
	keys.forEach((key, i) => {
		const value = withoutPictures(values[i]);
		if (value !== values[i]) store.put(value, key);
	});
	await done;
}

export async function tidySaved(): Promise<void> {
	const db = await getV3Db();
	const tx = db.transaction("cache", "readwrite");
	const done = txDone(tx);
	const store = tx.objectStore("cache");
	const range = IDBKeyRange.bound("web:", "web;", false, true);
	const [keys, values] = await Promise.all([req(store.getAllKeys(range)), req(store.getAll(range))]);
	const saved = keys.map((key, i) => ({ key: String(key), at: (values[i] as Saved | undefined)?.at ?? 0 }));
	const own = saved.filter((x) => OWN_DATA.test(x.key));
	const rest = saved.filter((x) => !OWN_DATA.test(x.key)).sort((a, b) => b.at - a.at);
	for (const x of [...own, ...rest.slice(MAX_SAVED)]) store.delete(x.key);
	await done;
}

// --- failures and the next try --------------------------------------------------

/** Failures that pass on their own; a wrong name or a private profile doesn't. */
const TEMPORARY = new Set(["offline", "timeout", "rate-limited", "server", "bad-response", "circuit-open"]);
export const isTemporary = (e: unknown): e is HttpError => e instanceof HttpError && TEMPORARY.has(e.kind);

const FIRST_WAIT_MS = 60_000;
/** No connection often lasts only a moment. */
const FIRST_WAIT_OFFLINE_MS = 15_000;
const LONGEST_WAIT_MS = 5 * 60_000;

let retry: { from: number; at: number; timer: ReturnType<typeof setTimeout> } | null = null;
let trying = false;
/** Tries in a row that failed; each doubles the wait. */
let misses = 0;
let recoveredAt = 0;

const onScreen = () => [...slots].filter(([, s]) => s.listeners.size > 0);
const failing = () => onScreen().filter(([, s]) => isTemporary(s.entry.error));

function planRetry(error: HttpError): void {
	const now = Date.now();
	const first = error.kind === "offline" ? FIRST_WAIT_OFFLINE_MS : FIRST_WAIT_MS;
	const wait = Math.min(first * 2 ** misses, LONGEST_WAIT_MS);
	// While a try is planned only a pause that lasts longer moves it: the time on screen is a promise.
	const asked = Math.max(error.retryAfterMs ?? 0, error.pausedForMs ?? 0);
	const at = now + (retry || error.kind === "circuit-open" ? asked : Math.max(wait, asked));
	if (retry && at <= retry.at) return;
	if (retry) clearTimeout(retry.timer);
	const timer = setTimeout(() => void retryFailed(), Math.max(0, at - now));
	// Node's timers keep a test run alive.
	(timer as { unref?: () => void }).unref?.();
	retry = { from: retry?.from ?? now, at, timer };
	changed();
}

/** Asks again for everything on screen that failed: one request first, the rest when it got through. */
export async function retryFailed(byHand = false): Promise<void> {
	if (trying) return;
	if (retry) clearTimeout(retry.timer);
	retry = null;
	if (byHand) {
		liftPauses();
		misses = 0;
	}
	const todo = (byHand ? onScreen().filter(([, s]) => s.entry.error !== undefined) : failing()).map(([key]) => key);
	const [first, ...rest] = todo;
	if (first === undefined) {
		misses = 0;
		return changed();
	}
	trying = true;
	changed();
	try {
		if (!byHand) misses++;
		await run(first);
		if (isTemporary(slots.get(first)?.entry.error)) return;
		misses = 0;
		await Promise.all(rest.filter((key) => (slots.get(key)?.listeners.size ?? 0) > 0).map((key) => run(key)));
	} finally {
		trying = false;
		changed();
	}
}

/** What the page as a whole knows about its requests, for one line instead of one message per block. */
export interface Health {
	/** On screen, with an error; `data` is then an older copy. */
	failed: Entry[];
	/** When the oldest and the newest data on screen were fetched. */
	oldest?: number;
	newest?: number;
	/** Something on screen is being asked for right now. */
	pending: boolean;
	/** The next try, and since when it is waited for. */
	retry: { from: number; at: number } | null;
	trying: boolean;
	/** When a query that had failed last got its answer. */
	recoveredAt: number;
}

/** The times the numbers on screen are about, of those that match; the one that ends first comes first. */
export function shownSpans(match: (key: string) => boolean): TimeSpan[] {
	return onScreen()
		.flatMap(([key, { entry }]) => (entry.data !== undefined && entry.span && match(key) ? [entry.span] : []))
		.sort((a, b) => a.end - b.end);
}

export function health(match: (key: string) => boolean): Health {
	const seen = onScreen().filter(([key]) => match(key));
	const times = seen.flatMap(([, s]) => (s.entry.fetchedAt === undefined ? [] : [s.entry.fetchedAt]));
	return {
		failed: seen.map(([, s]) => s.entry).filter((e) => e.error !== undefined),
		oldest: times.length ? Math.min(...times) : undefined,
		newest: times.length ? Math.max(...times) : undefined,
		pending: seen.some(([, s]) => s.inflight !== undefined),
		retry: retry && { from: retry.from, at: retry.at },
		trying,
		recoveredAt,
	};
}

let version = 0;
let told = true;
const watchers = new Set<() => void>();

/** Many entries change together; whoever watches the whole page hears about it once. */
function changed(): void {
	if (!told) return;
	told = false;
	queueMicrotask(() => {
		told = true;
		version++;
		for (const w of watchers) w();
	});
}

export const healthVersion = () => version;

export function onHealth(fn: () => void): () => void {
	watchers.add(fn);
	return () => watchers.delete(fn);
}
