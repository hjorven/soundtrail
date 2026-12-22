/**
 * Recognises and parses every history format LS accepts:
 *  - v3 export (JSON, format "listening-stats")
 *  - v2 backup ({ version: 1, events })
 *  - v1/v2 raw JSON array of play events
 *  - v1 and v2 CSV exports
 *  - Spotify's "Extended streaming history" (zip, or one of its JSON files)
 * Output rows are unvalidated; import.ts cleans them.
 *
 * For Spotify's files the web app can also gather the data trail: totals of
 * what each entry holds besides the song (data-trail.ts has the rules).
 */

import { t } from "../i18n/i18n";
import { splitCsvRow } from "./csv";
import type { DataTrailCollector } from "./data-trail";
import { parseJson, TooManyEntriesError } from "./json-slices";
import { type Pacer, pacer } from "./pause";
import { type UriMaker, uriMaker } from "./synthetic-uris";
import { uriOk } from "./validate";
import { isZip, needsPassword, ZIP_LIMITS, ZipError, ZipLimitError, zipEntries, zipReader } from "./zip";

/** Far above any real history (200 entries a day for 27 years), but a crafted file stops here. */
export const MAX_ENTRIES = 2_000_000;

/**
 * Why an entry of Spotify's was left out on purpose: it isn't music, it was never heard
 * ("silent": 0 s) or it has no title.
 */
export type LeftOutKind = "podcast" | "audiobook" | "video" | "silent" | "untitled";
export type LeftOut = Partial<Record<LeftOutKind, number>>;

/** One history file: the picked file itself, or a file inside the zip. */
export interface ParsedFile {
	name: string;
	/** How many of `rows` came from it. The rows stand in the order of the files. */
	rows: number;
	/** Left out on purpose, and why. */
	ignored: number;
	leftOut?: LeftOut;
	/** Why it couldn't be read, in the page's language. */
	error?: string;
}

export interface Parsed {
	format: string;
	rows: unknown[];
	files: ParsedFile[];
	/** Entries left out on purpose, not errors. `files` says why. */
	ignored: number;
	/** Saved settings from a v3 backup, by localStorage key. */
	settings?: Record<string, unknown>;
	/** The data trail from a v3 backup, unchecked (trail-backup.ts reads it). */
	trail?: unknown;
}

export class ImportFormatError extends Error {}
/** Too much data to read. Unlike a broken file, it may have left half of its entries in the data trail's collector. */
export class ImportLimitError extends ImportFormatError {}

const tooMany = () =>
	new ImportLimitError(t("This file has over {n} million entries, more than this app will read.", { n: 2 }));
const isSyntaxError = (e: unknown) => e instanceof SyntaxError;

/** The result for a file that isn't a zip. */
const single = (name: string, format: string, rows: unknown[], ignored = 0, leftOut: LeftOut = {}): Parsed => ({
	format,
	rows,
	ignored,
	files: [{ name, rows: rows.length, ignored, leftOut }],
});

const V1_CSV = "Track,Artist,Album,Duration (ms),Played (ms),Started At,Ended At";
/** An extra last column, only in files that hold a play from a private session. */
export const CSV_PRIVATE = "Private Session";
export const V2_CSV = `${V1_CSV},Type,Track URI,Artist URI,Album URI,Album Art`;

const unformula = (s: string) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s);

async function parseCsv(name: string, text: string, pause: Pacer): Promise<Parsed> {
	const lines = text.split(/\r?\n/).filter((l) => l.trim());
	const header = (lines[0] ?? "").replace(/^﻿/, "").trim();
	const hasPrivate = header === `${V2_CSV},${CSV_PRIVATE}`;
	const isV2 = hasPrivate || header === V2_CSV;
	if (!isV2 && header !== V1_CSV) {
		if (/^(Period|Rank),/.test(header)) {
			throw new ImportFormatError(
				t("This CSV is a stats summary, not play history. Export your play history instead."),
			);
		}
		throw new ImportFormatError(t("This CSV isn't a play history export from Soundtrail."));
	}
	if (lines.length - 1 > MAX_ENTRIES) throw tooMany();
	const rows: unknown[] = [];
	const uris = uriMaker();
	for (const line of lines.slice(1)) {
		if (pause.due()) await pause.now();
		const f = splitCsvRow(line).map(unformula);
		if (f.length < 7) {
			rows.push(null); // counted as an error by the cleaner
			continue;
		}
		const [trackName, artistName, albumName, dur, played, started, ended] = f;
		const ids =
			isV2 && f[8]
				? { trackUri: f[8], artistUri: f[9] ?? "", albumUri: f[10] ?? "" }
				: {
						trackUri: await uris.track(trackName, artistName, albumName),
						artistUri: await uris.artist(artistName),
						albumUri: await uris.album(artistName, albumName),
					};
		rows.push({
			trackName,
			artistName,
			albumName,
			durationMs: Number(dur),
			playedMs: Number(played),
			startedAt: Date.parse(started),
			endedAt: Date.parse(ended),
			type: isV2 && f[7] === "skip" ? "skip" : "play",
			albumArt: isV2 ? f[11] : undefined,
			incognito: hasPrivate && f[12] === "yes" ? true : undefined,
			...ids,
		});
	}
	return single(name, isV2 ? "Listening Stats CSV" : "Listening Stats v1 CSV", rows);
}

interface SpotifyRecord {
	ts?: unknown;
	ms_played?: unknown;
	master_metadata_track_name?: unknown;
	master_metadata_album_artist_name?: unknown;
	master_metadata_album_album_name?: unknown;
	spotify_track_uri?: unknown;
	episode_name?: unknown;
	spotify_episode_uri?: unknown;
	incognito_mode?: unknown;
	audiobook_title?: unknown;
	audiobook_uri?: unknown;
	audiobook_chapter_title?: unknown;
	audiobook_chapter_uri?: unknown;
}

const isAudiobook = (r: SpotifyRecord) =>
	!!(r.audiobook_title || r.audiobook_uri || r.audiobook_chapter_title || r.audiobook_chapter_uri);

const isSpotifyRecord = (v: unknown): v is SpotifyRecord =>
	!!v && typeof v === "object" && "ms_played" in v && "ts" in v;

interface SpotifyOptions {
	skipBelowMs: number;
	/** Music videos aren't plays here, whether their file comes in the zip or on its own. */
	video: boolean;
	collector: DataTrailCollector | null;
	uris: UriMaker;
	pause: Pacer;
}

/** Why an entry is no play; null when it is one. */
function leftOutKind(r: SpotifyRecord, played: number, video: boolean): LeftOutKind | null {
	if (r.spotify_episode_uri || r.episode_name) return "podcast";
	if (isAudiobook(r)) return "audiobook";
	if (video) return "video";
	const name = r.master_metadata_track_name;
	if (typeof name !== "string" || !name) return "untitled";
	return played > 0 ? null : "silent";
}

/**
 * Spotify history rows. Only track fields and the private session switch are
 * read here: IP, country and device fields never reach a play. The data trail
 * counts them separately.
 */
async function fromSpotify(
	list: unknown[],
	o: SpotifyOptions,
): Promise<{ rows: unknown[]; ignored: number; leftOut: LeftOut }> {
	const rows: unknown[] = [];
	const leftOut: LeftOut = {};
	let ignored = 0;
	for (const r of list) {
		if (o.pause.due()) await o.pause.now();
		if (!isSpotifyRecord(r)) {
			if (!o.video) rows.push(null); // counted as an error by the cleaner
			continue;
		}
		o.collector?.add([r]);
		const played = typeof r.ms_played === "number" ? r.ms_played : 0;
		const why = leftOutKind(r, played, o.video);
		if (why) {
			ignored++;
			leftOut[why] = (leftOut[why] ?? 0) + 1;
			continue;
		}
		const name = r.master_metadata_track_name as string;
		const artist = typeof r.master_metadata_album_artist_name === "string" ? r.master_metadata_album_artist_name : "";
		const album = typeof r.master_metadata_album_album_name === "string" ? r.master_metadata_album_album_name : "";
		// An id in an unknown shape must not cost the play.
		const uri = r.spotify_track_uri;
		const endedAt = typeof r.ts === "string" ? Date.parse(r.ts) : Number.NaN; // ts = when the stream ended
		rows.push({
			trackName: name,
			artistName: artist,
			albumName: album,
			trackUri: uri && uriOk(uri) ? uri : await o.uris.track(name, artist, album),
			artistUri: await o.uris.artist(artist),
			albumUri: await o.uris.album(artist, album),
			durationMs: 0,
			playedMs: played,
			startedAt: endedAt - played,
			endedAt,
			type: played < o.skipBelowMs ? "skip" : "play",
			incognito: r.incognito_mode === true ? true : undefined,
		});
	}
	return { rows, ignored, leftOut };
}

const SPOTIFY = "Spotify streaming history";
// "endsong_0 (1).json" is what a browser calls a second download, and some programs save it as ".json.txt".
const SPOTIFY_FILE = /(^|\/)(Streaming_History_Audio_|endsong_\d)[^/]*\.json[^/]*$/i;
/** Video plays aren't imported as plays, but their entries carry the same device, country and IP fields. */
const SPOTIFY_VIDEO_FILE = /(^|\/)Streaming_History_Video_[^/]*$/i;
/** "Account data": StreamingHistory0.json, StreamingHistory_music_0.json. */
const SHORT_HISTORY_FILE = /(^|\/)StreamingHistory(_[a-z]+_)?\d+\.json$/i;

const shortHistory = () =>
	new ImportFormatError(
		t(
			'This is the short history from "Account data" (one year, no song ids). Request "Extended streaming history" from Spotify and import that zip.',
		),
	);

/** Every history file in the zip. One that can't be read is reported and the others still count. */
async function parseZip(
	data: ArrayBuffer,
	spotify: Omit<SpotifyOptions, "video">,
	onProgress?: (file: string, share: number) => void,
): Promise<Parsed> {
	const all = zipEntries(data);
	const history = all.filter((e) => SPOTIFY_FILE.test(e.name) || SPOTIFY_VIDEO_FILE.test(e.name));
	if (history.length > ZIP_LIMITS.maxEntries)
		throw new ImportLimitError(
			t("The zip has {n} history files; at most {max} are read.", { n: history.length, max: ZIP_LIMITS.maxEntries }),
		);
	if (history.length > 0 && history.every((e) => e.encrypted)) throw new ImportFormatError(needsPassword());
	if (history.length === 0) {
		if (all.some((e) => SHORT_HISTORY_FILE.test(e.name))) throw shortHistory();
		if (all.some((e) => /\.zip$/i.test(e.name)))
			throw new ImportFormatError(t("There is another zip inside this zip. Unpack it once and pick the zip inside."));
		throw new ImportFormatError(
			t('No streaming history found in the zip. Request "Extended streaming history" from Spotify.'),
		);
	}
	const out: Parsed = { format: SPOTIFY, rows: [], files: [], ignored: 0 };
	const read = zipReader(data);
	const bytes = history.reduce((sum, e) => sum + e.compressedSize, 0) || 1;
	let done = 0;
	let left = MAX_ENTRIES;
	// One file at a time: its text is dropped before the next is unpacked.
	for (const e of history) {
		const name = e.name.slice(e.name.lastIndexOf("/") + 1);
		onProgress?.(name, done / bytes);
		done += e.compressedSize;
		const file: ParsedFile = { name, rows: 0, ignored: 0 };
		out.files.push(file);
		let list: unknown;
		try {
			list = await parseJson(await read(e), left, spotify.pause);
		} catch (err) {
			if (err instanceof ZipLimitError) throw new ImportLimitError(err.message);
			if (err instanceof TooManyEntriesError) throw tooMany();
			if (err instanceof ZipError) file.error = err.message;
			else if (isSyntaxError(err)) file.error = t("The file isn't valid JSON. It may be cut off.");
			else throw err;
			continue;
		}
		if (!Array.isArray(list)) {
			file.error = t("Soundtrail doesn't recognise this file.");
			continue;
		}
		left -= list.length;
		const part = await fromSpotify(list, { ...spotify, video: SPOTIFY_VIDEO_FILE.test(name) });
		for (const r of part.rows) out.rows.push(r);
		file.rows = part.rows.length;
		file.ignored = part.ignored;
		file.leftOut = part.leftOut;
		out.ignored += part.ignored;
	}
	if (out.files.every((f) => f.error)) throw new ImportFormatError(`${out.files[0].name}: ${out.files[0].error}`);
	return out;
}

export async function parseImport(
	name: string,
	data: ArrayBuffer,
	skipBelowMs: number,
	/** `collector` gathers the data trail; the caller builds one trail from all files picked together. */
	opts: { collector?: DataTrailCollector; onProgress?: (file: string, share: number) => void } = {},
): Promise<Parsed> {
	const pause = pacer();
	const spotify = { skipBelowMs, collector: opts.collector ?? null, uris: uriMaker(), pause };
	if (data.byteLength === 0) throw new ImportFormatError(t("The file is empty."));
	const lower = name.toLowerCase();
	if (lower.endsWith(".zip") || isZip(data)) {
		try {
			return await parseZip(data, spotify, opts.onProgress);
		} catch (e) {
			if (e instanceof ImportFormatError) throw e;
			if (e instanceof ZipLimitError) throw new ImportLimitError(e.message);
			if (e instanceof ZipError) throw new ImportFormatError(e.message);
			throw new ImportFormatError(t("Couldn't read the zip file."));
		}
	}
	const text = new TextDecoder().decode(data);
	// By its first line, or by its name unless it is plainly JSON.
	if (text.startsWith(V1_CSV) || (lower.includes(".csv") && !/^\s*[[{]/.test(text))) return parseCsv(name, text, pause);
	let json: unknown;
	try {
		json = await parseJson(text, MAX_ENTRIES, pause);
	} catch (e) {
		if (e instanceof TooManyEntriesError) throw tooMany();
		throw new ImportFormatError(t("The file isn't valid JSON or CSV."));
	}
	if (json && typeof json === "object" && !Array.isArray(json)) {
		const o = json as Record<string, unknown>;
		if (o.format === "listening-stats" && Array.isArray(o.events)) {
			const settings =
				o.settings && typeof o.settings === "object" ? (o.settings as Record<string, unknown>) : undefined;
			return { ...single(name, "Listening Stats v3 export", o.events), settings, trail: o.trail };
		}
		if (o.version === 1 && Array.isArray(o.events)) return single(name, "Listening Stats v2 backup", o.events);
		if ("topTracks" in o || "totalPlays" in o) {
			throw new ImportFormatError(t("This is a stats summary export, not play history."));
		}
	}
	if (Array.isArray(json)) {
		// Any entry decides, not the first: one broken entry must not hide the rest.
		if (json.some(isSpotifyRecord)) {
			const { rows, ignored, leftOut } = await fromSpotify(json, { ...spotify, video: SPOTIFY_VIDEO_FILE.test(name) });
			return single(name, SPOTIFY, rows, ignored, leftOut);
		}
		// "Account data" (StreamingHistory_music_0.json): only a year, and no ids to match plays by.
		if (json.some((r) => r && typeof r === "object" && "endTime" in r && "msPlayed" in r)) throw shortHistory();
		return single(name, "Listening Stats JSON", json);
	}
	throw new ImportFormatError(t("Soundtrail doesn't recognise this file."));
}
