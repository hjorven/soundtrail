/**
 * Pure aggregation over play rows. No IndexedDB here: the provider streams
 * rows in chunk by chunk and these functions fold them into counters.
 *
 * Plays (type "play", or no type on old imported rows) feed the top lists.
 * Listening time is the time of those plays; skips only feed the skip rate.
 */
import type { RankMode } from "../../settings/registry";
import type { PlayEvent } from "../../types/play-event";
import { isUnknownArtist, unknownArtist } from "../../util/unknown-artist";
import { dateKey } from "../periods";

export interface Counter {
	count: number;
	ms: number;
}

/** One song, whichever release was played. Uri, album and cover are the ones of its most played version. */
export interface TrackRow extends Counter {
	key: string;
	uri: string;
	name: string;
	artistName: string;
	artistUri: string;
	albumName: string;
	albumUri: string;
	image?: string;
}

export interface ArtistRow extends Counter {
	key: string;
	uri: string;
	name: string;
}

export interface AlbumRow extends Counter {
	key: string;
	uri: string;
	name: string;
	artistName: string;
	image?: string;
	/** A Spotify track on the album, for looking up its cover. */
	trackUri?: string;
}

export interface Aggregate {
	plays: number;
	skips: number;
	/** Plays from private sessions in this window, counted or left out. */
	privatePlays: number;
	durationMs: number;
	/** By `songKey`. */
	tracks: Map<string, TrackRow>;
	/** Plays per version of a song, by its uri. */
	versions: Map<string, number>;
	artists: Map<string, ArtistRow>;
	albums: Map<string, AlbumRow>;
	/** Name key -> the key that name's rows are counted under (see `slot`). */
	artistNames: Map<string, string>;
	albumNames: Map<string, string>;
	hourCounts: number[];
	hourMs: number[];
	weekdayCounts: number[];
	weekdayMs: number[];
	days: Set<string>;
}

export function emptyAggregate(): Aggregate {
	return {
		plays: 0,
		skips: 0,
		privatePlays: 0,
		durationMs: 0,
		tracks: new Map(),
		versions: new Map(),
		artists: new Map(),
		albums: new Map(),
		artistNames: new Map(),
		albumNames: new Map(),
		hourCounts: Array(24).fill(0),
		hourMs: Array(24).fill(0),
		weekdayCounts: Array(7).fill(0),
		weekdayMs: Array(7).fill(0),
		days: new Set(),
	};
}

export const isPlay = (e: PlayEvent) => e.type !== "skip";

/**
 * Imported rows have no Spotify artist or album id (Spotify's history only
 * has names), just a stand-in uri or none. They are keyed by name, and join
 * the real artist or album of the same name when one is in the data.
 */
const isStandIn = (uri: string) => !uri || uri.startsWith("listening-stats:");

/** Case and spaces around a name don't matter, in lists as on the pages of one song, album or artist. */
export const nameKey = (name: string) => name.trim().toLowerCase();

/** Songs without an artist got a name in the language of their import: in every language it is the same nobody. */
export const creditKey = (artistName: string) => (isUnknownArtist(artistName) ? "unknown artist" : nameKey(artistName));

/** An artist's name as it is shown. */
const creditOf = (artistName: string) => (isUnknownArtist(artistName) ? unknownArtist() : artistName.trim());

export const artistNameKey = (name: string) => `name:${creditKey(name)}`;
const albumNameKey = (e: PlayEvent) => `name:${nameKey(e.albumName)}|${creditKey(e.artistName)}`;

export const artistKey = (e: Pick<PlayEvent, "artistUri" | "artistName">) =>
	isStandIn(e.artistUri) ? artistNameKey(e.artistName) : e.artistUri;

/**
 * One song has a Spotify id per release (single, album, sampler), so songs are counted by title
 * and artist, as on the artist page. "Live" or "Remix" is part of the title and stays its own song.
 */
export const songKey = (e: Pick<PlayEvent, "trackName" | "artistName">) =>
	`song:${nameKey(e.trackName)}|${creditKey(e.artistName)}`;

/**
 * The key a row is counted under. Rows with a stand-in uri go to the real
 * entry of the same name if one exists; when the first real one shows up
 * after them, their counts move over to it.
 */
function slot<T extends Counter & { key: string; uri: string }>(
	map: Map<string, T>,
	names: Map<string, string>,
	uri: string,
	nameKey: string,
): string {
	const known = names.get(nameKey);
	if (isStandIn(uri)) {
		if (known === undefined) names.set(nameKey, nameKey);
		return known ?? nameKey;
	}
	if (known === nameKey) {
		const old = map.get(nameKey);
		map.delete(nameKey);
		if (old) {
			const real = map.get(uri);
			if (real) {
				real.count += old.count;
				real.ms += old.ms;
			} else map.set(uri, { ...old, uri, key: uri });
		}
	}
	if (known === undefined || known === nameKey) names.set(nameKey, uri);
	return uri;
}

/** `leaveOutPrivate`: plays from private sessions are only counted as such, nowhere else. */
export function addRows(agg: Aggregate, rows: PlayEvent[], leaveOutPrivate = false): void {
	// The rows come in order, so most are from the day of the one before: its name is made once.
	let day = -1;
	for (const e of rows) {
		if (e.incognito && isPlay(e)) agg.privatePlays++;
		if (e.incognito && leaveOutPrivate) continue;
		const ms = Math.max(0, e.playedMs || 0);
		// Listening time is the time of plays, as in every list and on artist pages;
		// the seconds of a skip count toward the skip rate only.
		if (!isPlay(e)) {
			agg.skips++;
			continue;
		}
		agg.plays++;
		agg.durationMs += ms;
		const d = new Date(e.startedAt);
		const hour = d.getHours();
		agg.hourCounts[hour]++;
		agg.hourMs[hour] += ms;
		const wd = (d.getDay() + 6) % 7;
		agg.weekdayCounts[wd]++;
		agg.weekdayMs[wd] += ms;
		const today = (d.getFullYear() * 12 + d.getMonth()) * 31 + d.getDate();
		if (today !== day) agg.days.add(dateKey(e.startedAt));
		day = today;

		const key = songKey(e);
		const version = (agg.versions.get(e.trackUri) ?? 0) + 1;
		agg.versions.set(e.trackUri, version);
		let t = agg.tracks.get(key);
		if (!t || (t.uri !== e.trackUri && version > (agg.versions.get(t.uri) ?? 0))) {
			t = {
				key,
				uri: e.trackUri,
				name: e.trackName.trim(),
				artistName: creditOf(e.artistName),
				artistUri: e.artistUri,
				albumName: e.albumName,
				albumUri: e.albumUri,
				image: e.albumArt,
				count: t?.count ?? 0,
				ms: t?.ms ?? 0,
			};
			agg.tracks.set(key, t);
		}
		t.count++;
		t.ms += ms;
		if (!t.image && t.uri === e.trackUri) t.image = e.albumArt;

		const ak = slot(agg.artists, agg.artistNames, e.artistUri, artistNameKey(e.artistName));
		const a = agg.artists.get(ak);
		if (a) {
			a.count++;
			a.ms += ms;
		} else agg.artists.set(ak, { key: ak, uri: e.artistUri, name: creditOf(e.artistName), count: 1, ms });

		// Imports give every row a stand-in album uri, so only the name tells if the album is known.
		if (e.albumName.trim()) {
			const bk = slot(agg.albums, agg.albumNames, e.albumUri, albumNameKey(e));
			const b = agg.albums.get(bk);
			if (b) {
				b.count++;
				b.ms += ms;
				if (!b.image && e.albumArt) b.image = e.albumArt;
				if (!b.trackUri && e.trackUri.startsWith("spotify:track:")) b.trackUri = e.trackUri;
			} else {
				agg.albums.set(bk, {
					key: bk,
					uri: e.albumUri,
					name: e.albumName.trim(),
					artistName: creditOf(e.artistName),
					image: e.albumArt,
					trackUri: e.trackUri.startsWith("spotify:track:") ? e.trackUri : undefined,
					count: 1,
					ms,
				});
			}
		}
	}
}

/** Sorted by the rank mode, ties broken by the other measure, then name. */
export function ranked<T extends Counter & { name: string }>(items: Iterable<T>, rank: RankMode, limit: number): T[] {
	const primary = rank === "minutes" ? "ms" : "count";
	const secondary = rank === "minutes" ? "count" : "ms";
	return [...items]
		.sort((a, b) => b[primary] - a[primary] || b[secondary] - a[secondary] || a.name.localeCompare(b.name))
		.slice(0, limit);
}

/** Days in a row with at least one play, ending today (or yesterday, if today has none yet). */
export function streakFrom(days: Set<string>, now: number): number {
	const d = new Date(now);
	let cursor = new Date(d.getFullYear(), d.getMonth(), d.getDate());
	if (!days.has(dateKey(cursor.getTime())))
		cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
	let n = 0;
	while (days.has(dateKey(cursor.getTime()))) {
		n++;
		cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
	}
	return n;
}
