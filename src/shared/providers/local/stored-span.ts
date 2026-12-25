/** From when to when the stored history reaches, for naming what a backup holds and a delete removes. */
import { getV2Db, PLAY_EVENTS, playIndex } from "../../storage/v2-db";
import type { PlayEvent } from "../../types/play-event";
import { joined, knownUntil } from "./one-history";
import { counted } from "./private-plays";

/**
 * Start of the first and the last stored entry (skips included), or null without any. `counts` is the
 * start of the first one that counts: later than `first` when the history begins with private
 * sessions that are left out, null when nothing counts.
 */
export async function storedSpan(): Promise<{ first: number; last: number; counts: number | null } | null> {
	const db = await getV2Db();
	const index = playIndex(db.transaction(PLAY_EVENTS).objectStore(PLAY_EVENTS), "startedAt");
	const end = (dir: IDBCursorDirection, fits = (_: PlayEvent) => true) =>
		new Promise<number | null>((resolve, reject) => {
			const cursor = index.openCursor(null, dir);
			cursor.onerror = () => reject(cursor.error);
			cursor.onsuccess = () => {
				const row = cursor.result?.value as PlayEvent | undefined;
				if (!row) resolve(null);
				else if (fits(row)) resolve(row.startedAt);
				else cursor.result?.continue();
			};
		});
	const [first, last, counts] = await Promise.all([
		end("next"),
		end("prev"),
		end("next", (row) => counted([row]).length > 0),
	]);
	return first === null || last === null ? null : { first, last, counts };
}

/** The same for the history the pages show, with the plays from ListenBrainz when they are part of it. */
export async function historySpan(): Promise<{ first: number; last: number; counts: number | null } | null> {
	const [span, all] = await Promise.all([storedSpan(), joined()]);
	const until = knownUntil();
	if (!span || !all || until === undefined) return span;
	const first = all.added[0]?.startedAt ?? Number.POSITIVE_INFINITY;
	const counts = Math.min(span.counts ?? Number.POSITIVE_INFINITY, first);
	return {
		first: Math.min(span.first, first),
		last: Math.max(span.last, until),
		counts: Number.isFinite(counts) ? counts : null,
	};
}
