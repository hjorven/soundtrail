/**
 * Saving the history to a file. Reading a long one takes seconds, and deleting it meanwhile would
 * leave half a file as the only copy. So a backup holds a lock that all tabs share, and deleting
 * waits for it (`afterBackup`); the buttons are off for that long too.
 */
import { useSyncExternalStore } from "react";
import { buildCsvExport, buildJsonExport, HistoryChangedError, saveFile } from "../../shared/io/export";
import { dateKey } from "../../shared/providers/periods";
import { trailEntries } from "../../shared/storage/data-trail";
import { withLock } from "../../shared/storage/idb";
import { countPlayEvents } from "../../shared/storage/play-events";
import { holdUpdate } from "./shell/hold-update";

export type BackupKind = "json" | "csv";

const LOCK = "soundtrail-backup";
let making: BackupKind | null = null;
let running: Promise<void> = Promise.resolve();
const subs = new Set<() => void>();

function set(next: BackupKind | null): void {
	making = next;
	for (const fn of subs) fn();
}

/** The file being made right now, if any. */
export const backupState = (): BackupKind | null => making;
export const useBackupState = (): BackupKind | null =>
	useSyncExternalStore((fn) => {
		subs.add(fn);
		return () => subs.delete(fn);
	}, backupState);

async function save(kind: BackupKind): Promise<void> {
	// Another tab was just deleting: an empty file helps nobody. An export without music still has its data trail.
	const nothing = (await countPlayEvents()) === 0 && (kind === "csv" || !(await trailEntries()).entries);
	if (nothing) throw new HistoryChangedError();
	const date = dateKey(Date.now());
	if (kind === "json")
		saveFile(JSON.stringify(await buildJsonExport()), `soundtrail-backup-${date}.json`, "application/json");
	else saveFile(await buildCsvExport(), `soundtrail-plays-${date}.csv`, "text/csv");
}

/** Makes the file and hands it to the browser. False when one is being made already; throws when it failed. */
export async function saveBackup(kind: BackupKind): Promise<boolean> {
	if (making) return false;
	set(kind);
	const release = holdUpdate();
	const mine = withLock(LOCK, () => save(kind));
	running = mine.catch(() => {});
	try {
		await mine;
		return true;
	} finally {
		release();
		set(null);
	}
}

/** Runs `fn` once no tab is making a backup any more; none starts reading until it is done. */
export async function afterBackup<T>(fn: () => Promise<T>): Promise<T> {
	// This tab's own also counts where the browser has no locks.
	await running;
	return withLock(LOCK, fn);
}
