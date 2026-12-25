/**
 * Import: parse, clean, drop what we already have, insert in one go.
 * A play counts as already stored when the same track has a row starting
 * within 90 seconds of it (Spotify's export and the tracker disagree on the
 * exact start by a few seconds). Two rows of Spotify's own export are only the
 * same play when they ran at the same time: a short song on repeat starts again
 * within 90 seconds, but never before the play before it has ended. Next to a play the tracker
 * recorded, the song on repeat is told apart by the entry that fits that play better.
 *
 * Spotify only names the end of a play and how long it was heard. After a long pause the start worked
 * out from that is far from the one the tracker saw, so the two are also compared by their end.
 *
 * The tracker's times come from the computer's clock. When that is wrong, the plays both know around the
 * same time say by how much (clock-offset.ts), and the two are compared without that difference.
 */

import { IS_WEB } from "../constants/env";
import { t } from "../i18n/i18n";
import { getSetting, SETTINGS, type SettingName, setSetting } from "../settings/registry";
import { saveDataTrail } from "../storage/data-trail";
import { keepStorage } from "../storage/persist";
import { bulkAddPlayEvents, forEachPlayEventChunk } from "../storage/play-events";
import type { PlayEvent } from "../types/play-event";
import { unknownArtist } from "../util/unknown-artist";
import { clockOffsets, type OffsetAt, type Pair } from "./clock-offset";
import { DataTrailCollector, type TrailLedger } from "./data-trail";
import {
	ImportFormatError,
	ImportLimitError,
	type LeftOut,
	NotHistoryError,
	type Parsed,
	parseImport,
} from "./formats";
import { pacer } from "./pause";
import { noLimits, type PlayLimits, widen } from "./play-limits";
import { uriMaker } from "./synthetic-uris";
import { readTrail } from "./trail-backup";
import { cleanEvent } from "./validate";
import {
	asksListenBrainz,
	CHOICE_NAMES,
	CHOICES,
	type ChoiceName,
	isChoice,
	readChoice,
	writeChoice,
} from "./web-choices";

export const MAX_FILE_BYTES = 300 * 1024 * 1024;
const SAME_PLAY_MS = 90_000;
/** Spotify notes the end of a play to the second, so two in a row can seem to overlap this much. */
const ROUNDING_MS = 1000;
/** Spotify and the tracker note the same moment up to this far apart. */
const CLOCKS_MS = 5000;
/** A recorded play with a pause can begin this long before the entries it is compared with. */
const LONGEST_PAUSE_MS = 30 * 86_400_000;

/** What became of one file: a picked file, or a history file inside the zip. */
export interface FileResult {
	name: string;
	/**
	 * "skipped": not a kind of file that holds plays (Spotify's ReadMe PDF, a picture), so it wasn't
	 * opened. Or a .json beside the history that holds something else, then with a reason.
	 */
	status: "read" | "failed" | "skipped";
	/** Why it failed or was passed over, as a sentence in the page's language. */
	reason?: string;
	/** Rows stored from it, skips included. */
	imported: number;
	skips: number;
	duplicates: number;
	/** Left out on purpose, and why. */
	ignored: number;
	leftOut?: LeftOut;
	/** Single entries that couldn't be read. */
	errors: number;
	/** Why, and how many of them: the codes of `cleanEvent`. */
	errorKinds?: Record<string, number>;
}

/** A setting, or one of the choices the web app keeps beside them. */
export type RestoredName = SettingName | ChoiceName;

/** A setting in a backup that differs from the one in use and was left alone. */
export interface SettingDifference {
	name: RestoredName;
	current: unknown;
	saved: unknown;
	/** It decides what leaves this device: ask in plain words before applying it. */
	sends: boolean;
}

export interface ImportProgress {
	step: "reading" | "saving";
	/** The file being worked on. */
	file: string;
	/** Of everything that was picked, 0 to 1. Never goes back. */
	share: number;
}

export interface ImportOptions {
	onProgress?: (p: ImportProgress) => void;
	/** Aborting it stops the import before its next write. What was saved until then stays. */
	signal?: AbortSignal;
}

export interface ImportResult {
	format: string;
	imported: number;
	/** Of `imported`, rows shorter than the play threshold: stored, but not counted as plays. */
	skips: number;
	/** Of the new plays, those from private sessions. */
	privatePlays: number;
	/** The longest skip and the shortest play among the stored rows. */
	limits: PlayLimits;
	duplicates: number;
	ignored: number;
	/** Entries that couldn't be read, plus one for every file that couldn't. `files` tells them apart. */
	errors: number;
	/** First few rejection reasons, for the UI. */
	errorDetails: string[];
	/** One result per file, in the order they were read. */
	files: FileResult[];
	/** Settings restored from a v3 backup. */
	settings: number;
	/** Settings of a v3 backup that were not applied; `applySettings` does it once the user agrees. */
	settingsLeft: SettingDifference[];
	/** The settings behind `settings`. */
	settingsRestored: RestoredName[];
	/** The file was a Spotify export and its data trail was saved (web app only). */
	trail: boolean;
	/** There was a data trail, but this browser couldn't save it. */
	trailFailed: boolean;
	/** Entries of a backup's data trail that couldn't be read, or "all" of them. */
	trailUnread?: number | "all";
	/** Start of the first and the last readable entry in the files, stored now or before. */
	first: number | null;
	last: number | null;
}

/**
 * The import ended early: it was stopped, or the browser couldn't save. `cause` says why and
 * `result` what was saved until then.
 */
export class ImportStoppedError extends Error {
	constructor(
		readonly cause: unknown,
		readonly result: ImportResult,
	) {
		super(cause instanceof Error ? cause.message : String(cause));
		this.name = "ImportStoppedError";
	}
}

/** None of several files brought anything. The message is the first reason, `result` has one for each file. */
export class NothingImportedError extends Error {
	constructor(
		message: string,
		readonly result: ImportResult,
	) {
		super(message);
		this.name = "NothingImportedError";
	}
}

const fileResult = (name: string, status: FileResult["status"], reason?: string): FileResult => ({
	name,
	status,
	...(reason && { reason }),
	imported: 0,
	skips: 0,
	duplicates: 0,
	ignored: 0,
	errors: 0,
});

const emptyResult = (format = ""): ImportResult => ({
	format,
	imported: 0,
	skips: 0,
	privatePlays: 0,
	limits: noLimits(),
	duplicates: 0,
	ignored: 0,
	errors: 0,
	errorDetails: [],
	files: [],
	settings: 0,
	settingsLeft: [],
	settingsRestored: [],
	trail: false,
	trailFailed: false,
	first: null,
	last: null,
});

/** Adds what one picked file brought to the total. */
function addTo(total: ImportResult, one: ImportResult): void {
	total.format ||= one.format;
	total.imported += one.imported;
	total.skips += one.skips;
	total.privatePlays += one.privatePlays;
	total.limits = {
		longestSkip: Math.max(total.limits.longestSkip, one.limits.longestSkip),
		shortestPlay: Math.min(total.limits.shortestPlay, one.limits.shortestPlay),
	};
	total.duplicates += one.duplicates;
	total.ignored += one.ignored;
	total.errors += one.errors;
	total.errorDetails.push(...one.errorDetails.slice(0, 5 - total.errorDetails.length));
	total.files.push(...one.files);
	if (one.first !== null) total.first = Math.min(total.first ?? one.first, one.first);
	if (one.last !== null) total.last = Math.max(total.last ?? one.last, one.last);
}

/**
 * Index of plays per track, bucketed by their start (90 s) and by their end (5 s), so a
 * duplicate check only looks at a few tiny buckets instead of every play of that track (a file
 * with a million plays of one song must not freeze Spotify).
 */
type Stored = Pick<PlayEvent, "startedAt" | "endedAt"> & {
	exported: boolean;
	/** How far the computer's clock was ahead when this was recorded; 0 for Spotify's own. */
	ahead: number;
};
interface Index {
	starts: Map<string, Stored[]>;
	/** Stays empty while only entries of Spotify's export are compared: those never need it. */
	ends: Map<string, Stored[]>;
}
const emptyIndex = (): Index => ({ starts: new Map(), ends: new Map() });

/** From Spotify's export, now or before: no artist id, no length of the song, and the end worked out from the play. */
const isExported = (e: PlayEvent) =>
	e.durationMs === 0 && e.artistUri.startsWith("listening-stats:") && e.endedAt - e.startedAt === e.playedMs;

/** Begin and end on Spotify's clock. */
const startOf = (s: Stored) => s.startedAt - s.ahead;
const endOf = (s: Stored) => s.endedAt - s.ahead;

/** Every row of the song that starts less than 90 s from `row`. */
function near(index: Index, uri: string, row: Stored): Stored[] {
	const t = startOf(row);
	const b = Math.floor(t / SAME_PLAY_MS);
	return [b - 1, b, b + 1]
		.flatMap((k) => index.starts.get(`${uri}|${k}`) ?? [])
		.filter((s) => Math.abs(startOf(s) - t) < SAME_PLAY_MS);
}

/** Every row of the song that ends within 5 s of `row`. */
function endingNear(index: Index, uri: string, row: Stored): Stored[] {
	const b = Math.floor(endOf(row) / CLOCKS_MS);
	return [b - 1, b, b + 1]
		.flatMap((k) => index.ends.get(`${uri}|${k}`) ?? [])
		.filter((s) => endsApart(s, row) <= CLOCKS_MS);
}

const startsApart = (a: Stored, b: Stored) => Math.abs(startOf(a) - startOf(b));
const endsApart = (a: Stored, b: Stored) => Math.abs(endOf(a) - endOf(b));

/** How long both ran at the same time, in ms; negative is the gap between them. */
const overlap = (a: Stored, b: Stored) => Math.min(endOf(a), endOf(b)) - Math.max(startOf(a), startOf(b));

/** `a` is stored, `b` arrives, and they start less than 90 s apart. `arriving`: everything that came with `b`. */
function isSamePlay(a: Stored, b: Stored, uri: string, index: Index, arriving: Index): boolean {
	const exports = a.exported && b.exported;
	if (startsApart(a, b) === 0 || overlap(a, b) > (exports ? ROUNDING_MS : CLOCKS_MS)) return true;
	if (exports) return false;
	// One began as the other ended: the song on repeat.
	if (overlap(a, b) > -CLOCKS_MS && endsApart(a, b) > CLOCKS_MS) return false;
	// They hardly ran at the same time. If another entry fits the stored play better, `b` is the one before or after it.
	const apart = startsApart(a, b);
	// With a closer stored play, `a` is only the one before or after that.
	if (near(index, uri, b).some((s) => startsApart(s, b) < apart)) return false;
	return !near(arriving, uri, a).some((c) => startsApart(c, a) < apart && overlap(a, c) > -CLOCKS_MS);
}

/** They end together, and nothing else that came with `b` ends closer to `a`: the same play, however long it was paused. */
function isSameEnd(a: Stored, b: Stored, uri: string, arriving: Index): boolean {
	if (a.exported && b.exported) return false;
	const apart = endsApart(a, b);
	return !endingNear(arriving, uri, a).some((c) => endsApart(a, c) < apart);
}

function storedOf(e: PlayEvent, aheadAt?: OffsetAt): Stored {
	const exported = isExported(e);
	return { startedAt: e.startedAt, endedAt: e.endedAt, exported, ahead: exported ? 0 : (aheadAt?.(e.startedAt) ?? 0) };
}

function isDuplicate(index: Index, e: PlayEvent, arriving: Index, aheadAt?: OffsetAt): boolean {
	const row = storedOf(e, aheadAt);
	return (
		near(index, e.trackUri, row).some((s) => isSamePlay(s, row, e.trackUri, index, arriving)) ||
		endingNear(index, e.trackUri, row).some((s) => isSameEnd(s, row, e.trackUri, arriving))
	);
}

function put(map: Map<string, Stored[]>, key: string, row: Stored): void {
	const list = map.get(key);
	if (list) list.push(row);
	else map.set(key, [row]);
}

function remember(index: Index, uri: string, row: Stored, byEnd: boolean): void {
	put(index.starts, `${uri}|${Math.floor(startOf(row) / SAME_PLAY_MS)}`, row);
	if (byEnd) put(index.ends, `${uri}|${Math.floor(endOf(row) / CLOCKS_MS)}`, row);
}

/**
 * The same play recorded and in Spotify's export, as far as there is no doubt: near the one there is only the
 * other. A song on repeat doesn't count, it would fit the round before as well.
 */
function pairOf(index: Index, uri: string, row: Stored, arriving: Index): Pair | null {
	const others = (of: Index, x: Stored) => near(of, uri, x).filter((s) => s.exported !== x.exported);
	const [twin, second] = others(index, row);
	if (!twin || second || others(arriving, twin).length > 1) return null;
	const [mine, theirs] = row.exported ? [twin, row] : [row, twin];
	// By the end, which a pause doesn't move.
	return { at: mine.startedAt, ahead: mine.endedAt - theirs.endedAt };
}

/** The same rows, recorded ones by the clock they turned out to have. */
async function onOneClock(
	{ starts, ends }: Index,
	aheadAt: OffsetAt,
	breathe: () => Promise<void>,
	due: () => boolean,
): Promise<Index> {
	const index = emptyIndex();
	for (const [key, rows] of starts) {
		if (due()) await breathe();
		const uri = key.slice(0, key.lastIndexOf("|"));
		for (const row of rows)
			remember(index, uri, row.exported ? row : { ...row, ahead: aheadAt(row.startedAt) }, ends.size > 0);
	}
	return index;
}

/** Rows per transaction: small enough that handing them to the database doesn't hold up the page. */
const SAVE_ROWS = 1000;

/** A play down to the millisecond: only an exact copy has the same key. */
const exactKey = (e: PlayEvent) => `${e.trackUri}|${e.startedAt}|${e.type ?? "play"}`;

/**
 * `seen`: exact keys of the plays this run already stored from files of the same format.
 * Several files picked at once are one history in parts, so they are compared like one file.
 */
export async function importRows(
	parsed: Parsed,
	seen = new Set<string>(),
	/** 0 to 1, over checking and saving. */
	onSaved?: (file: string, share: number) => void,
	signal?: AbortSignal,
): Promise<ImportResult> {
	const res = emptyResult(parsed.format);
	try {
		await storeRows(parsed, res, seen, onSaved, signal);
	} catch (err) {
		throw new ImportStoppedError(err, res);
	}
	return res;
}

/** Fills `res` as it goes, so it is right even when saving breaks off halfway. */
async function storeRows(
	parsed: Parsed,
	res: ImportResult,
	seen: Set<string>,
	onSaved?: (file: string, share: number) => void,
	signal?: AbortSignal,
): Promise<void> {
	res.ignored = parsed.ignored;
	const pacing = pacer();
	const breathe = async () => {
		await pacing.now();
		signal?.throwIfAborted();
	};
	const uris = uriMaker();
	const clean: { e: PlayEvent; file: FileResult }[] = [];
	let i = 0;
	for (const f of parsed.files) {
		const file = fileResult(f.name, f.error ? "failed" : f.passed ? "skipped" : "read", f.error ?? f.passed);
		file.ignored = f.ignored;
		file.leftOut = f.leftOut;
		res.files.push(file);
		if (f.error) {
			res.errors++;
			if (res.errorDetails.length < 5) res.errorDetails.push(`${f.name}: ${f.error}`);
		}
		for (const end = i + f.rows; i < end; i++) {
			if (pacing.due()) await breathe();
			const e = cleanEvent(parsed.rows[i]);
			if (typeof e === "string") {
				res.errors++;
				file.errors++;
				file.errorKinds ??= {};
				file.errorKinds[e] = (file.errorKinds[e] ?? 0) + 1;
				if (res.errorDetails.length < 5) res.errorDetails.push(`Row ${i + 1}: ${e}`);
				continue;
			}
			// Rows without uris get the same stand-in ids v2 used, so they group by song.
			if (!e.trackUri || !e.artistUri) {
				e.trackUri ||= await uris.track(e.trackName, e.artistName, e.albumName);
				e.artistUri ||= await uris.artist(e.artistName);
				e.albumUri ||= await uris.album(e.artistName, e.albumName);
			}
			// After the ids, which must be the same in every language.
			if (!e.artistName.trim()) e.artistName = unknownArtist();
			clean.push({ e, file });
		}
	}
	if (clean.length === 0) return;

	// Existing rows in the import's time span, indexed by track.
	let min = Number.POSITIVE_INFINITY;
	let max = 0;
	let lastEnd = 0;
	let recorded = false;
	for (const { e } of clean) {
		min = Math.min(min, e.startedAt);
		max = Math.max(max, e.startedAt);
		lastEnd = Math.max(lastEnd, e.endedAt);
		recorded ||= !isExported(e);
	}
	res.first = min;
	res.last = max;
	let index = emptyIndex();
	await forEachPlayEventChunk(min - LONGEST_PAUSE_MS, Math.max(max, lastEnd) + 2 * SAME_PLAY_MS, (rows) => {
		signal?.throwIfAborted();
		for (const r of rows) {
			// Over before the first entry began.
			if (r.startedAt < min - SAME_PLAY_MS && r.endedAt < min - SAME_PLAY_MS) continue;
			if (!seen.has(exactKey(r))) remember(index, r.trackUri, storedOf(r), recorded || !isExported(r));
		}
	});
	// Only needed next to plays that are already here.
	let arriving = emptyIndex();
	const byEnd = index.ends.size > 0;
	if (index.starts.size)
		for (const { e } of clean) {
			if (pacing.due()) await breathe();
			remember(arriving, e.trackUri, storedOf(e), byEnd);
		}
	// Where something recorded meets an export, the clocks are compared first, and then the plays.
	let aheadAt: OffsetAt | undefined;
	if (byEnd) {
		const pairs: Pair[] = [];
		for (const { e } of clean) {
			if (pacing.due()) await breathe();
			const pair = pairOf(index, e.trackUri, storedOf(e), arriving);
			if (pair) pairs.push(pair);
		}
		aheadAt = clockOffsets(pairs, CLOCKS_MS);
		if (aheadAt) {
			index = await onOneClock(index, aheadAt, breathe, pacing.due);
			arriving = await onOneClock(arriving, aheadAt, breathe, pacing.due);
		}
	}

	// The 90 s window and the end only count against rows already saved (the same play
	// tracked live and then imported from Spotify starts a little apart). Inside
	// one export only exact copies are duplicates: a skip and a replay a few
	// seconds later, or a short track on repeat, are separate plays.
	const fresh: typeof clean = [];
	for (const row of clean) {
		if (pacing.due()) await breathe();
		const exact = exactKey(row.e);
		if (seen.has(exact) || isDuplicate(index, row.e, arriving, aheadAt)) {
			res.duplicates++;
			row.file.duplicates++;
			continue;
		}
		seen.add(exact);
		fresh.push(row);
	}
	// Insert in slices so one huge import doesn't hold a single giant transaction.
	for (let from = 0; from < fresh.length; from += SAVE_ROWS) {
		const slice = fresh.slice(from, from + SAVE_ROWS);
		onSaved?.(slice[0].file.name, from / fresh.length);
		// Between two writes, never during one: whoever stops the import can wait for it to end.
		signal?.throwIfAborted();
		res.imported += await bulkAddPlayEvents(slice.map((row) => row.e));
		for (const { e, file } of slice) {
			file.imported++;
			widen(res.limits, e);
			if (e.type !== "skip") {
				if (e.incognito) res.privatePlays++;
				continue;
			}
			file.skips++;
			res.skips++;
		}
	}
}

/** Turning one of these on sends names to other services: only the user does that, never a file. */
const SENDS = new Set<SettingName>(["coverLookup", "genresViaStatsFm", "autoCrashReports"]);

/** The page only changes its language when it loads again, so a file doesn't switch it unasked either. */
const ASK_FIRST = new Set<SettingName>([...SENDS, "language"]);
// The web app has no switch for what counts as a play, so nobody would find out why the numbers changed.
if (IS_WEB) ASK_FIRST.add("thresholdMs");

/**
 * The settings a v3 backup carries. Only keys the settings registry owns, and
 * only values its codec accepts; anything else in the file is ignored.
 * A setting never chosen in this browser is restored. One that was chosen
 * here, the language and every setting that sends something stay and are reported.
 */
function restoreSettings(saved: Record<string, unknown> | undefined, res: ImportResult): void {
	if (!saved) return;
	const percent = saved[SETTINGS.thresholdMode.key] === "percent";
	for (const name of Object.keys(SETTINGS) as SettingName[]) {
		// The source needs its account, which a backup never holds.
		if (name === "activeProvider") continue;
		// Here the two modes come down to a number of seconds (playThreshold), and that is asked about below.
		if (IS_WEB && (name === "thresholdMode" || (name === "thresholdMs" && percent))) continue;
		const raw = saved[SETTINGS[name].key];
		if (typeof raw !== "string") continue;
		const value = (SETTINGS[name].codec as { parse(raw: string): unknown }).parse(raw);
		if (value === undefined) continue;
		const current = IS_WEB && name === "thresholdMs" ? playThreshold() : getSetting(name);
		if (JSON.stringify(value) === JSON.stringify(current)) continue;
		if (ASK_FIRST.has(name) || isChosen(name)) {
			// The last period looked at is a memory, not a choice worth asking about.
			if (name !== "periodByProvider") res.settingsLeft.push({ name, current, saved: value, sends: SENDS.has(name) });
			continue;
		}
		setSetting(name, value as never);
		res.settings++;
		res.settingsRestored.push(name);
	}
	if (IS_WEB) restoreChoices(saved, res);
}

/** The same for what the web app keeps beside its settings. */
function restoreChoices(backup: Record<string, unknown>, res: ImportResult): void {
	for (const name of CHOICE_NAMES) {
		const { key, standard, ok } = CHOICES[name];
		const saved = backup[key];
		if (typeof saved !== "string" || !ok.test(saved)) continue;
		const chosen = readChoice(name);
		const current = chosen ?? standard;
		if (saved === current) continue;
		const sends = name === "compareWith" && asksListenBrainz(saved);
		if (sends || chosen !== null) {
			res.settingsLeft.push({ name, current, saved, sends });
			continue;
		}
		writeChoice(name, saved);
		res.settings++;
		res.settingsRestored.push(name);
	}
}

/** Whether this browser holds its own value for the setting. */
function isChosen(name: SettingName): boolean {
	try {
		return localStorage.getItem(SETTINGS[name].key) !== null;
	} catch {
		return false;
	}
}

/** Takes over settings from a backup after the user agreed to them. */
export function applySettings(list: SettingDifference[]): void {
	for (const d of list) {
		if (isChoice(d.name)) writeChoice(d.name, String(d.saved));
		else setSetting(d.name, d.saved as never);
		// In percent mode the seconds wouldn't be used.
		if (IS_WEB && d.name === "thresholdMs") setSetting("thresholdMode", "seconds");
	}
}

/** In percent mode there is no track length to apply it to, so 30 s stands in; a set 0 s stays 0. */
export function playThreshold(): number {
	return getSetting("thresholdMode") === "percent" ? 30_000 : getSetting("thresholdMs");
}

/** Hidden files, and kinds that can't hold plays. Everything else is opened: what is in a file decides, not its name. */
const NOT_OPENED = /^\.|\.(pdf|png|jpe?g|gif|webp|heic|svg|mp3|m4a|flac|wav|ogg|mp4|mov|html?|docx?|xlsx?|pptx?)$/i;

type FileLike = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

/** Turns the steps of each file into one share that only grows, at most every 100 ms. */
function progressOf(files: FileLike[], tell: ImportOptions["onProgress"]) {
	const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
	let before = 0;
	let last = Number.NEGATIVE_INFINITY;
	let shown = "";
	// Reading a file takes about a third of the time, checking and saving its plays the rest.
	const READING = 0.35;
	return {
		at(size: number, step: ImportProgress["step"], file: string, part: number) {
			const now = performance.now();
			if (!tell || (now - last < 100 && shown === `${step}${file}`)) return;
			last = now;
			shown = `${step}${file}`;
			const within = step === "reading" ? part * READING : READING + part * (1 - READING);
			tell({ step, file, share: (before + size * within) / total });
		},
		done(size: number) {
			before += size;
		},
	};
}

/**
 * One file or several at once (Safari unpacks Spotify's zip into its JSON files, or
 * someone picks them all). Plays are imported file by file, but the data trail
 * is built once from all of them: each file holds only part of the history.
 *
 * A file that can't be read is in `files` with its reason and doesn't lose what the others
 * brought. When no file brought anything, the first reason is thrown instead (with several
 * files as a `NothingImportedError`). Throws an `ImportStoppedError` when it ends early.
 */
export async function importFiles(files: FileLike[], options: ImportOptions = {}): Promise<ImportResult> {
	// The data trail is a page of the web app; the desktop app keeps ignoring those fields.
	const collector = IS_WEB ? new DataTrailCollector() : undefined;
	const total = emptyResult();
	const { signal } = options;
	// Reading a big file takes a while and writes nothing: a stop doesn't wait for it.
	const stopped = new Promise<never>((_, reject) => {
		if (signal?.aborted) reject(signal.reason);
		signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
	stopped.catch(() => {});
	// Safari unpacks more than the history (a ReadMe PDF): those are left out. A single file is always tried.
	const wanted = files.filter((f) => files.length === 1 || !NOT_OPENED.test(f.name));
	const progress = progressOf(wanted, options.onProgress);
	let firstError: unknown = null;
	let trailComplete = true;
	const seen = new Map<string, Set<string>>();
	for (const file of files) {
		if (!wanted.includes(file)) {
			total.files.push(fileResult(file.name, "skipped"));
			continue;
		}
		let parsed: Parsed;
		progress.at(file.size, "reading", file.name, 0);
		try {
			if (file.size > MAX_FILE_BYTES)
				throw new ImportFormatError(t("That file is over 300 MB. Split it or import the zip from Spotify instead."));
			// Spotify's extended export does carry a "skipped" flag, but it is often empty and means
			// "pressed next", not "barely heard". Plays and skips follow the user's own play threshold,
			// as for plays tracked live, so every source counts the same way.
			const read = async () => {
				const data = await file.arrayBuffer().catch(() => {
					// A folder, or a file that was moved or changed since it was picked.
					throw new ImportFormatError(t("This file couldn't be opened. Pick it again."));
				});
				return parseImport(file.name, data, playThreshold(), {
					collector,
					onProgress: (name, share) => {
						signal?.throwIfAborted();
						progress.at(file.size, "reading", name, share);
					},
				});
			};
			parsed = await Promise.race([read(), stopped]);
		} catch (err) {
			if (signal?.aborted) throw new ImportStoppedError(signal.reason, total);
			firstError ??= err;
			if (err instanceof ImportLimitError) trailComplete = false;
			const reason = err instanceof Error ? err.message : String(err);
			if (err instanceof NotHistoryError && files.length > 1) {
				total.files.push(fileResult(file.name, "skipped", reason));
				progress.done(file.size);
				continue;
			}
			total.files.push(fileResult(file.name, "failed", reason));
			total.errors++;
			if (total.errorDetails.length < 5) total.errorDetails.push(`${file.name}: ${reason}`);
			progress.done(file.size);
			continue;
		}
		const stored = seen.get(parsed.format) ?? new Set<string>();
		seen.set(parsed.format, stored);
		try {
			const saving = (name: string, share: number) => progress.at(file.size, "saving", name, share);
			addTo(total, await importRows(parsed, stored, saving, signal));
		} catch (err) {
			if (!(err instanceof ImportStoppedError)) throw err;
			addTo(total, err.result);
			throw new ImportStoppedError(err.cause, total);
		}
		const kept = collector && readTrail(parsed.trail);
		if (collector && parsed.trail) {
			const unread = kept ? (parsed.trail as TrailLedger).ts.length - kept.ts.length : "all";
			if (unread) total.trailUnread = unread;
		}
		if (kept) {
			const pause = pacer();
			for (let i = 0; i < kept.ts.length; i += 1000) {
				collector.addLedger(kept, i, i + 1000);
				if (pause.due()) await pause.now();
			}
		}
		progress.done(file.size);
		restoreSettings(parsed.settings, total);
	}
	const entries = trailComplete ? collector?.entries() : null;
	if (signal?.aborted) throw new ImportStoppedError(signal.reason, total);
	if (entries)
		total.trail = await saveDataTrail(entries).catch(() => {
			total.trailFailed = true;
			return false;
		});
	// Nothing came of any file: say why.
	if (firstError && total.imported === 0 && total.duplicates === 0 && !total.trail) {
		if (files.length === 1 || !(firstError instanceof Error)) throw firstError;
		throw new NothingImportedError(firstError.message, total);
	}
	// Getting the export again takes days, so ask the browser not to clear it.
	if (IS_WEB && total.imported > 0) void keepStorage();
	return total;
}

export const importFile = (file: FileLike, options?: ImportOptions): Promise<ImportResult> =>
	importFiles([file], options);
