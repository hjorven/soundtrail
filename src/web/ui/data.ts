/**
 * Data access for the web UI: one hook per provider query on top of the
 * shared query cache. Decisions:
 * - Switching period keeps the previous numbers on screen instead of flashing
 *   skeletons, but says whose they are: `old` is set until the new ones are in.
 * - Failures don't speak for themselves in every block: status-line.tsx says
 *   it once, with the time of the next try.
 * - A page that stays open says the same as one just loaded. Accounts can't push
 *   new plays, so their results refresh every 5 minutes, and at once when the
 *   device wakes up; what is counted here follows the time of day (useLiveRefresh).
 * - An answer is final only when it was asked for up to the end that counts now
 *   (isFinal). Numbers go on one card, link or sentence only when they reach up
 *   to about the same moment (fitOf).
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { periodBefore } from "../../app/format";
import {
	type Asked,
	type Entry,
	invalidate,
	onHealth,
	renew,
	retryFailed,
	shownSpans,
	tidySaved,
} from "../../app/query/cache";
import { type QueryResult, useQuery } from "../../app/query/useQuery";
import { useApp } from "../../app/state";
import { listen } from "../../shared/constants/events";
import { ART_FOUND, setStatsFmArtistLookup } from "../../shared/enrichment/art";
import { statsFmArtistImage } from "../../shared/enrichment/artists";
import { midSentence, t } from "../../shared/i18n/i18n";
import { HttpError } from "../../shared/net/http";
import {
	dateKey,
	type PeriodWindow,
	periodWindow,
	spanText,
	type TimeSpan,
	type WeekStart,
} from "../../shared/providers/periods";
import { loadProgress, onLoadProgress } from "../../shared/providers/play-log";
import {
	type GenreDetail,
	isPlayableUri,
	type MonthCount,
	type PlayTimeline,
	type Provider,
	type QueryArgs,
	type Summary,
	supports,
	type TopGenre,
} from "../../shared/providers/types";
import { getSetting, type RankMode } from "../../shared/settings/registry";
import { TONES, type Tone } from "../brand";
import { storageProblem, storageProblemText } from "./import-errors";

type PeriodQuery =
	| "topTracks"
	| "topArtists"
	| "topAlbums"
	| "topGenres"
	| "summary"
	| "hourly"
	| "weekday"
	| "habits"
	| "playDots";

export interface Query<T> extends QueryResult<T> {
	/** False when the current source can't answer this query at all. */
	supported: boolean;
}

const OWN_KEYS = /^web:(local|demo)[@:]/;

/** Runs up to now, so tomorrow's window of the same period replaces it. Finished spans stay what they are. */
const isRunning = (w: PeriodWindow) => !w.comparedWith && w.end > Date.now() - 2 * 60_000;

/** These start on another day every day, and are still what their name says a few days later. */
const ROLLING = new Set<string>(["last-4-weeks", "last-6-months"]);

/**
 * What a saved copy for this window is about; null once the period has begun anew: yesterday's
 * numbers are no "Today", and December's are no "This month" in January. Copies from before the
 * days were saved with them were asked for at the moment they were made (`at`).
 */
export function copySpan(
	w: PeriodWindow,
	saved: TimeSpan | undefined,
	at: number,
	weekStart: WeekStart,
): TimeSpan | null {
	const { start, end } = saved ?? periodWindow(w.id, at, weekStart);
	return ROLLING.has(w.id) || start === w.start ? { start, end } : null;
}

/**
 * Copies from before stats.fm's missing numbers were left out say 0 for them. A listed genre was
 * played, so 0 is never its share: without one the rank is shown instead of "0%".
 */
export function mendCopy(name: string, data: unknown): unknown {
	const known = <T extends { share?: number }>(g: T): T => (g.share === 0 ? { ...g, share: undefined } : g);
	if (name === "topGenres") return (data as TopGenre[]).map(known);
	const genre = name === "summary" && (data as Summary).topGenre;
	if (!genre) return data;
	return { ...(data as Summary), topGenre: { ...known(genre), playShare: genre.playShare || undefined } };
}

const never = () => new Promise<never>(() => {});

function useSourceQuery<T>(
	name: string,
	key: string | null,
	fetcher: ((signal: AbortSignal) => Promise<T>) | null,
	keep: string,
	opts: { of?: string; saveAs?: string; asked?: Asked } = {},
): Query<T> {
	// Imported history and sample data are in this browser anyway: a second copy is only in the way.
	const persist = !!key && !OWN_KEYS.test(key);
	const q = useQuery<T>(fetcher ? key : null, fetcher ?? never, { keep, persist, ...opts });
	return { ...q, supported: !!fetcher && name !== "" };
}

/** The part of a query's key that says which days it is about. */
const dayOf = (w: PeriodWindow) => `${w.id}:${w.start}:${dateKey(w.end - 1)}:`;

/** From the same first day to the same last day: one date fits both. The time of day may differ, see `fitOf`. */
export const sameDays = (a: TimeSpan, b: TimeSpan): boolean =>
	a.start === b.start && dateKey(a.end - 1) === dateKey(b.end - 1);

/** Numbers on one card, in one link or sentence may be this far apart. */
export const TOGETHER_MS = 10 * 60_000;

/** What `fitOf` looks at: any answer of the hooks here. */
export type Part = Pick<
	Query<unknown>,
	"data" | "status" | "error" | "old" | "superseded" | "span" | "asked" | "supported"
>;

const far = (a: number, b: number) => Math.abs(a - b) > TOGETHER_MS;

/** Both are asked about the same moment, but the answers are from different ones. */
function apart(a: Part, b: Part): boolean {
	if (!a.span || !b.span || !a.asked || !b.asked || far(a.asked.end, b.asked.end)) return false;
	return far(a.span.end, b.span.end) || (a.asked.start === b.asked.start && !sameDays(a.span, b.span));
}

export type Fit = "together" | "waiting" | "apart";

/**
 * Whether numbers may stand together on what leaves the page or is said in one breath.
 * - "waiting": an answer is on its way that changes them: there is none yet, or it is one for another
 *   period, from before an import, or well behind the time. The refresh every five minutes is no reason to wait.
 * - "apart": all have answered or failed, and what is left is from different times.
 * Queries that are off, or failed without older numbers, bring none and don't count.
 */
export function fitOf(parts: Part[]): Fit {
	const asked = parts.filter((q) => q.supported);
	const late = (q: Part) => q.error === undefined && !!q.asked && !!q.span && q.asked.end - q.span.end > TOGETHER_MS;
	if (asked.some((q) => (q.data === undefined ? q.status !== "error" : q.old || q.superseded || late(q))))
		return "waiting";
	const there = asked.filter((q) => q.data !== undefined);
	return there.some((a, i) => there.slice(i + 1).some((b) => apart(a, b))) ? "apart" : "together";
}

/** What a query has to say beside the numbers of `main`; nothing when it is from another time than those. */
export const dataBeside = <T>(q: Pick<Query<T>, "data"> & Part, main: Part): T | undefined =>
	main.data !== undefined && apart(q, main) ? undefined : q.data;

/** The time several numbers under one heading are about: that of the oldest. `mixed`: others end on another day. */
export function commonSpan(win: TimeSpan, spans: TimeSpan[]): TimeSpan & { mixed: boolean } {
	const { start, end } = spans.reduce((a, b) => (b.end < a.end ? b : a), spans[0] ?? win);
	return { start, end, mixed: spans.some((s) => !sameDays(s, { start, end })) };
}

/** The time the numbers on screen for a window are about, or the window itself while there are none. */
export function useShownSpan(win: PeriodWindow): TimeSpan & { mixed: boolean } {
	const { source } = useApp();
	const days = dayOf(win);
	// As text, so nothing is drawn again while it stays the same.
	const text = useSyncExternalStore(onHealth, () => {
		const spans = shownSpans((key) => key.startsWith(`web:${source}:`) && key.includes(`:${days}`));
		const s = commonSpan(win, spans);
		return `${s.start}:${s.end}:${Number(s.mixed)}`;
	});
	const [start, end, mixed] = text.split(":").map(Number);
	return { start, end, mixed: mixed === 1 };
}

/**
 * The days a heading has to name because the numbers below are an older copy: " · Dec 1 to 22, 2026".
 * Empty while they reach up to today, unless `always`. When only some are older no date fits them all.
 */
export function daysText(
	win: PeriodWindow,
	{ start, end, mixed }: TimeSpan & { mixed?: boolean },
	always = false,
): string {
	// All time has no first day; the line at the top says how old the numbers are.
	if (win.id === "all-time") return "";
	if (mixed) return ` · ${t("some numbers are older")}`;
	return dateKey(end - 1) === dateKey(win.end - 1) && !always ? "" : ` · ${spanText(start, end - 1)}`;
}

export function useShownDays(always = false): string {
	const { window: win } = useApp();
	return daysText(win, useShownSpan(win), always);
}

/** Where the marks in a list come from, as part of a sentence: "in the period before". */
export function usePeriodBefore(): string {
	const { window: win, providerId } = useApp();
	const { data } = useStat<Summary>("summary", { off: providerId !== "local" });
	return periodBefore(win, data?.dataUntil, data?.lastEntryAt);
}

/** One provider query for the current source and period (or a given window). */
export function useStat<T>(
	name: PeriodQuery,
	/** `part`: tells windows apart that share a period and a start, but not the end. */
	opts: {
		limit?: number;
		window?: PeriodWindow;
		off?: boolean;
		part?: string;
		genre?: string;
		/** Instead of the choice between plays and time. */
		rank?: RankMode;
	} = {},
): Query<T> {
	const { provider, window: appWin, rank: chosen, source } = useApp();
	const win = opts.window ?? appWin;
	const rank = opts.rank ?? chosen;
	const limit = opts.limit ?? 10;
	// `off` skips the request entirely (hooks can't be called conditionally).
	const fn = opts.off ? undefined : (provider[name] as ((a: QueryArgs) => Promise<T>) | undefined);
	// The newest answer for a period has one name, whatever day it was asked on: that is what's left without a network.
	const span = !opts.window || isRunning(win) ? "latest" : win.start;
	// A copy with the start in its name can only be about that very span.
	const asked: Asked = {
		span: { start: win.start, end: win.end },
		copySpan: (saved, at) =>
			span === "latest"
				? copySpan(win, saved, at, getSetting("weekStart"))
				: (saved ?? { start: win.start, end: win.end }),
		mend: (data) => mendCopy(name, data),
	};
	const tail = `${rank}:${limit}${opts.part ? `:${opts.part}` : ""}${opts.genre ? `:${opts.genre}` : ""}`;
	return useSourceQuery<T>(
		name,
		// With the day: "This month" asks again after midnight, for its days so far and what it is compared with.
		`web:${source}:${name}:${dayOf(win)}${tail}`,
		fn ? (signal) => fn.call(provider, { window: win, rank, limit, genre: opts.genre, signal }) : null,
		`${source}:${name}:${limit}:${opts.window ? "fixed" : "period"}${opts.genre ? `:${opts.genre}` : ""}`,
		{ of: win.id, saveAs: `web:${source}:${name}:${win.id}:${span}:${tail}`, asked },
	);
}

export function useRecent<T>(limit: number): Query<T> {
	const { provider, source } = useApp();
	const fn = provider.recent;
	return useSourceQuery<T>(
		"recent",
		`web:${source}:recent:${limit}`,
		fn ? (signal) => fn.call(provider, { limit, signal }) as Promise<T> : null,
		`${source}:recent`,
	);
}

/** For lists that name their own days: an older copy is still right, and says which time it is from. */
const upTo = (start: number, end: number): Asked => ({
	span: { start, end },
	copySpan: (saved, at) => saved ?? { start, end: Math.min(end, at) },
});

export function useDaily<T>(days: number, opts: { end?: number; off?: boolean } = {}): Query<T> {
	const { provider, source, now } = useApp();
	const { end } = opts;
	const fn = opts.off ? undefined : provider.daily;
	const until = end ?? now + 1;
	return useSourceQuery<T>(
		"daily",
		`web:${source}:daily:${days}:${end ?? new Date().toDateString()}`,
		fn ? (signal) => fn.call(provider, { days, end, signal }) as Promise<T> : null,
		`${source}:daily${end === undefined ? "" : `:${end}`}`,
		// By weeks: the number of days up to today changes every day.
		{
			saveAs: `web:${source}:daily:${end === undefined ? `${Math.ceil(days / 7)}w:latest` : `${days}:${end}`}`,
			asked: upTo(until - days * 86_400_000, until),
		},
	);
}

/** Plays per day over the whole history. Unsupported where the source doesn't hand out every play. */
export function useTimeline(): Query<PlayTimeline> {
	const { provider, source } = useApp();
	const fn = provider.timeline;
	return useSourceQuery<PlayTimeline>(
		"timeline",
		`web:${source}:timeline`,
		fn ? (signal) => fn.call(provider, { signal }) : null,
		`${source}:timeline`,
	);
}

/** Plays per month of a window. Unsupported where the days are always complete: add those up instead. */
export function useMonthly(win: PeriodWindow, opts: { off?: boolean } = {}): Query<MonthCount[]> {
	const { provider, source } = useApp();
	const fn = opts.off || win.id === "all-time" ? undefined : provider.monthly;
	return useSourceQuery<MonthCount[]>(
		"monthly",
		`web:${source}:monthly:${win.id}:${win.start}`,
		fn ? (signal) => fn.call(provider, { window: win, signal }) : null,
		`${source}:monthly:${win.start}`,
		{ asked: upTo(win.start, win.end) },
	);
}

/** How far the current walk through a source's plays has come; null when nothing is being paged. */
export const useLoadProgress = () => useSyncExternalStore(onLoadProgress, loadProgress);

/**
 * Part of the key of what is told up to today: after midnight it is another question. An export then ends
 * on an earlier day, and a month that is over is no longer the running one.
 */
const useToday = (): string => dateKey(useApp().now);

/** One artist, all time (sources that keep the plays themselves). */
export function useArtistDetail<T>(name: string): Query<T> {
	const { provider, source } = useApp();
	const today = useToday();
	const fn = provider.artistDetail;
	return useSourceQuery<T>(
		"artistDetail",
		`web:${source}:artist:${name.trim().toLowerCase()}:${today}`,
		fn && name.trim() ? (signal) => fn.call(provider, { name, signal }) as Promise<T> : null,
		`${source}:artist:${name.trim().toLowerCase()}`,
	);
}

/** One song or album, all time (the same sources). */
export function useDetail<T>(kind: "track" | "album", name: string, artist: string): Query<T | null> {
	const { provider, source } = useApp();
	const today = useToday();
	const fn = (kind === "track" ? provider.trackDetail : provider.albumDetail) as
		| ((a: { name: string; artist: string; signal?: AbortSignal }) => Promise<T | null>)
		| undefined;
	const id = `${kind}:${JSON.stringify([name.trim().toLowerCase(), artist.trim().toLowerCase()])}`;
	return useSourceQuery<T | null>(
		`${kind}Detail`,
		`web:${source}:${id}:${today}`,
		fn && name.trim() ? (signal) => fn.call(provider, { name, artist, signal }) : null,
		`${source}:${id}`,
	);
}

/** When one genre was heard, all time (the same sources). */
export function useGenreDetail(name: string): Query<GenreDetail | null> {
	const { provider, source } = useApp();
	const today = useToday();
	const fn = provider.genreDetail;
	const id = `${source}:genre:${name}`;
	return useSourceQuery(
		"genreDetail",
		`web:${id}:${today}`,
		fn ? (signal) => fn.call(provider, { name, signal }) : null,
		id,
	);
}

export function useSupports(q: Parameters<typeof supports>[1]): boolean {
	return supports(useApp().provider, q);
}

/**
 * A page-wide "something is loading" signal for the load bar: each block
 * reports while it waits for data, the bar shows while anyone does.
 */
let busyCount = 0;
const busySubs = new Set<() => void>();
const busyEmit = () => {
	for (const f of busySubs) f();
};
export function useReportBusy(on: boolean): void {
	useEffect(() => {
		if (!on) return;
		busyCount++;
		busyEmit();
		return () => {
			busyCount--;
			busyEmit();
		};
	}, [on]);
}
export function useAnyBusy(): boolean {
	return useSyncExternalStore(
		(fn) => {
			busySubs.add(fn);
			return () => busySubs.delete(fn);
		},
		() => busyCount > 0,
	);
}

/** Fired when stored history changes (import, delete), so counts and lists reload. */
export const DATA_CHANGED = "soundtrail:data-changed";

export function refreshAll(): void {
	// Online numbers only got older. Those counted here are wrong once the plays have changed.
	invalidate(
		(k) => k.startsWith("web:"),
		(k) => OWN_KEYS.test(k),
	);
	window.dispatchEvent(new Event(DATA_CHANGED));
}

const REMOTE_REFRESH_MS = 5 * 60_000;

const isRemote = (k: string) => k.startsWith("web:") && !OWN_KEYS.test(k);

/** Plays can arrive a little late, so an answer only counts as final when it came well after the end. */
const SETTLED_MS = 60 * 60_000;

/** About days that are over ("On this day", last month), and complete: asking again brings nothing new. */
export function isFinal({ data, error, span, fetchedAt = 0 }: Entry, now = Date.now(), asked?: TimeSpan): boolean {
	if (data === undefined || error !== undefined || !span) return false;
	// Asked before the end was known: just before the device fell asleep, or for "yesterday until now".
	if (asked && asked.end !== span.end) return false;
	return span.end <= new Date(now).setHours(0, 0, 0, 0) && fetchedAt - span.end >= SETTLED_MS;
}

/**
 * Plays kept here only change by an import, but "than yesterday up to this time of day" moves on. Counted
 * again when the answer is five minutes behind, and once more when its period has ended.
 */
export const isBehind = ({ data, span }: Entry, asked: TimeSpan, now = Date.now()): boolean =>
	data !== undefined &&
	!!span &&
	asked.end > span.end &&
	(asked.end - span.end >= REMOTE_REFRESH_MS || asked.end <= now);

/**
 * Keeps an open page right: results of accounts are asked for again every 5 minutes, and everything as
 * soon as the network is back. Days that are over stay as they are.
 *
 * It goes by the minute of the app (state.tsx), not by a timer of its own: after a sleep the first
 * thing to change is the time, all blocks then ask up to now, and only then does this run.
 */
export function useLiveRefresh(): void {
	const { now } = useApp();
	const last = useRef(now);
	useEffect(() => {
		renew((k, e, asked) => OWN_KEYS.test(k) && isBehind(e, asked));
		if (Math.abs(now - last.current) < REMOTE_REFRESH_MS) return;
		last.current = now;
		invalidate(isOutdated);
	}, [now]);
	useEffect(() => {
		const online = () => {
			// Failed blocks first (that lifts the pause), then what was only getting old.
			void retryFailed(true).then(() => invalidate(isOutdated));
		};
		window.addEventListener("online", online);
		const tidy = setTimeout(() => void tidySaved().catch(() => {}), 8000);
		return () => {
			clearTimeout(tidy);
			window.removeEventListener("online", online);
		};
	}, []);
}

const isOutdated = (k: string, e: Entry, asked?: TimeSpan) => isRemote(k) && !isFinal(e, Date.now(), asked);

/** Image-bearing queries, re-asked when covers come in. */
const ART_QUERIES = /^web:[^:]+:(topTracks|topArtists|topAlbums|recent|artist|track|album):/;

/**
 * Covers looked up in the background (enrichment/art) show up without a
 * reload: the lists that carry pictures are asked again, the rest is left alone.
 */
export function useArtRefresh(): void {
	useEffect(() => {
		setStatsFmArtistLookup(statsFmArtistImage);
		return listen(ART_FOUND, () => invalidate((k) => ART_QUERIES.test(k)));
	}, []);
}

/**
 * A stable key for a track, artist or album. Last.fm (and stats.fm for items without a
 * Spotify id) give an empty uri, so the name stands in; otherwise every such item would
 * share one React key and one previous rank.
 */
export const itemKey = (x: { key?: string; uri?: string; name: string; artistName?: string }): string =>
	x.key || x.uri || `name:${x.name.toLowerCase()}|${(x.artistName ?? "").toLowerCase()}`;

/** A source's name inside a sentence: "from sample data", but "from ListenBrainz". */
export const sourceInSentence = (p: Provider): string => (p.id === "demo" ? midSentence(p.name) : p.name);

export function errorText(err: unknown): string {
	if (err instanceof HttpError) {
		switch (err.kind) {
			case "offline":
				return t("Couldn't connect. Check your internet connection.");
			case "timeout":
				return t("The server took too long to answer.");
			case "rate-limited":
				return t("Too many requests right now. Try again in a minute.");
			case "circuit-open":
				return t("Paused after a few failed tries. Try again in a minute.");
			case "auth":
				return t("{error}. Check the account under Sources.", { error: err.message.replace(/\.$/, "") });
			case "not-found":
				return t("{error}. Check the username under Sources.", { error: err.message.replace(/\.$/, "") });
			case "server":
			case "bad-response":
				// A whole sentence already says who and what to do; anything else is a code or a server's own words.
				return err.message.endsWith(".")
					? err.message
					: t("The source isn't answering properly right now. Try again later.");
			default:
				return err.message;
		}
	}
	const storage = storageProblem(err);
	if (storage) return storageProblemText(storage);
	return err instanceof Error ? err.message : t("Something went wrong.");
}

const OPEN = "https://open.spotify.com";

/** Link to the item on open.spotify.com, or a Spotify search when there's no uri (Last.fm). */
export function spotifyHref(uri: string | undefined, query: string): string {
	if (isPlayableUri(uri)) {
		const m = uri.match(/^spotify:([a-z]+):([A-Za-z0-9]+)$/);
		if (m) return `${OPEN}/${m[1]}/${m[2]}`;
	}
	return `${OPEN}/search/${encodeURIComponent(query)}`;
}

function hash(name: string): number {
	let h = 0;
	for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
	return h;
}

/** Stable brand data colour (fill + readable ink) per name. */
export function toneOf(name: string): Tone {
	return TONES[hash(name) % TONES.length];
}

/**
 * Tones for a visible list: each item keeps its own tone where it can, but
 * steps to the next free one when the previous item already has it, so two
 * neighbours never share a colour (that reads as a bug, not as data).
 */
export function tonesFor(names: string[]): Tone[] {
	const out: Tone[] = [];
	for (const n of names) {
		let i = hash(n) % TONES.length;
		const prev = out[out.length - 1];
		const prev2 = out[out.length - 2];
		while (TONES[i] === prev || TONES[i] === prev2) i = (i + 1) % TONES.length;
		out.push(TONES[i]);
	}
	return out;
}

/**
 * Genre colours: one rule for the ink drops and the tiles on the same page,
 * so a genre never has one colour in a drop and another on its tile. The top
 * genres each get their own colour as long as the palette lasts. After that the
 * order repeats: any eight in a row differ, so with two to seven columns no tile
 * has the colour of the one beside or above it.
 */
export function genreTones(names: string[]): Tone[] {
	const out: Tone[] = [];
	const used = new Set<Tone>();
	names.forEach((n, k) => {
		if (k >= TONES.length) {
			out.push(out[k - TONES.length]);
			return;
		}
		let i = hash(n) % TONES.length;
		while (used.has(TONES[i])) i = (i + 1) % TONES.length;
		used.add(TONES[i]);
		out.push(TONES[i]);
	});
	return out;
}

export type { Provider };
