/** From when to when the stored history reaches, for naming what a backup holds and a delete removes. */
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";

/** Start of the first and the last stored entry (skips included), or null without any. */
export async function storedSpan(): Promise<{ first: number; last: number } | null> {
	const db = await getV2Db();
	const index = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt");
	const end = (dir: IDBCursorDirection) =>
		new Promise<number | null>((resolve, reject) => {
			const cursor = index.openCursor(null, dir);
			cursor.onerror = () => reject(cursor.error);
			cursor.onsuccess = () => resolve(cursor.result ? (cursor.result.value as PlayEvent).startedAt : null);
		});
	const [first, last] = await Promise.all([end("next"), end("prev")]);
	return first === null || last === null ? null : { first, last };
}
