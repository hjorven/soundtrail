/**
 * The plays from ListenBrainz that join the Spotify export to one history. They are copied into this browser,
 * so the pages read both the same way and never wait for the network. The copy is the user's choice, belongs to
 * one account, and is brought up to date while the app is open.
 *
 * A note in localStorage says whether it is on, which every tab sees at once. The plays themselves are in the v3
 * database, apart from the export: backups, the data trail and deleting go on as if they weren't there.
 */
import { countPlayEvents } from "../../storage/play-events";
import { v3Delete, v3Get, v3Put } from "../../storage/v3-db";
import { readListens } from "../listenbrainz/all-listens";
import { readListenBrainzConfig } from "../listenbrainz/client";
import { dateKey } from "../periods";
import type { Listen, ListenedSong } from "./listen-match";

const NOTE = "soundtrail:one-history";
const KEY = "listens";
/** 2: with who sent a listen, and the artists one by one. An older copy counts until it is loaded anew. */
const VERSION = 2;
/** Looked for new plays this often. */
export const REFRESH_MS = 5 * 60_000;
/** Plays arrive late, from a phone without a network for example: this much is asked for again each time. */
const LATE_MS = 2 * 86_400_000;

interface Note {
	user: string;
	/** Changes with the plays. */
	stamp: number;
	/** When ListenBrainz was asked last: up to then everything is known. */
	at: number;
}

interface Copy {
	version: number;
	user: string;
	stamp: number;
	songs: ListenedSong[];
	/** One per play, oldest first: which of `songs`, and when. */
	of: Uint32Array;
	at: Float64Array;
}

/** The copy that counts: switched on, and of the account that is connected. */
export function listensNote(): Note | null {
	try {
		const raw = localStorage.getItem(NOTE);
		if (!raw) return null;
		const n = JSON.parse(raw) as Partial<Note> | null;
		if (typeof n?.user !== "string" || typeof n.stamp !== "number" || typeof n.at !== "number") return null;
		return readListenBrainzConfig()?.username === n.user ? { user: n.user, stamp: n.stamp, at: n.at } : null;
	} catch {
		return null;
	}
}

const writeNote = (n: Note) => localStorage.setItem(NOTE, JSON.stringify(n));

/** Both are one history now. */
export const isJoined = (): boolean => listensNote() !== null;

/** Changes whenever other listens count, "" while none do. */
export function listensStamp(): string {
	const n = listensNote();
	return n ? `${n.user}|${n.stamp}` : "";
}

function pack(user: string, stamp: number, listens: readonly Listen[]): Copy {
	const songs: ListenedSong[] = [];
	const known = new Map<string, number>();
	const of = listens.map(({ song }) => {
		const key = JSON.stringify(song);
		const at = known.get(key) ?? songs.push(song) - 1;
		known.set(key, at);
		return at;
	});
	return {
		version: VERSION,
		user,
		stamp,
		songs,
		of: Uint32Array.from(of),
		at: Float64Array.from(listens, (l) => l.at),
	};
}

const unpack = (c: Copy): Listen[] => Array.from(c.at, (at, i) => ({ at, song: c.songs[c.of[i]] }));

/** A copy that is gone or half written switches itself off. */
async function storedCopy(): Promise<Copy | undefined> {
	const n = listensNote();
	if (!n) return undefined;
	const c = await v3Get<Copy>("meta", KEY);
	// Written in another tab this moment: the note comes right after the plays.
	if (c && c.version <= VERSION && c.user === n.user && c.of.length === c.at.length) return c;
	if (listensNote()?.stamp === n.stamp) localStorage.removeItem(NOTE);
	return undefined;
}

/** Every listen of the copy, oldest first. */
export async function storedListens(): Promise<Listen[]> {
	const c = await storedCopy();
	return c ? unpack(c) : [];
}

/** Goes up with every `forgetListens`: what was being loaded then isn't wanted any more. */
let forgotten = 0;
let joining: AbortController | null = null;

/** False when the plays were not wanted any more by the time they were stored. */
async function save(user: string, listens: readonly Listen[], at: number, wanted: () => boolean): Promise<boolean> {
	const stamp = Math.max(Date.now(), (listensNote()?.stamp ?? 0) + 1);
	await v3Put("meta", pack(user, stamp, listens), KEY);
	// Another tab may have deleted the export or disconnected the account.
	const hasExport = (await countPlayEvents()) > 0;
	if (hasExport && wanted() && readListenBrainzConfig()?.username === user) {
		writeNote({ user, stamp, at });
		return true;
	}
	if (!hasExport || !listensNote()) await forgetListens();
	return false;
}

/**
 * Copies the whole account and switches the one history on. False when it was called off: by the signal, or
 * because the export was deleted or the account disconnected meanwhile.
 */
export async function joinListens(onPage: (n: number) => void, signal: AbortSignal): Promise<boolean> {
	const user = readListenBrainzConfig()?.username;
	if (!user) return false;
	const at = Date.now();
	const before = forgotten;
	const mine = new AbortController();
	joining = mine;
	const stop = AbortSignal.any([signal, mine.signal]);
	try {
		const listens = await readListens(user, 0, onPage, stop);
		return !stop.aborted && (await save(user, listens, at, () => forgotten === before && !stop.aborted));
	} catch (err) {
		if (stop.aborted) return false;
		throw err;
	} finally {
		if (joining === mine) joining = null;
	}
}

/** Switches it off, deletes the copy and stops one that is being loaded. */
export async function forgetListens(): Promise<void> {
	forgotten++;
	joining?.abort();
	localStorage.removeItem(NOTE);
	await v3Delete("meta", KEY);
}

const sameListens = (a: readonly Listen[], b: readonly Listen[]) =>
	a.length === b.length && a.every((l, i) => l.at === b[i].at && JSON.stringify(l.song) === JSON.stringify(b[i].song));

let refreshing: Promise<boolean> | null = null;

/** Looks for new plays when the last look is a while ago. True when the pages have something else to show. */
export function refreshListens(now = Date.now()): Promise<boolean> {
	const n = listensNote();
	if (!n || (now >= n.at && now - n.at < REFRESH_MS)) return Promise.resolve(false);
	refreshing ??= refresh(n, now).finally(() => {
		refreshing = null;
	});
	return refreshing;
}

async function refresh(n: Note, now: number): Promise<boolean> {
	const copy = await storedCopy();
	const have = copy ? unpack(copy) : [];
	const whole = copy?.version !== VERSION;
	const from = whole ? 0 : Math.min(n.at, have.at(-1)?.at ?? 0) - LATE_MS;
	const fresh = await readListens(n.user, from);
	// Switched off, or done by another tab meanwhile.
	const before = forgotten;
	const wanted = () => {
		const still = listensNote();
		return forgotten === before && still?.stamp === n.stamp && still.at === n.at;
	};
	if (!wanted()) return false;
	const old = have.filter((l) => l.at >= from);
	if (!whole && sameListens(old, fresh)) {
		writeNote({ ...n, at: now });
		// On a new day the one before is over: a day without music, no longer an unknown one.
		return dateKey(now) !== dateKey(n.at);
	}
	return save(n.user, [...have.filter((l) => l.at < from), ...fresh], now, wanted);
}
