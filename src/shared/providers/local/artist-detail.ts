/**
 * Everything one artist's page shows, from the plays themselves: totals, every month and day
 * with plays, the moments worth a mark on the trail, songs and albums.
 */
import { IS_WEB } from "../../constants/env";
import type { PlayEvent } from "../../types/play-event";
import { dateKey } from "../periods";
import { type ArtistDetail, isPlayableUri } from "../types";
import { isPlay } from "./aggregate";
import { leavesOutPrivate } from "./private-plays";

const DAY = 86_400_000;
/** Plays worth a mark of their own. */
const MILESTONES = [100, 1000, 10_000];
/** A first play this soon after the data begins says when the data begins, not when you found the artist. */
const DATA_START_DAYS = 30;
const MAX_TRACKS = 10;
const MAX_ALBUMS = 8;

export type ReadAll = (start: number, end: number, onChunk: (rows: PlayEvent[]) => void) => Promise<void>;

export interface ArtistPlays {
	/** The artist's plays, oldest first. */
	plays: PlayEvent[];
	/** How often theirs was skipped. */
	skips: number;
	/** Of the whole history, with skips and with private sessions that are left out: how far the data reaches. */
	firstEntryAt?: number;
	lastEntryAt?: number;
	/** The first entry that counts. */
	firstCountedAt?: number;
	/** Listening time of everyone's plays. */
	totalMs: number;
}

export const nameKey = (name: string) => name.trim().toLowerCase();
const listened = (e: PlayEvent) => Math.max(0, e.playedMs || 0);

/** One pass over the history, keeping the plays that count and that `isTheirs` picks. `read` gives every row. */
export async function readPlays(read: ReadAll, isTheirs: (e: PlayEvent) => boolean): Promise<ArtistPlays> {
	const out: ArtistPlays = { plays: [], skips: 0, totalMs: 0 };
	const leavesOut = leavesOutPrivate();
	await read(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) {
			out.firstEntryAt = Math.min(out.firstEntryAt ?? e.startedAt, e.startedAt);
			out.lastEntryAt = Math.max(out.lastEntryAt ?? e.startedAt, e.startedAt);
			if (leavesOut && e.incognito) continue;
			out.firstCountedAt = Math.min(out.firstCountedAt ?? e.startedAt, e.startedAt);
			if (!isPlay(e)) {
				if (isTheirs(e)) out.skips++;
				continue;
			}
			out.totalMs += listened(e);
			if (isTheirs(e)) out.plays.push(e);
		}
	});
	out.plays.sort((a, b) => a.startedAt - b.startedAt);
	return out;
}

/** Case and spaces around the name don't matter. */
export function readArtist(read: ReadAll, name: string): Promise<ArtistPlays> {
	const want = nameKey(name);
	return readPlays(read, (e) => nameKey(e.artistName) === want);
}

/** Every month from one moment to another, so quiet months show as gaps. */
export function monthKeys(from: number, to: number): string[] {
	const keys: string[] = [];
	const last = dateKey(to).slice(0, 7);
	const d = new Date(from);
	for (let i = 0; ; i++) {
		const key = dateKey(new Date(d.getFullYear(), d.getMonth() + i, 1).getTime()).slice(0, 7);
		if (key > last) return keys;
		keys.push(key);
	}
}

/**
 * An export ends somewhere; the months after it are unknown, not quiet. The desktop app records
 * plays as they happen, so there they were quiet.
 */
export const dataEnd = (lastEntryAt: number | undefined, now: number): number | undefined =>
	IS_WEB && lastEntryAt !== undefined && now - lastEntryAt > DAY ? lastEntryAt : undefined;

export function artistDetailOf(h: ArtistPlays, now = Date.now()): ArtistDetail | null {
	const { plays } = h;
	if (!plays.length) return null;
	const first = plays[0];
	const last = plays[plays.length - 1];
	const months = new Map<string, number>();
	const days = new Map<string, { date: string; count: number; durationMs: number }>();
	const tracks = new Map<string, ArtistDetail["tracks"][number]>();
	const albums = new Map<string, NonNullable<ArtistDetail["albums"]>[number]>();
	let durationMs = 0;
	for (const e of plays) {
		const ms = listened(e);
		durationMs += ms;
		const date = dateKey(e.startedAt);
		const month = date.slice(0, 7);
		months.set(month, (months.get(month) ?? 0) + 1);
		const day = days.get(date);
		if (day) {
			day.count++;
			day.durationMs += ms;
		} else days.set(date, { date, count: 1, durationMs: ms });

		const track = tracks.get(e.trackName.toLowerCase());
		if (track) track.count++;
		else
			tracks.set(e.trackName.toLowerCase(), {
				uri: e.trackUri,
				name: e.trackName,
				count: 1,
				image: e.albumArt,
				albumName: e.albumName || undefined,
			});

		if (!e.albumName) continue;
		const album = albums.get(e.albumName.toLowerCase());
		if (album) {
			album.count++;
			album.image ??= e.albumArt;
		} else
			albums.set(e.albumName.toLowerCase(), {
				uri: e.albumUri,
				trackUri: isPlayableUri(e.trackUri) ? e.trackUri : undefined,
				name: e.albumName,
				count: 1,
				image: e.albumArt,
			});
	}
	const dataUntil = dataEnd(h.lastEntryAt, now);
	const byCount = (a: { count: number }, b: { count: number }) => b.count - a.count;
	return {
		plays: plays.length,
		durationMs,
		timeShare: h.totalMs > 0 ? durationMs / h.totalMs : undefined,
		firstPlayAt: first.startedAt,
		firstTrack: first.trackName,
		startsWithData: h.firstCountedAt !== undefined && first.startedAt - h.firstCountedAt < DATA_START_DAYS * DAY,
		lastPlayAt: last.startedAt,
		lastTrack: last.trackName,
		dataUntil,
		dataFrom: h.firstEntryAt,
		milestones: MILESTONES.filter((n) => n <= plays.length).map((n) => ({
			n,
			at: plays[n - 1].startedAt,
			track: plays[n - 1].trackName,
		})),
		// A clock set ahead can stamp a play after "now"; its month still belongs to the trail.
		months: monthKeys(first.startedAt, Math.max(dataUntil ?? now, last.startedAt)).map((key) => ({
			key,
			count: months.get(key) ?? 0,
		})),
		days: [...days.values()],
		tracks: [...tracks.values()].sort(byCount).slice(0, MAX_TRACKS),
		albums: [...albums.values()].sort(byCount).slice(0, MAX_ALBUMS),
	};
}
