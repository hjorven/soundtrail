/** Switches the one history of Spotify export and ListenBrainz on and off, and keeps its plays up to date. */
import { useEffect, useSyncExternalStore } from "react";
import { useApp } from "../../../app/state";
import { forgetListens, joinListens, refreshListens } from "../../../shared/providers/local/listens";
import { errorText, refreshAll } from "../data";
import { sourcesJoined } from "./upkeep";

interface JoinState {
	/** Loading the plays: how many there are so far. */
	loading: number | null;
	error?: string;
}

let state: JoinState = { loading: null };
let running: AbortController | null = null;
const subs = new Set<() => void>();
function set(next: JoinState): void {
	state = next;
	for (const fn of subs) fn();
}

export const useJoin = (): JoinState =>
	useSyncExternalStore(
		(fn) => {
			subs.add(fn);
			return () => subs.delete(fn);
		},
		() => state,
	);

/** True when both are one history now. It goes on when the page is left; `stopJoining` ends it. */
export async function startJoining(): Promise<boolean> {
	if (running) return false;
	const mine = new AbortController();
	running = mine;
	set({ loading: 0 });
	try {
		await joinListens((loading) => running === mine && set({ loading }), mine.signal);
		sourcesJoined();
		set({ loading: null });
		return true;
	} catch (err) {
		set({ loading: null, error: mine.signal.aborted ? undefined : errorText(err) });
		return false;
	} finally {
		running = null;
	}
}

export const stopJoining = (): void => running?.abort();

export async function endJoining(): Promise<void> {
	await forgetListens();
	set({ loading: null });
	sourcesJoined();
}

/** Asks ListenBrainz for new plays every few minutes while the page can be seen. */
export function useFreshListens(): void {
	const { now } = useApp();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `now` is the clock this runs by
	useEffect(() => {
		if (document.hidden || navigator.onLine === false) return;
		refreshListens().then(
			(changed) => changed && refreshAll(),
			// Tried again in a minute. Until then the pages say how far the numbers reach.
			() => {},
		);
	}, [now]);
}
