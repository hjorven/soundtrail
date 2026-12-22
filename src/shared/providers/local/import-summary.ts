/** What the imported history holds, for the moment an import lands: counted as the pages count it. */
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";
import { addRows, emptyAggregate, isPlay } from "./aggregate";
import { counted, leavesOutPrivate } from "./private-plays";
import { storedHistory } from "./stored-history";

export interface ImportSummary {
	plays: number;
	artists: number;
	songs: number;
	/** Every year from the first play to the last, quiet ones included. */
	years: { year: number; plays: number /** Of these, new with the last import. */; added: number }[];
}

/** Start of the oldest play that counts, or null without any. Known at once; counting the whole history takes a moment. */
export async function firstPlayAt(): Promise<number | null> {
	const db = await getV2Db();
	const cursor = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt").openCursor();
	return new Promise((resolve, reject) => {
		cursor.onerror = () => reject(cursor.error);
		cursor.onsuccess = () => {
			const c = cursor.result;
			if (!c) return resolve(null);
			const row = c.value as PlayEvent;
			if (isPlay(row) && counted([row]).length) return resolve(row.startedAt);
			c.continue();
		};
	});
}

/** The number of every row, in order of their start. Only the index is read, not the rows. */
async function rowIds(): Promise<number[]> {
	const db = await getV2Db();
	const ids = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt").getAllKeys();
	return new Promise((resolve, reject) => {
		ids.onerror = () => reject(ids.error);
		ids.onsuccess = () => resolve(ids.result as number[]);
	});
}

/**
 * Counted from the fast copy, which is made here for the pages that come next: the history is read
 * once, not twice. The copy has no row numbers; it has the rows in the order of `rowIds`.
 *
 * `imported`: rows the last import stored, skips included. Rows are numbered in the order they came in, so those are the highest.
 */
export async function importSummary(imported: number): Promise<ImportSummary> {
	const agg = emptyAggregate();
	const rows: { id: number; year: number }[] = [];
	const ids = await rowIds();
	let i = 0;
	const leavesOut = leavesOutPrivate();
	await storedHistory.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (chunk) => {
		addRows(agg, chunk, leavesOut);
		for (const e of chunk) {
			const id = ids[i++];
			if (!isPlay(e) || (leavesOut && e.incognito)) continue;
			rows.push({ id, year: new Date(e.startedAt).getFullYear() });
		}
	});
	const newest = Float64Array.from(ids).sort();
	const from = imported > 0 ? newest[Math.max(0, newest.length - imported)] : Number.POSITIVE_INFINITY;
	const years: ImportSummary["years"] = [];
	// In order of time, so the years come in order too.
	for (const { id, year } of rows) {
		if (years.length === 0) years.push({ year, plays: 0, added: 0 });
		while (years[years.length - 1].year < year)
			years.push({ year: years[years.length - 1].year + 1, plays: 0, added: 0 });
		const at = years[years.length - 1];
		at.plays++;
		if (id >= from) at.added++;
	}
	return { plays: agg.plays, artists: agg.artists.size, songs: agg.tracks.size, years };
}
