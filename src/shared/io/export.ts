/**
 * Exports. JSON is the full backup (play history, data trail and settings); CSV is the
 * same history in v2's column layout so either version can read it back.
 * Neither ever contains provider credentials.
 */
import { APP_VERSION } from "../constants/app";
import { IS_WEB } from "../constants/env";
import { V2_KEYS } from "../constants/storage-keys";
import { t } from "../i18n/i18n";
import { SETTINGS } from "../settings/registry";
import { trailEntries } from "../storage/data-trail";
import { allPlayEvents, countPlayEvents } from "../storage/play-events";
import type { PlayEvent } from "../types/play-event";
import { csvField } from "./csv";
import { CSV_PRIVATE, V2_CSV } from "./formats";
import { writeTrail } from "./trail-backup";
import { CHOICES } from "./web-choices";

/**
 * Only real settings go into a backup: every key the settings registry owns,
 * plus v2's preferences blob and what the web app's pages remember. Credentials, the device id, caches and health
 * data stay on the device.
 */
const EXPORTED_KEYS = new Set<string>([
	...Object.values(SETTINGS).map((d) => d.key),
	...(IS_WEB ? Object.values(CHOICES).map((d) => d.key) : []),
	V2_KEYS.PREFERENCES,
]);
const NEVER = new Set<string>([V2_KEYS.LASTFM_API_KEY, V2_KEYS.LASTFM_CONFIG, V2_KEYS.STATSFM_CONFIG]);

export interface V3Export {
	format: "listening-stats";
	version: 3;
	appVersion: string;
	exportedAt: number;
	count: number;
	settings: Record<string, string>;
	events: PlayEvent[];
	/** The data trail's entries, when there are any. */
	trail?: Record<string, unknown>;
}

function exportableSettings(): Record<string, string> {
	const out: Record<string, string> = {};
	for (let i = 0; i < localStorage.length; i++) {
		const k = localStorage.key(i);
		if (!k || !EXPORTED_KEYS.has(k) || NEVER.has(k)) continue;
		const v = localStorage.getItem(k);
		if (v !== null) out[k] = v;
	}
	return out;
}

/** Plays were added or deleted while they were read: what was read is not the whole history. */
export class HistoryChangedError extends Error {
	constructor() {
		super(t("Your plays changed while the file was being made, so it wasn't saved. Try again."));
		this.name = "HistoryChangedError";
	}
}

/**
 * All rows, handed to `use`. They are read in chunks, so something else can write in between: a
 * file that holds only part of the history must never pass for a whole one.
 */
async function withAllRows<T>(use: (rows: PlayEvent[]) => T | Promise<T>): Promise<T> {
	const before = await countPlayEvents();
	const rows = await allPlayEvents();
	const out = await use(rows);
	const after = await countPlayEvents();
	if (rows.length !== before || rows.length !== after) throw new HistoryChangedError();
	return out;
}

export const buildJsonExport = (): Promise<V3Export> => withAllRows(jsonOf);
export const buildCsvExport = (): Promise<string> => withAllRows(csvOf);

async function jsonOf(rows: PlayEvent[]): Promise<V3Export> {
	const events = rows.map(({ id: _id, resolvedAt: _r, ...e }) => e);
	const { entries } = await trailEntries();
	return {
		format: "listening-stats",
		version: 3,
		appVersion: APP_VERSION,
		exportedAt: Date.now(),
		count: events.length,
		settings: exportableSettings(),
		events,
		...(entries && { trail: writeTrail(entries) }),
	};
}

function csvOf(events: PlayEvent[]): string {
	// v2 only reads its own columns, so the extra one is there only when it says something.
	const hasPrivate = events.some((e) => e.incognito);
	const head = hasPrivate ? `${V2_CSV},${CSV_PRIVATE}` : V2_CSV;
	const rows = events.map((e) =>
		[
			csvField(e.trackName),
			csvField(e.artistName),
			csvField(e.albumName),
			e.durationMs,
			e.playedMs,
			new Date(e.startedAt).toISOString(),
			new Date(e.endedAt).toISOString(),
			e.type ?? "play",
			csvField(e.trackUri),
			csvField(e.artistUri),
			csvField(e.albumUri),
			csvField(e.albumArt ?? ""),
			...(hasPrivate ? [e.incognito ? "yes" : ""] : []),
		].join(","),
	);
	return `${head}\n${rows.join("\n")}\n`;
}

export function saveFile(content: string, name: string, type: string): void {
	const url = URL.createObjectURL(new Blob([content], { type }));
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
