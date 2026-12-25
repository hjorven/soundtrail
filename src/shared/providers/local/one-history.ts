/**
 * The history the pages show: the Spotify export, and with it, when the user wants that, the plays from
 * ListenBrainz that aren't in it. Without them it is the stored history as it is.
 *
 * ListenBrainz doesn't say how long anyone listened. A total of the export's times alone would look like the time
 * of all plays, so with ListenBrainz no play has a listening time and everything is counted in plays.
 */

import { mainArtist } from "../../enrichment/art-match";
import { uriMaker } from "../../io/synthetic-uris";
import { lastWriteAt } from "../../storage/play-events";
import type { PlayEvent } from "../../types/play-event";
import { ExportIndex, firstFrom, type Listen } from "./listen-match";
import { listensNote, listensStamp, storedListens } from "./listens";
import { markedStamp } from "./private-plays";
import { storedHistory } from "./stored-history";

export interface Joined {
	/** Plays only ListenBrainz has, oldest first. */
	added: PlayEvent[];
	/** Listens on ListenBrainz, and how many of them the export has as well. */
	listens: number;
	both: number;
	/** The first listen, and the last entry of the export: what is between them nobody has recorded. */
	firstListen?: number;
	exportEnd?: number;
}

async function rowsOf(listens: readonly Listen[], index: ExportIndex): Promise<PlayEvent[]> {
	const uris = uriMaker();
	const made = new Map<Listen["song"], Omit<PlayEvent, "startedAt" | "endedAt">>();
	const out: PlayEvent[] = [];
	for (const { at, song } of listens) {
		let row = made.get(song);
		if (!row) {
			const same = index.find(song)?.names;
			const by = index.artistOf(song);
			const artistName = same?.artistName ?? by?.name ?? song.credits?.[0] ?? mainArtist(song.artist);
			const albumName = same?.albumName || song.album || "";
			row = {
				trackUri: same?.trackUri ?? song.uri ?? (await uris.track(song.name, artistName, albumName)),
				trackName: same?.trackName ?? song.name,
				artistName,
				artistUri: same?.artistUri ?? by?.uri ?? (await uris.artist(artistName)),
				albumName,
				albumUri: same?.albumUri || (await uris.album(artistName, albumName)),
				albumArt: song.art,
				durationMs: song.durationMs ?? 0,
				playedMs: 0,
				type: "play",
			};
			made.set(song, row);
		}
		out.push({ ...row, startedAt: at, endedAt: at + row.durationMs });
	}
	return out;
}

async function join(): Promise<Joined> {
	const index = new ExportIndex();
	let exportEnd: number | undefined;
	const [listens] = await Promise.all([
		storedListens(),
		storedHistory.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
			index.add(rows);
			exportEnd = rows.at(-1)?.startedAt ?? exportEnd;
		}),
	]);
	const missing = index.missing(listens);
	return {
		added: await rowsOf(missing, index),
		listens: listens.length,
		both: listens.length - missing.length,
		firstListen: listens[0]?.at,
		exportEnd,
	};
}

let memory: { stamp: string; joined: Promise<Joined> } | null = null;

/** Null when only the export counts. */
export function joined(): Promise<Joined> | null {
	const listens = listensStamp();
	if (!listens) {
		memory = null;
		return null;
	}
	const stamp = `${listens}|${lastWriteAt()}|${markedStamp()}`;
	if (memory?.stamp !== stamp) {
		const mine = { stamp, joined: join() };
		memory = mine;
		mine.joined.catch(() => {
			if (memory === mine) memory = null;
		});
	}
	return memory.joined;
}

/** Changes when other plays are in the history. */
export const historyStamp = (): string => `${lastWriteAt()}|${listensStamp()}`;

/** ListenBrainz was asked up to this moment, so a day without a play until then was one without music. */
export const knownUntil = (): number | undefined => listensNote()?.at;

const untimed = (e: PlayEvent): PlayEvent => ({ ...e, playedMs: 0 });

export const oneHistory = {
	async forEachPlayEventChunk(
		start: number,
		end: number,
		onChunk: (rows: PlayEvent[]) => void | Promise<void>,
	): Promise<void> {
		const all = await joined();
		if (!all) return storedHistory.forEachPlayEventChunk(start, end, onChunk);
		const { added } = all;
		let i = firstFrom(added.length, (n) => added[n].startedAt >= start);
		const stop = firstFrom(added.length, (n) => added[n].startedAt >= end);
		await storedHistory.forEachPlayEventChunk(start, end, (rows) => {
			const out: PlayEvent[] = [];
			for (const e of rows) {
				while (i < stop && added[i].startedAt < e.startedAt) out.push(added[i++]);
				out.push(untimed(e));
			}
			return onChunk(out);
		});
		if (i < stop) await onChunk(added.slice(i, stop));
	},

	/** The newest rows, newest first. */
	async recentPlayEvents(limit: number): Promise<PlayEvent[]> {
		const [all, rows] = await Promise.all([joined(), storedHistory.recentPlayEvents(limit)]);
		if (!all) return rows;
		return [...rows.map(untimed), ...all.added.slice(-limit)].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
	},

	async newestStart(): Promise<number | undefined> {
		const [all, newest] = await Promise.all([joined(), storedHistory.newestStart()]);
		const last = all?.added.at(-1)?.startedAt;
		// Without an answer for the export there is none for both.
		return last === undefined || newest === undefined ? newest : Math.max(newest, last);
	},
};
