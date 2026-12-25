/** When the newest imported play started: decides which period a fresh import opens with. */
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";
import { joined } from "./one-history";
import { counted } from "./private-plays";

/** Start of the newest play in Unix ms, or null without any. Skips are no plays. */
export async function newestPlayAt(): Promise<number | null> {
	const [own, all] = await Promise.all([newestImported(), joined()]);
	const added = all?.added.at(-1)?.startedAt ?? null;
	return own === null || added === null ? (own ?? added) : Math.max(own, added);
}

async function newestImported(): Promise<number | null> {
	const db = await getV2Db();
	const cursor = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt").openCursor(null, "prev");
	return new Promise((resolve, reject) => {
		cursor.onerror = () => reject(cursor.error);
		cursor.onsuccess = () => {
			const c = cursor.result;
			if (!c) return resolve(null);
			const row = c.value as PlayEvent;
			if (row.type !== "skip" && counted([row]).length) return resolve(row.startedAt);
			c.continue();
		};
	});
}
