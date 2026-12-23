/**
 * What a genre's page needs from the plays themselves: how many of them were this genre in every
 * month, and which songs are by its artists. A genre belongs to the artist, so a play counts for
 * every genre of its artist, as in `genreStats`.
 */
import type { ArtistRecord, PlayEvent } from "../../types/play-event";
import type { GenreDetail } from "../types";
import { type Aggregate, artistKey, artistNameKey, isPlay, type TrackRow } from "./aggregate";
import { dataEnd, monthKeys, type ReadAll } from "./artist-detail";
import { leavesOutPrivate } from "./private-plays";

type Records = Map<string, Pick<ArtistRecord, "genres">>;
type Heard = Pick<PlayEvent, "artistUri" | "artistName">;

const tagged = (records: Records, uri: string | undefined, genre: string) =>
	uri !== undefined && !!records.get(uri)?.genres.includes(genre);

/** The songs of a window by artists with this genre. */
export function tracksOf(
	agg: Pick<Aggregate, "tracks" | "artists" | "artistNames">,
	records: Records,
	genre: string,
): TrackRow[] {
	const artistOf = (t: Heard) =>
		agg.artists.get(artistKey(t)) ?? agg.artists.get(agg.artistNames.get(artistNameKey(t.artistName)) ?? "");
	return [...agg.tracks.values()].filter((t) => tagged(records, artistOf(t)?.uri, genre));
}

interface ArtistMonths {
	uri: string;
	nameKey: string;
	firstPlayAt: number;
	lastPlayAt: number;
	/** Plays by "2026-12". */
	months: Map<string, number>;
}

/** Every artist's plays per month. One pass serves all genres, also when more artists get theirs later. */
export interface MonthIndex {
	/** By `artistKey`. */
	artists: Map<string, ArtistMonths>;
	/** The Spotify uri of a name, for imported plays that only have the name. */
	uris: Map<string, string>;
	/** Plays of everyone. */
	months: Map<string, number>;
	/** The last entry of all, skips and private sessions included. */
	lastEntryAt?: number;
}

export async function readMonths(read: ReadAll): Promise<MonthIndex> {
	const out: MonthIndex = { artists: new Map(), uris: new Map(), months: new Map() };
	const leavesOut = leavesOutPrivate();
	await read(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) {
			out.lastEntryAt = Math.max(out.lastEntryAt ?? e.startedAt, e.startedAt);
			if (!isPlay(e) || (leavesOut && e.incognito)) continue;
			const d = new Date(e.startedAt);
			const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
			out.months.set(month, (out.months.get(month) ?? 0) + 1);
			const key = artistKey(e);
			let a = out.artists.get(key);
			if (!a) {
				a = {
					uri: e.artistUri,
					nameKey: artistNameKey(e.artistName),
					firstPlayAt: e.startedAt,
					lastPlayAt: e.startedAt,
					months: new Map(),
				};
				out.artists.set(key, a);
				if (key !== a.nameKey && !out.uris.has(a.nameKey)) out.uris.set(a.nameKey, e.artistUri);
			}
			a.firstPlayAt = Math.min(a.firstPlayAt, e.startedAt);
			a.lastPlayAt = Math.max(a.lastPlayAt, e.startedAt);
			a.months.set(month, (a.months.get(month) ?? 0) + 1);
		}
	});
	return out;
}

/** null = no play was this genre, as far as the artists' genres are known. */
export function genreDetailOf(all: MonthIndex, records: Records, genre: string, now = Date.now()): GenreDetail | null {
	const theirs = [...all.artists].flatMap(([key, a]) =>
		tagged(records, (key === a.nameKey && all.uris.get(key)) || a.uri, genre) ? [a] : [],
	);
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
