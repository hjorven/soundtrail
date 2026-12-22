/**
 * Data access for the web UI: one hook per provider query on top of the
 * shared query cache. Decisions:
 * - Switching period keeps the previous numbers on screen (marked as
 *   updating) instead of flashing skeletons; data is replaced, not erased.
 * - stats.fm and Last.fm can't push new plays, so their results refresh
 *   every 5 minutes while the page is open.
 */
import { useEffect, useSyncExternalStore } from "react";
import { invalidate } from "../../app/query/cache";
import { type QueryResult, useQuery } from "../../app/query/useQuery";
import { useApp } from "../../app/state";
import { listen } from "../../shared/constants/events";
import { ART_FOUND, setStatsFmArtistLookup } from "../../shared/enrichment/art";
import { statsFmArtistImage } from "../../shared/enrichment/artists";
import { midSentence, t } from "../../shared/i18n/i18n";
import { HttpError } from "../../shared/net/http";
import { type PeriodWindow, periodWindow } from "../../shared/providers/periods";
import { loadProgress, onLoadProgress } from "../../shared/providers/play-log";
import { isPlayableUri, type MonthCount, type Provider, type QueryArgs, supports } from "../../shared/providers/types";
import { getSetting } from "../../shared/settings/registry";
import { TONES, type Tone } from "../brand";

type PeriodQuery = "topTracks" | "topArtists" | "topAlbums" | "topGenres" | "summary" | "hourly" | "weekday";

export interface Query<T> extends QueryResult<T> {
	/** False when the current source can't answer this query at all. */
	supported: boolean;
}

/**
 * Copies saved before ListenBrainz said when it isn't done counting can hold
 * partial numbers. They are shown when a request fails, so they get no second chance.
 */
const savedAs = (source: string) => (source === "listenbrainz" ? ":whole" : "");

const never = () => new Promise<never>(() => {});

function useSourceQuery<T>(
	name: string,
	key: string | null,
	fetcher: ((signal: AbortSignal) => Promise<T>) | null,
	keep: string,
): Query<T> {
	const q = useQuery<T>(fetcher ? key : null, fetcher ?? never, { keep });
	return { ...q, supported: !!fetcher && name !== "" };
}

/**
 * Hour and weekday charts over "today" or a single Monday show one bar, which
 * reads as broken. Periods under two weeks are widened to the last four weeks
 * and the chart says so. Peak hour in the summary keeps the real period.
 */
export function rhythmWindow(win: PeriodWindow): { win: PeriodWindow; widened: boolean } {
	const days = (win.end - win.start) / 86_400_000;
	if (days >= 14) return { win, widened: false };
	return { win: periodWindow("last-4-weeks", Date.now(), getSetting("weekStart")), widened: true };
}

/** One provider query for the current source and period (or a given window). */
export function useStat<T>(
	name: PeriodQuery,
	/** `part`: tells windows apart that share a period and a start, but not the end. */
	opts: { limit?: number; window?: PeriodWindow; off?: boolean; part?: string } = {},
): Query<T> {
	const { provider, window: appWin, rank, source } = useApp();
	const win = opts.window ?? appWin;
	const limit = opts.limit ?? 10;
	// `off` skips the request entirely (hooks can't be called conditionally).
	const fn = opts.off ? undefined : (provider[name] as ((a: QueryArgs) => Promise<T>) | undefined);
	return useSourceQuery<T>(
		name,
		`web:${source}:${name}:${win.id}:${win.start}:${rank}:${limit}${savedAs(source)}${opts.part ? `:${opts.part}` : ""}`,
		fn ? (signal) => fn.call(provider, { window: win, rank, limit, signal }) : null,
		`${source}:${name}:${limit}:${opts.window ? "fixed" : "period"}`,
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

/**
 * Whole Monday-to-Sunday weeks ending today, so the calendar's last column is
 * the current week. The date is in the key so the grid rolls over at midnight.
 */
export function calendarDays(weeks = 26): number {
	const todayIdx = (new Date().getDay() + 6) % 7;
	return (weeks - 1) * 7 + todayIdx + 1;
}

export function useDaily<T>(days: number, opts: { end?: number; off?: boolean } = {}): Query<T> {
	const { provider, source } = useApp();
	const { end } = opts;
	const fn = opts.off ? undefined : provider.daily;
	return useSourceQuery<T>(
		"daily",
		`web:${source}:daily:${days}:${end ?? new Date().toDateString()}`,
		fn ? (signal) => fn.call(provider, { days, end, signal }) as Promise<T> : null,
		`${source}:daily${end === undefined ? "" : `:${end}`}`,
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
	);
}

/** How far the current walk through a source's plays has come; null when nothing is being paged. */
export const useLoadProgress = () => useSyncExternalStore(onLoadProgress, loadProgress);

/** One artist, all time (sources that keep the plays themselves). */
export function useArtistDetail<T>(name: string): Query<T> {
	const { provider, source } = useApp();
	const fn = provider.artistDetail;
	return useSourceQuery<T>(
		"artistDetail",
		`web:${source}:artist:${name.trim().toLowerCase()}`,
		fn && name.trim() ? (signal) => fn.call(provider, { name, signal }) as Promise<T> : null,
		`${source}:artist:${name.trim().toLowerCase()}`,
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
	invalidate((k) => k.startsWith("web:"));
	window.dispatchEvent(new Event(DATA_CHANGED));
}

const REMOTE_REFRESH_MS = 5 * 60_000;

/** Refreshes stats.fm and Last.fm results on screen every 5 minutes. Imported history only changes on import. */
export function useLiveRefresh(): void {
	useEffect(() => {
		const t = setInterval(
			() => invalidate((k) => k.startsWith("web:") && !k.startsWith("web:local")),
			REMOTE_REFRESH_MS,
		);
		return () => clearInterval(t);
	}, []);
}

/** Image-bearing queries, re-asked when covers come in. */
const ART_QUERIES = /^web:[^:]+:(topTracks|topArtists|topAlbums|recent|artist):/;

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
export const itemKey = (x: { uri?: string; name: string; artistName?: string }): string =>
	x.uri || `name:${x.name.toLowerCase()}|${(x.artistName ?? "").toLowerCase()}`;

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
				return t("Paused after a few failed tries. Retrying shortly.");
			case "auth":
				return t("{error}. Check the account under Sources.", { error: err.message.replace(/\.$/, "") });
			case "not-found":
				return t("{error}. Check the username under Sources.", { error: err.message.replace(/\.$/, "") });
			default:
				return err.message;
		}
	}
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
 * genres each get their own colour as long as the palette lasts; the rest
 * never repeat one of the three before them.
 */
export function genreTones(names: string[]): Tone[] {
	const out: Tone[] = [];
	const used = new Set<Tone>();
	names.forEach((n, k) => {
		let i = hash(n) % TONES.length;
		const prev = out[k - 1];
		const prev2 = out[k - 2];
		// Unique while the palette lasts (the drops and the first tile rows), then
		// never the same as the three before.
		const prev3 = out[k - 3];
		if (k < TONES.length) while (used.has(TONES[i])) i = (i + 1) % TONES.length;
		else while (TONES[i] === prev || TONES[i] === prev2 || TONES[i] === prev3) i = (i + 1) % TONES.length;
		used.add(TONES[i]);
		out.push(TONES[i]);
	});
	return out;
}

export type { Provider };
