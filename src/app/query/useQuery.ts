import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { type Asked, type Entry, ensure, getEntry, refetch, subscribe } from "./cache";

export interface QueryResult<T> extends Entry<T> {
	retry(): void;
	/**
	 * Set while the data shown was asked for with another key (another period or order) and the
	 * answer for this one is still on its way. `of` is that older question's `of`.
	 */
	old?: { of?: string };
}

const IDLE: Entry = { status: "loading", refreshing: false };

/**
 * Subscribes a component to one cached query. `key` null = disabled (the
 * widget isn't supported by the current provider, or is hidden).
 *
 * `keep` names what the data is (source + query, without period or rank).
 * While a new key with the same `keep` loads, the previous data stays up, so
 * charts move from the old values instead of dropping to a skeleton. The
 * result then says so in `old`, with the `of` (the period) the data is for.
 *
 * `saveAs` is the name the saved copy goes by (default: the key), so the
 * newest copy replaces the one from yesterday although the key has a date.
 *
 * `asked` says what time the query is about, so a saved copy never stands
 * under another date than its own.
 */
export function useQuery<T>(
	key: string | null,
	fetcher: (signal: AbortSignal) => Promise<T>,
	opts: { persist?: boolean; keep?: string; of?: string; saveAs?: string; asked?: Asked } = {},
): QueryResult<T> {
	// The latest fetcher without re-subscribing on every render.
	const fetchRef = useRef(fetcher);
	fetchRef.current = fetcher;
	const askedRef = useRef(opts.asked);
	askedRef.current = opts.asked;

	const sub = useCallback((fn: () => void) => (key ? subscribe(key, fn) : () => {}), [key]);
	const snap = useCallback(() => (key ? getEntry<T>(key) : (IDLE as Entry<T>)), [key]);
	const entry = useSyncExternalStore(sub, snap);
	const last = useRef<{ keep?: string; of?: string; entry: Entry<T> }>(undefined);
	if (entry.data !== undefined) last.current = { keep: opts.keep, of: opts.of, entry };
	const shown =
		key && entry.status === "loading" && opts.keep && last.current?.keep === opts.keep
			? { ...last.current.entry, refreshing: true, old: { of: last.current.of } }
			: entry;

	useEffect(() => {
		if (!key) return;
		ensure(
			key,
			(signal) => fetchRef.current(signal),
			opts.persist ?? true,
			opts.saveAs,
			() => askedRef.current,
		);
	}, [key, opts.persist, opts.saveAs]);

	const retry = useCallback(() => {
		if (key) void refetch(key);
	}, [key]);

	return { ...shown, retry };
}
