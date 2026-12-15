/**
 * Where the data trail lives: one record of totals in v3's `meta` store.
 * It never goes into a backup file, and "Reset" removes it with the database.
 */
import { type DataTrail, isDataTrail } from "../io/data-trail";
import { v3Delete, v3Get, v3Put } from "./v3-db";

const KEY = "data-trail";

export async function loadDataTrail(): Promise<DataTrail | null> {
	const v = await v3Get<unknown>("meta", KEY).catch(() => undefined);
	return isDataTrail(v) ? v : null;
}

/**
 * Keeps the trail that covers more of the history. Spotify's zip always
 * holds the whole history, so a newer zip replaces an older one, while a
 * single year's file imported afterwards doesn't shrink the picture.
 */
export async function saveDataTrail(fresh: DataTrail): Promise<boolean> {
	const old = await loadDataTrail();
	if (old && old.entries > fresh.entries) return false;
	await v3Put("meta", fresh, KEY);
	return true;
}

export async function clearDataTrail(): Promise<void> {
	await v3Delete("meta", KEY);
}
