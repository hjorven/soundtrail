/**
 * Plays from Spotify's private sessions. They count like any other until the user leaves them out;
 * then no list, number, card, link or picture search sees them. The data trail and backups keep
 * them: both show or hold what the file says.
 *
 * Whatever reads plays for a page goes through `counted`.
 */
import { V3_PREFIX } from "../../constants/storage-keys";
import type { TrailLedger } from "../../io/data-trail";
import { getSetting } from "../../settings/registry";
import { trailEntries } from "../../storage/data-trail";
import { forgetFastHistory } from "../../storage/fast-history";
import { txDone } from "../../storage/idb";
import { forEachPlayEventChunk, lastWriteAt } from "../../storage/play-events";
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";
import { isPlay } from "./aggregate";

export const leavesOutPrivate = (): boolean => !getSetting("countPrivate");

/** The rows the pages count. */
export const counted = (rows: PlayEvent[]): PlayEvent[] =>
	leavesOutPrivate() ? rows.filter((e) => !e.incognito) : rows;

/** "<state of the history that was looked at>:<when rows were last marked>" */
const MARKED_KEY = `${V3_PREFIX}private-marked`;

function marked(): { of: string; at: string } {
	try {
		const [of, at = ""] = (localStorage.getItem(MARKED_KEY) ?? "").split(":");
		return { of, at };
	} catch {
		return { of: "", at: "" };
	}
}

/** Changes when stored rows were marked as private. */
export const markedStamp = (): string => marked().at;

/** Changes when other plays count although none was added: the switch was used, or old rows were marked. */
export const privateStamp = (): string => `${leavesOutPrivate()}|${markedStamp()}`;

/** Where the ledger keeps the private session switch (see DataTrailCollector): 2 = on. */
const isPrivateEntry = (l: TrailLedger, i: number) => ((l.flags[i] >> 6) & 3) === 2;

const sameSong = (row: PlayEvent, item: TrailLedger["items"][number]) =>
	(item.uri !== "" && row.trackUri === item.uri) || row.trackName.trim().slice(0, 160) === item.title;

const PER_WRITE = 200;

/**
 * Plays imported before 12/2026 don't say whether they were private, and importing the same file
 * again skips them as duplicates. The data trail's entries do say it, so the plays get it from
 * there. Runs once per stored history; `again` after an import, which may have brought entries for
 * plays that were already here. Returns how many plays were marked.
 */
export async function markPrivatePlays(again = false): Promise<number> {
	const written = lastWriteAt();
	if (!written || (!again && marked().of === String(written))) return 0;
	const { entries } = await trailEntries();
	const found: number[] = [];
	if (entries)
		for (let i = 0; i < entries.ts.length; i++)
			if (isPrivateEntry(entries, i) && entries.items[entries.item[i]]?.kind === "track") found.push(i);
	let n = 0;
	const db = await getV2Db();
	for (let from = 0; entries && from < found.length; from += PER_WRITE) {
		// Read and written in one transaction: a delete in another tab can't be undone by this.
		const tx = db.transaction(PLAY_EVENTS, "readwrite");
		const done = txDone(tx);
		const store = tx.objectStore(PLAY_EVENTS);
		const byStart = playIndex(store, "startedAt");
		for (const i of found.slice(from, from + PER_WRITE)) {
			const { ts, ms, items, item } = entries;
			const rows = byStart.getAll(IDBKeyRange.only(ts[i] - ms[i]));
			rows.onsuccess = () => {
				for (const row of rows.result as PlayEvent[]) {
					if (row.incognito || row.endedAt !== ts[i] || !sameSong(row, items[item[i]])) continue;
					store.put({ ...row, incognito: true });
					n++;
				}
			};
		}
		await done;
	}
	// Its own step, not left to the stamp below: that one can't be saved when the storage is full.
	if (n > 0) await forgetFastHistory();
	try {
		if (n > 0 || !again) localStorage.setItem(MARKED_KEY, `${written}:${n > 0 ? Date.now() : markedStamp()}`);
	} catch {
		// Storage full: looked at again on the next visit.
	}
	return n;
}

/** Imported plays from private sessions, whether they count or not. */
export async function countPrivatePlays(): Promise<number> {
	let n = 0;
	await forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) if (e.incognito && isPlay(e)) n++;
	});
	return n;
}
