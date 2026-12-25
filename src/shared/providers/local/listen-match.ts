/**
 * Which plays from ListenBrainz the Spotify export doesn't have yet, so that both together count every play once.
 *
 * Both write down the same listening in their own way: the export notes when a play ended and how long it ran
 * without its pauses, ListenBrainz when it began, and the names can differ by an edition note or a guest. A listen
 * is therefore matched with an entry of the export, one with one, first by song and then by the moment. Only what
 * finds no partner is added. When in doubt it is left out: a play that is missing is a smaller mistake than one
 * that counts twice.
 */
import { looseName, mainArtist, titleParts } from "../../enrichment/art-match";
import type { PlayEvent } from "../../types/play-event";

/** What every play of one song on ListenBrainz has in common. */
export interface ListenedSong {
	/** Its Spotify track, when ListenBrainz knows it. */
	uri?: string;
	name: string;
	artist: string;
	/** The credited artists one by one, when ListenBrainz knows them. */
	credits?: string[];
	album?: string;
	art?: string;
	durationMs?: number;
}

export interface Listen {
	/** When it began (ms). */
	at: number;
	song: ListenedSong;
}

/** The names of a song as the export writes them. */
type Names = Pick<PlayEvent, "trackUri" | "trackName" | "artistName" | "artistUri" | "albumName" | "albumUri">;

/** Both can be this far apart for the same play: a pause isn't in the export's times, and phones send late. */
const SAME_SONG_MS = 3 * 3_600_000;
/** ListenBrainz gets some plays a moment before the export has them begin. */
const EARLY_MS = 30_000;
/** Nobody hears a song twice within this time: two apps have sent the same play. */
const SENT_TWICE_MS = 30_000;

/** Title and artist without what is only written differently; "live" stays another recording. */
export function songId(title: string, artist: string): string {
	const { core, live } = titleParts(title);
	return `${live ? "live:" : ""}${looseName(core)}|${looseName(mainArtist(artist))}`;
}

/** Who a listen can be by, the best guess first. */
function artistsOf({ artist, credits }: ListenedSong): string[] {
	// Spotify's names come as "First, Second"; the export only has the first.
	return [...new Set([artist, credits?.[0] ?? "", mainArtist(artist), artist.split(", ")[0]])].filter(Boolean);
}

export class ExportIndex {
	private start: number[] = [];
	private end: number[] = [];
	private isPlay: boolean[] = [];
	private rowsOf = new Map<string, number[]>();
	private byUri = new Map<string, { id: string; names: Names }>();
	private byId = new Map<string, Names>();
	private artists = new Map<string, { name: string; uri: string }>();

	/** Entries of the export, skips included, in order of their start. */
	add(rows: readonly PlayEvent[]): void {
		for (const e of rows) {
			const key = `${e.trackUri}|${e.trackName}|${e.artistName}`;
			let known = this.byUri.get(key);
			if (!known) {
				known = { id: songId(e.trackName, e.artistName), names: e };
				this.byUri.set(key, known);
				if (!this.byUri.has(e.trackUri)) this.byUri.set(e.trackUri, known);
				if (!this.byId.has(known.id)) this.byId.set(known.id, e);
				const artist = looseName(e.artistName);
				if (!this.artists.has(artist)) this.artists.set(artist, { name: e.artistName, uri: e.artistUri });
			}
			const i = this.start.push(e.startedAt) - 1;
			this.end.push(Math.max(e.endedAt, e.startedAt));
			this.isPlay.push(e.type !== "skip");
			const rows = this.rowsOf.get(known.id);
			if (rows) rows.push(i);
			else this.rowsOf.set(known.id, [i]);
		}
	}

	/** The song in the export's words, so it is one line in every list; undefined when the export doesn't have it. */
	find(song: ListenedSong): { id: string; names: Names } | undefined {
		const same = song.uri ? this.byUri.get(song.uri) : undefined;
		if (same) return same;
		for (const artist of artistsOf(song)) {
			const id = songId(song.name, artist);
			const names = this.byId.get(id);
			if (names) return { id, names };
		}
		return undefined;
	}

	/** An artist of the export among those of the song: its name and its uri, which genres hang on. */
	artistOf(song: ListenedSong): { name: string; uri: string } | undefined {
		for (const artist of artistsOf(song)) {
			const known = this.artists.get(looseName(artist));
			if (known) return known;
		}
		return undefined;
	}

	/** The listens that are in no entry, in the order they came in (oldest first). */
	missing(listens: readonly Listen[]): Listen[] {
		const used = new Uint8Array(this.start.length);
		const lastAt = new Map<string, number>();
		const ids = new Map<ListenedSong, string>();
		const open: Listen[] = [];
		for (const l of listens) {
			let id = ids.get(l.song);
			if (id === undefined) {
				id = this.find(l.song)?.id ?? songId(l.song.name, artistsOf(l.song)[0] ?? "");
				ids.set(l.song, id);
			}
			const before = lastAt.get(id);
			if (before !== undefined && l.at - before < SENT_TWICE_MS) continue;
			lastAt.set(id, l.at);
			const row = this.nearest(this.rowsOf.get(id) ?? [], l.at, used);
			if (row === undefined) open.push(l);
			else used[row] = 1;
		}
		// Another name for a play the export has at that very moment. Skips don't count here: right after one,
		// something else can really have been playing.
		return open.filter((l) => {
			const row = this.runningAt(l.at, used);
			if (row !== undefined) used[row] = 1;
			return row === undefined;
		});
	}

	/** The free entry of a song closest to a moment. */
	private nearest(rows: readonly number[], at: number, used: Uint8Array): number | undefined {
		const from = firstFrom(rows.length, (i) => this.start[rows[i]] >= at);
		let best: number | undefined;
		let gap = SAME_SONG_MS;
		for (const step of [-1, 1])
			for (let i = step < 0 ? from - 1 : from; i >= 0 && i < rows.length; i += step) {
				const row = rows[i];
				const away = Math.max(this.start[row] - at, at - this.end[row], 0);
				if (Math.abs(this.start[row] - at) > 2 * SAME_SONG_MS) break;
				if (used[row] || away > gap || (away === gap && best !== undefined)) continue;
				best = row;
				gap = away;
			}
		return best;
	}

	/** A play of the export that nothing was matched with and that ran at this moment. */
	private runningAt(at: number, used: Uint8Array): number | undefined {
		const after = firstFrom(this.start.length, (i) => this.start[i] > at + EARLY_MS);
		for (let i = after - 1; i >= 0 && this.start[i] > at - SAME_SONG_MS; i--)
			if (!used[i] && this.isPlay[i] && at < this.end[i]) return i;
		return undefined;
	}
}

/** The first index of `n` for which `is` holds, when it holds for all after it. */
export function firstFrom(n: number, is: (i: number) => boolean): number {
	let lo = 0;
	let hi = n;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (is(mid)) hi = mid;
		else lo = mid + 1;
	}
	return lo;
}
