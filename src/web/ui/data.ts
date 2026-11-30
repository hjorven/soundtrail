/**
 * Data access for the web UI: one hook per provider query, backed by the
 * shared query cache (cached result first, fresh data when it arrives).
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { type Entry, ensure, getEntry, invalidate, refetch, subscribe } from "../../app/query/cache";
import { useApp } from "../../app/state";
import { HttpError } from "../../shared/net/http";
import { type PeriodWindow, periodWindow } from "../../shared/providers/periods";
import { isPlayableUri, type Provider, type QueryArgs } from "../../shared/providers/types";
import { TONES } from "../brand";

type ListQuery = "topTracks" | "topArtists" | "topAlbums" | "topGenres" | "summary" | "hourly" | "weekday";

export interface Query<T> extends Entry<T> {
	retry(): void;
	/** False when the current source can't answer this query at all. */
	supported: boolean;
}

function useEntry<T>(key: string, fetcher: ((signal: AbortSignal) => Promise<T>) | null): Query<T> {
	const sub = useCallback((fn: () => void) => subscribe(key, fn), [key]);
	const entry = useSyncExternalStore(sub, () => getEntry<T>(key));
	// The fetcher is a new closure every render but only changes with the key.
	const latest = useRef(fetcher);
	latest.current = fetcher;
	useEffect(() => {
		const f = latest.current;
		if (f) ensure(key, f, true);
	}, [key]);
	return { ...entry, supported: !!fetcher, retry: () => void refetch(key) };
}

/**
 * Rhythm charts over "today" or a single Monday look broken (one bar), so
 * short periods are widened to the last four weeks. The UI says so.
 */
export function rhythmWindow(win: PeriodWindow): { win: PeriodWindow; widened: boolean } {
	const days = (win.end - win.start) / 86_400_000;
	if (days >= 14) return { win, widened: false };
	return { win: periodWindow("last-4-weeks"), widened: true };
}

/** Runs one provider query for the current source and period. */
export function useStat<T>(name: ListQuery, opts: { limit?: number; window?: PeriodWindow } = {}): Query<T> {
	const { provider, window: appWin, rank, source } = useApp();
	const win = opts.window ?? appWin;
	const limit = opts.limit ?? 10;
	const fn = provider[name] as ((a: QueryArgs) => Promise<T>) | undefined;
	const key = `web:${source}:${name}:${win.id}:${win.start}:${rank}:${limit}`;
	return useEntry<T>(
		key,
		fn ? (signal) => (fn as (a: QueryArgs) => Promise<T>).call(provider, { window: win, rank, limit, signal }) : null,
	);
}

export function useRecent<T>(limit: number): Query<T> {
	const { provider, source } = useApp();
	const fn = provider.recent;
	return useEntry<T>(
		`web:${source}:recent:${limit}`,
		fn ? (signal) => fn.call(provider, { limit, signal }) as Promise<T> : null,
	);
}

export function useDaily<T>(days: number): Query<T> {
	const { provider, source } = useApp();
	const fn = provider.daily;
	return useEntry<T>(
		`web:${source}:daily:${days}`,
		fn ? (signal) => fn.call(provider, { days, signal }) as Promise<T> : null,
	);
}

/** After an import or a source change everything on screen loads again. */
/** Fired when stored history changes (import, delete), so counts and lists reload. */
export const DATA_CHANGED = "earprint:data-changed";

export function refreshAll(): void {
	invalidate((k) => k.startsWith("web:"));
	window.dispatchEvent(new Event(DATA_CHANGED));
}

export function errorText(err: unknown): string {
	if (err instanceof HttpError) {
		switch (err.kind) {
			case "offline":
				return "Couldn't connect. Check your internet connection.";
			case "timeout":
				return "The server took too long to answer.";
			case "rate-limited":
				return "Too many requests right now. Try again in a minute.";
			case "circuit-open":
				return "Paused after a few failed tries. Retrying shortly.";
			case "auth":
				return `${err.message}. Check the account under Sources.`;
			case "not-found":
				return `${err.message}. Check the username under Sources.`;
			default:
				return err.message;
		}
	}
	return err instanceof Error ? err.message : "Something went wrong.";
}

const OPEN = "https://open.spotify.com";

/** Link to the item in the Spotify web player, or a search when there's no uri (Last.fm). */
export function spotifyHref(uri: string | undefined, query: string): string {
	if (isPlayableUri(uri)) {
		const m = uri.match(/^spotify:([a-z]+):([A-Za-z0-9]+)$/);
		if (m) return `${OPEN}/${m[1]}/${m[2]}`;
	}
	return `${OPEN}/search/${encodeURIComponent(query)}`;
}

/** Stable brand data colour per name (brand book: Ember … Plum). */
export function toneOf(name: string): string {
	let h = 0;
	for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
	return TONES[h % TONES.length];
}

export type { Provider };
