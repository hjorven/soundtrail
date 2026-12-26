/**
 * Which plays from ListenBrainz the Spotify export doesn't have yet, so that both together count every play once.
 *
 * Both write down the same listening in their own way: the export notes when a play ended and how long it ran
 * without its pauses. ListenBrainz has when it began from most apps but when it ended from Spotify, and with two
 * apps connected both. The names can differ by an edition note or a guest. A listen is therefore matched with an
 * entry of the export, one with one, first by song and then by the moment. Only what finds no partner is added.
 * When in doubt it is left out: a play that is missing is a smaller mistake than one that counts twice.
 */
import { looseName, mainArtist, titleParts } from "../../enrichment/art-match";
import type { PlayEvent } from "../../types/play-event";

/** What every play of one song on ListenBrainz has in common. */
export interface ListenedSong {
	/** Its Spotify track, when ListenBrainz knows it. */
	uri?: string;
	name: string;
	artist: string;
	/** The artists one by one, as the app sent them or as MusicBrainz credits them. */
	credits?: string[];
	album?: string;
	art?: string;
	durationMs?: number;
	/** The app or service that told ListenBrainz. */
	sentBy?: string;
}

export interface Listen {
	/** When it began or, from some apps, ended (ms). */
	at: number;
	song: ListenedSong;
}

/** The names of a song as the export writes them. */
type Names = Pick<PlayEvent, "trackUri" | "trackName" | "artistName" | "artistUri" | "albumName" | "albumUri">;

/** Both can be this far apart for the same play: a pause isn't in the export's times, and phones send late. */
const SAME_SONG_MS = 3 * 3_600_000;
/** ListenBrainz gets some plays a moment before the export has them begin. */
const EARLY_MS = 30_000;
/** A connected Spotify account: its listens have the time a play ended, other apps send when it began. */
const SENDS_THE_END = "listenbrainz";
/** That end can be this long after the one in the export. */
const AFTER_END_MS = 30_000;
/** Nobody hears a song twice within this time: it was sent twice. */
const SENT_TWICE_MS = 30_000;
/** One app sends the beginning of a play, another its end: the song and a pause lie between the two. */
const PAUSE_MS = 5 * 60_000;

/** Title and artist without what is only written differently; "live" stays another recording. */
export function songId(title: string, artist: string): string {
	const { core, live } = titleParts(title);
	return `${live ? "live:" : ""}${looseName(core)}|${looseName(mainArtist(artist))}`;
}

/** Who a listen can be by, the best guess first. */
function artistsOf({ artist, credits }: ListenedSong): string[] {
	if (credits?.length) return [...new Set([artist, credits[0], mainArtist(artist)])];
	// Spotify's names come as "First, Second"; the export only has the first. A name can have a comma of its own,
	// so the longest comes first.
	const names = artist.split(", ");
	return [...new Set([artist, mainArtist(artist), ...names.map((_, i) => names.slice(0, -i || undefined).join(", "))])];
}

/** The one artist a song is listed under when the export doesn't know any of them. */
export const firstArtist = ({ artist, credits }: ListenedSong): string => credits?.[0] ?? mainArtist(artist);

/** Leaves out what a second app has sent of a play that is there already. */
function onePerPlay(listens: readonly Listen[], idOf: (song: ListenedSong) => string): Listen[] {
	/** The last plays of a song, each with the apps that have sent it. */
	const plays = new Map<string, { at: number; length?: number; by: string; sentBy: Set<string> }[]>();
	return listens.filter(({ at, song }) => {
		const id = idOf(song);
		const by = song.sentBy ?? "";
		const length = song.durationMs;
		const last = (plays.get(id) ?? []).filter(
			(p) => at - p.at <= Math.max(p.length ?? 0, length ?? 0) + (p.length || length ? PAUSE_MS : 2 * PAUSE_MS),
		);
		// On repeat, the end of one play and the beginning of the next come at once: each belongs to the oldest
		// play its app hasn't sent yet.
		const same = last.find((p) => !p.sentBy.has(by)) ?? last.find((p) => at - p.at < SENT_TWICE_MS && p.by === by);
		plays.set(id, last);
		if (same) same.sentBy.add(by);
		else last.push({ at, length, by, sentBy: new Set([by]) });
		return !same;
	});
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
		const ids = new Map<ListenedSong, string>();
		const idOf = (song: ListenedSong) => {
			let id = ids.get(song);
			if (id === undefined) {
				id = this.find(song)?.id ?? songId(song.name, firstArtist(song));
				ids.set(song, id);
			}
			return id;
		};
		/** For the entries that found their listen: the apps that have sent it. */
		const sentBy = new Map<number, Set<string>>();
		const open: Listen[] = [];
		for (const l of onePerPlay(listens, idOf)) {
			const rows = this.rowsOf.get(idOf(l.song)) ?? [];
			const row = this.nearest(rows, l.at, used);
			const by = l.song.sentBy ?? "";
			if (row !== undefined) {
				used[row] = 1;
				sentBy.set(row, new Set([by]));
			} else if (!this.sentAgain(rows, l.at, by, sentBy)) open.push(l);
		}
		// Another name for a play the export has at that very moment. Skips don't count here: right after one,
		// something else can really have been playing.
		return open.filter((l) => {
			const row = this.runningAt(l, used);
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

	/** After a long pause one app's beginning and another's end are far apart; the entry still tells they are one play. */
	private sentAgain(rows: readonly number[], at: number, by: string, sentBy: Map<number, Set<string>>): boolean {
		const after = firstFrom(rows.length, (i) => this.start[rows[i]] > at + EARLY_MS);
		for (let i = after - 1; i >= 0 && at < this.end[rows[i]] + AFTER_END_MS; i--) {
			const apps = sentBy.get(rows[i]);
			if (!apps || apps.has(by)) continue;
			apps.add(by);
			return true;
		}
		return false;
	}

	/** A play of the export that nothing was matched with and that ran, or just ended, at this moment. */
	private runningAt({ at, song }: Listen, used: Uint8Array): number | undefined {
		const late = song.sentBy === SENDS_THE_END ? AFTER_END_MS : 0;
		const after = firstFrom(this.start.length, (i) => this.start[i] > at + EARLY_MS);
		let first: number | undefined;
		// The earliest one: the next play begins as this one ends, and has a listen of its own.
		for (let i = after - 1; i >= 0 && this.start[i] > at - SAME_SONG_MS; i--)
			if (!used[i] && this.isPlay[i] && at < this.end[i] + late) first = i;
		return first;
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
