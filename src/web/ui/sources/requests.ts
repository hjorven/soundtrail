/**
 * How many requests this page sent to other services since it was opened, from the browser's own
 * record of them. Counted from the start of the visit, kept nowhere.
 */
import { useSyncExternalStore } from "react";

export type Service = "spotify" | "musicbrainz" | "wikimedia" | "statsfm" | "listenbrainz" | "lastfm" | "pictures";

const HOSTS: Record<string, Service> = {
	"open.spotify.com": "spotify",
	"musicbrainz.org": "musicbrainz",
	"coverartarchive.org": "musicbrainz",
	"www.wikidata.org": "wikimedia",
	"commons.wikimedia.org": "wikimedia",
	"api.stats.fm": "statsfm",
	"api.listenbrainz.org": "listenbrainz",
	"ws.audioscrobbler.com": "lastfm",
};

/** Which service a request went to; null for Soundtrail itself. Anything unknown is a picture's server. */
export function serviceOf(address: string, own: string): Service | null {
	const url = new URL(address);
	if (!/^https?:$/.test(url.protocol) || url.host === own) return null;
	// The archive hands out both: the list of an album's pictures, and the pictures.
	if (url.host === "coverartarchive.org" && !url.pathname.startsWith("/release-group/")) return "pictures";
	return HOSTS[url.host] ?? "pictures";
}

type Counts = Partial<Record<Service, number>>;
let counts: Counts = {};
const watchers = new Set<() => void>();

if (typeof PerformanceObserver !== "undefined" && typeof location !== "undefined")
	try {
		new PerformanceObserver((list) => {
			const next = { ...counts };
			for (const e of list.getEntries()) {
				const s = serviceOf(e.name, location.host);
				if (s) next[s] = (next[s] ?? 0) + 1;
			}
			counts = next;
			for (const fn of watchers) fn();
		}).observe({ type: "resource", buffered: true });
	} catch {
		// Not every browser keeps the record: the list then shows no numbers.
	}

export const useRequests = (): Counts =>
	useSyncExternalStore(
		(fn) => {
			watchers.add(fn);
			return () => watchers.delete(fn);
		},
		() => counts,
	);
