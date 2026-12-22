/** Where the imported history ends: its last entry, plays and skips alike (as in coverage.ts). */
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";

/** Start of the last entry in Unix ms, or null without any. */
export async function newestEntryAt(): Promise<number | null> {
	const db = await getV2Db();
	const cursor = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt").openCursor(null, "prev");
	return new Promise((resolve, reject) => {
		cursor.onerror = () => reject(cursor.error);
		cursor.onsuccess = () => resolve(cursor.result ? (cursor.result.value as PlayEvent).startedAt : null);
	});
}
