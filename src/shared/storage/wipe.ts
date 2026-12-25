/**
 * Removes everything Listening Stats keeps in this Spotify: every
 * "listening-stats:" localStorage key (settings, connections, keys) and all of
 * its IndexedDB databases (play history, v2's backup, the connection mirror,
 * v3's cache and error log), plus the web app's "soundtrail:" keys. Nothing
 * else is touched.
 *
 * Open handles close themselves when a delete arrives (see lazyDb), so the
 * deletes don't stay blocked. Callers reload the page afterwards: in-memory
 * state and the tracker would otherwise carry on with the old data.
 */
import { V3_PREFIX } from "../constants/storage-keys";
import { ART_DB_NAME, resetArtMemory } from "../enrichment/art";
import { forgetListens } from "../providers/local/listens";
import { MIRROR_DB_NAME } from "./credential-mirror";
import { clearDataTrail } from "./data-trail";
import { forgetFastHistory } from "./fast-history";
import { txDone } from "./idb";
import { clearPlayEvents } from "./play-events";
import { BACKUP_DB_NAME } from "./snapshot";
import { ARTISTS, getV2Db, V2_DB_NAME } from "./v2-db";
import { V3_DB_NAME } from "./v3-db";

export const LS_DATABASES = [V2_DB_NAME, BACKUP_DB_NAME, MIRROR_DB_NAME, V3_DB_NAME];

/** "listening-stats:", shared by v2's keys and v3's own. */
const KEY_PREFIX = V3_PREFIX.slice(0, V3_PREFIX.indexOf(":") + 1);

function deleteDb(name: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const r = indexedDB.deleteDatabase(name);
		r.onsuccess = () => resolve();
		r.onerror = () => reject(r.error);
	});
}

/** Covers and photos looked up so far: they are stored by artist, song and album name. */
export async function clearPictures(): Promise<void> {
	resetArtMemory();
	await deleteDb(ART_DB_NAME);
}

/** What was looked up for the imported plays: genres by artist, and pictures. */
export async function clearLookups(): Promise<void> {
	const db = await getV2Db();
	if (db.objectStoreNames.contains(ARTISTS)) {
		const tx = db.transaction(ARTISTS, "readwrite");
		tx.objectStore(ARTISTS).clear();
		await txDone(tx);
	}
	await clearPictures();
}

/** Web app: removes the imported history and everything made from it. Connected accounts and settings stay. */
export async function clearImported(): Promise<void> {
	await clearPlayEvents();
	await forgetFastHistory();
	await clearDataTrail();
	await forgetListens();
	await clearLookups();
	// A copy of the plays from the very first start, for the desktop app only.
	await deleteDb(BACKUP_DB_NAME);
}

/** The web app's own keys (motion, sound, a friend's compare name, dismissed notices, sample data). */
const WEB_PREFIX = "soundtrail:";

export async function wipeEverything(): Promise<void> {
	resetArtMemory();
	await Promise.all([...LS_DATABASES, ART_DB_NAME].map(deleteDb));
	for (const k of Object.keys(localStorage))
		if (k.startsWith(KEY_PREFIX) || k.startsWith(WEB_PREFIX)) localStorage.removeItem(k);
	for (const k of Object.keys(sessionStorage)) if (k.startsWith(WEB_PREFIX)) sessionStorage.removeItem(k);
}
