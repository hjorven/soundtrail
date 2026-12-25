/**
 * What a genre's page needs from the plays themselves: how many of them were this genre in every
 * month, and which songs are by its artists. A genre belongs to the artist, so a play counts for
 * every genre of its artist, as in `genreStats`.
 */
import type { ArtistRecord } from "../../types/play-event";
import type { GenreDetail } from "../types";
import { type Aggregate, artistNameKey, isPlay, isStandIn, type TrackRow } from "./aggregate";
import { dataEnd, monthKeys, type ReadAll } from "./artist-detail";
import { latest } from "./coverage";
import { leavesOutPrivate } from "./private-plays";

type Records = Map<string, Pick<ArtistRecord, "genres">>;

const tagged = (records: Records, uri: string | undefined, genre: string) =>
	uri !== undefined && !!records.get(uri)?.genres.includes(genre);

/** The songs of a window by artists with this genre. */
export function tracksOf(agg: Pick<Aggregate, "tracks" | "artists">, records: Records, genre: string): TrackRow[] {
	return [...agg.tracks.values()].filter((t) =>
		tagged(records, agg.artists.get(artistNameKey(t.artistName))?.uri, genre),
	);
}

interface ArtistMonths {
	/** The first real one, as in the lists. */
	uri: string;
	firstPlayAt: number;
	lastPlayAt: number;
	/** Plays by "2026-12". */
	months: Map<string, number>;
}

/** Every artist's plays per month. One pass serves all genres, also when more artists get theirs later. */
export interface MonthIndex {
	/** By `artistNameKey`. */
	artists: Map<string, ArtistMonths>;
	/** Plays of everyone. */
	months: Map<string, number>;
	/** The last entry of all, skips and private sessions included. */
	lastEntryAt?: number;
}

export async function readMonths(read: ReadAll): Promise<MonthIndex> {
	const out: MonthIndex = { artists: new Map(), months: new Map() };
	const leavesOut = leavesOutPrivate();
	await read(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) {
			out.lastEntryAt = Math.max(out.lastEntryAt ?? e.startedAt, e.startedAt);
			if (!isPlay(e) || (leavesOut && e.incognito)) continue;
			const d = new Date(e.startedAt);
			const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
			out.months.set(month, (out.months.get(month) ?? 0) + 1);
			const key = artistNameKey(e.artistName);
			let a = out.artists.get(key);
			if (!a) {
				a = {
					uri: e.artistUri,
					firstPlayAt: e.startedAt,
					lastPlayAt: e.startedAt,
					months: new Map(),
				};
				out.artists.set(key, a);
			} else if (isStandIn(a.uri) && !isStandIn(e.artistUri)) a.uri = e.artistUri;
			a.firstPlayAt = Math.min(a.firstPlayAt, e.startedAt);
			a.lastPlayAt = Math.max(a.lastPlayAt, e.startedAt);
			a.months.set(month, (a.months.get(month) ?? 0) + 1);
		}
	});
	out.lastEntryAt = latest(out.lastEntryAt, read.knownUntil?.());
	return out;
}

/** null = no play was this genre, as far as the artists' genres are known. */
export function genreDetailOf(all: MonthIndex, records: Records, genre: string, now = Date.now()): GenreDetail | null {
	const theirs = [...all.artists.values()].filter((a) => tagged(records, a.uri, genre));
	if (!theirs.length) return null;
	const firstPlayAt = theirs.reduce((min, a) => Math.min(min, a.firstPlayAt), Number.POSITIVE_INFINITY);
	const lastPlayAt = theirs.reduce((max, a) => Math.max(max, a.lastPlayAt), 0);
	const dataUntil = dataEnd(all.lastEntryAt, now);
	const first = new Date(firstPlayAt);
	const quarter = new Date(first.getFullYear(), first.getMonth() - (first.getMonth() % 3), 1).getTime();
	const earlier = monthKeys(quarter, firstPlayAt).slice(0, -1);
	return {
		firstPlayAt,
		lastPlayAt,
		dataUntil,
		months: monthKeys(firstPlayAt, Math.max(dataUntil ?? now, lastPlayAt)).map((key) => ({
			key,
			count: theirs.reduce((sum, a) => sum + (a.months.get(key) ?? 0), 0),
			of: all.months.get(key) ?? 0,
		})),
		before: earlier.reduce((sum, key) => sum + (all.months.get(key) ?? 0), 0),
	};
}
