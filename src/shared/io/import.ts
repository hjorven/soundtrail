/**
 * Import: parse, clean, drop what we already have, insert in one go.
 * A play counts as already stored when the same track has a row starting
 * within 90 seconds of it (Spotify's export and the tracker disagree on the
 * exact start by a few seconds).
 */

import { IS_WEB } from "../constants/env";
import { t } from "../i18n/i18n";
import { getSetting, SETTINGS, type SettingName, setSetting } from "../settings/registry";
import { saveDataTrail } from "../storage/data-trail";
import { bulkAddPlayEvents, forEachPlayEventChunk } from "../storage/play-events";
import type { PlayEvent } from "../types/play-event";
import { DataTrailCollector } from "./data-trail";
import { type Parsed, parseImport } from "./formats";
import { syntheticUris } from "./synthetic-uris";
import { cleanEvent } from "./validate";

export const MAX_FILE_BYTES = 300 * 1024 * 1024;
const SAME_PLAY_MS = 90_000;

export interface ImportResult {
	format: string;
	imported: number;
	/** Of `imported`, rows shorter than the play threshold: stored, but not counted as plays. */
	skips: number;
	duplicates: number;
	ignored: number;
	errors: number;
	/** First few rejection reasons, for the UI. */
	errorDetails: string[];
	/** Settings restored from a v3 backup. */
	settings: number;
	/** The file was a Spotify export and its data trail was saved (web app only). */
	trail: boolean;
}

/**
 * Index of start times per track, bucketed by 90 s, so a duplicate check only
 * looks at three tiny buckets instead of every play of that track (a file
 * with a million plays of one song must not freeze Spotify).
 */
type Index = Map<string, number[]>;
const bucketKey = (uri: string, t: number) => `${uri}|${Math.floor(t / SAME_PLAY_MS)}`;

function isDuplicate(index: Index, e: PlayEvent): boolean {
	const b = Math.floor(e.startedAt / SAME_PLAY_MS);
	for (const k of [b - 1, b, b + 1]) {
		const times = index.get(`${e.trackUri}|${k}`);
		if (times?.some((t) => Math.abs(t - e.startedAt) < SAME_PLAY_MS)) return true;
	}
	return false;
}

function remember(index: Index, e: PlayEvent): void {
	const key = bucketKey(e.trackUri, e.startedAt);
	const list = index.get(key);
	if (list) list.push(e.startedAt);
	else index.set(key, [e.startedAt]);
}

const breathe = () => new Promise((r) => setTimeout(r, 0));

/** A play down to the millisecond: only an exact copy has the same key. */
const exactKey = (e: PlayEvent) => `${e.trackUri}|${e.startedAt}|${e.type ?? "play"}`;

/**
 * `seen`: exact keys of the plays this run already stored from files of the same format.
 * Several files picked at once are one history in parts, so they are compared like one file.
 */
export async function importRows(parsed: Parsed, seen = new Set<string>()): Promise<ImportResult> {
	const res: ImportResult = {
		format: parsed.format,
		imported: 0,
		skips: 0,
		duplicates: 0,
		ignored: parsed.ignored,
		errors: 0,
		errorDetails: [],
		settings: 0,
		trail: false,
	};
	const clean: PlayEvent[] = [];
	for (let i = 0; i < parsed.rows.length; i++) {
		const e = cleanEvent(parsed.rows[i]);
		if (typeof e === "string") {
			res.errors++;
			if (res.errorDetails.length < 5) res.errorDetails.push(`Row ${i + 1}: ${e}`);
			continue;
		}
		// Rows without uris get the same stand-in ids v2 used, so they group by song.
		if (!e.trackUri || !e.artistUri) {
			const s = await syntheticUris(e.trackName, e.artistName, e.albumName);
			e.trackUri ||= s.trackUri;
			e.artistUri ||= s.artistUri;
			e.albumUri ||= s.albumUri;
		}
		clean.push(e);
		if (i % 5000 === 4999) await breathe();
	}
	if (clean.length === 0) return res;

	// Existing rows in the import's time span, indexed by track.
	let min = Number.POSITIVE_INFINITY;
	let max = 0;
	for (const e of clean) {
		min = Math.min(min, e.startedAt);
		max = Math.max(max, e.startedAt);
	}
	const index: Index = new Map();
	await forEachPlayEventChunk(min - SAME_PLAY_MS, max + SAME_PLAY_MS, (rows) => {
		for (const r of rows) if (!seen.has(exactKey(r))) remember(index, r);
	});

	// The 90 s window only applies against rows already saved (the same play
	// tracked live and then imported from Spotify starts a little apart). Inside
	// one export only exact copies are duplicates: a skip and a replay a few
	// seconds later, or a short track on repeat, are separate plays.
	const fresh: PlayEvent[] = [];
	for (let i = 0; i < clean.length; i++) {
		const e = clean[i];
		if (i % 5000 === 4999) await breathe();
		const exact = exactKey(e);
		if (seen.has(exact) || isDuplicate(index, e)) {
			res.duplicates++;
			continue;
		}
		seen.add(exact);
		fresh.push(e);
	}
	// Insert in slices so one huge import doesn't hold a single giant transaction.
	res.skips = fresh.filter((e) => e.type === "skip").length;
	for (let i = 0; i < fresh.length; i += 5000) res.imported += await bulkAddPlayEvents(fresh.slice(i, i + 5000));
	return res;
}

/**
 * Puts back the settings a v3 backup carries. Only keys the settings registry
 * owns, and only values its codec accepts; anything else in the file is ignored.
 */
function restoreSettings(saved: Record<string, unknown> | undefined): number {
	if (!saved) return 0;
	let n = 0;
	for (const name of Object.keys(SETTINGS) as SettingName[]) {
		// The source needs its account, which a backup never holds.
		if (name === "activeProvider") continue;
		const raw = saved[SETTINGS[name].key];
		if (typeof raw !== "string") continue;
		const value = (SETTINGS[name].codec as { parse(raw: string): unknown }).parse(raw);
		if (value === undefined) continue;
		setSetting(name, value as never);
		n++;
	}
	return n;
}

/** In percent mode there is no track length to apply it to, so 30 s stands in; a set 0 s stays 0. */
export function playThreshold(): number {
	return getSetting("thresholdMode") === "percent" ? 30_000 : getSetting("thresholdMs");
}

type FileLike = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

/**
 * Several files at once (Safari unpacks Spotify's zip into its JSON files, or
 * someone picks them all). Plays are imported file by file, but the data trail
 * is built once from all of them: each file holds only part of the history.
 */
export async function importFiles(files: FileLike[]): Promise<ImportResult> {
	if (files.length === 1) return importFile(files[0]);
	const collector = IS_WEB ? new DataTrailCollector() : undefined;
	const total: ImportResult = {
		format: "",
		imported: 0,
		skips: 0,
		duplicates: 0,
		ignored: 0,
		errors: 0,
		errorDetails: [],
		settings: 0,
		trail: false,
	};
	// Safari unpacks more than the history (a ReadMe PDF, other JSON files): those are left out, and
	// one file that can't be read doesn't lose what the others brought or the trail built from them.
	const wanted = files.filter((f) => /\.(json|zip|csv)$/i.test(f.name));
	let firstError: unknown = null;
	const seen = new Map<string, Set<string>>();
	for (const file of wanted) {
		let parsed: Parsed;
		try {
			if (file.size > MAX_FILE_BYTES)
				throw new Error(t("That file is over 300 MB. Split it or import the zip from Spotify instead."));
			parsed = await parseImport(file.name, await file.arrayBuffer(), playThreshold(), { collector });
		} catch (err) {
			firstError ??= err;
			total.errors++;
			if (total.errorDetails.length < 5)
				total.errorDetails.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
			continue;
		}
		const stored = seen.get(parsed.format) ?? new Set<string>();
		seen.set(parsed.format, stored);
		const one = await importRows(parsed, stored);
		total.format ||= one.format;
		total.imported += one.imported;
		total.skips += one.skips;
		total.duplicates += one.duplicates;
		total.ignored += one.ignored;
		total.errors += one.errors;
		total.errorDetails.push(...one.errorDetails.slice(0, 5 - total.errorDetails.length));
		total.settings += restoreSettings(parsed.settings);
	}
	const trail = collector?.finish();
	if (trail) total.trail = await saveDataTrail(trail).catch(() => false);
	// Nothing came of any file: say why, as for a single file.
	if (firstError && total.imported === 0 && total.duplicates === 0 && !total.trail) throw firstError;
	return total;
}

export async function importFile(file: {
	name: string;
	size: number;
	arrayBuffer(): Promise<ArrayBuffer>;
}): Promise<ImportResult> {
	if (file.size > MAX_FILE_BYTES)
		throw new Error(t("That file is over 300 MB. Split it or import the zip from Spotify instead."));
	// Spotify's extended export does carry a "skipped" flag, but it is often empty and means
	// "pressed next", not "barely heard". Plays and skips follow the user's own play threshold,
	// as for plays tracked live, so every source counts the same way.
	// The data trail is a page of the web app; the desktop app keeps ignoring those fields.
	const parsed = await parseImport(file.name, await file.arrayBuffer(), playThreshold(), {
		trail: IS_WEB,
	});
	const res = await importRows(parsed);
	res.settings = restoreSettings(parsed.settings);
	if (parsed.trail) res.trail = await saveDataTrail(parsed.trail).catch(() => false);
	return res;
}
