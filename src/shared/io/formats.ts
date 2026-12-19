/**
 * Recognises and parses every history format LS accepts:
 *  - v3 export (JSON, format "listening-stats")
 *  - v2 backup ({ version: 1, events })
 *  - v1/v2 raw JSON array of play events
 *  - v1 and v2 CSV exports
 *  - Spotify's "Extended streaming history" (zip, or one of its JSON files)
 * Output rows are unvalidated; import.ts cleans them.
 *
 * For Spotify's files the web app can also ask for the data trail: totals of
 * what each entry holds besides the song (data-trail.ts has the rules).
 */

import { t } from "../i18n/i18n";
import { splitCsvRow } from "./csv";
import { type DataTrail, DataTrailCollector } from "./data-trail";
import { syntheticUris } from "./synthetic-uris";
import { ZipError, zipTexts } from "./zip";

export interface Parsed {
	format: string;
	rows: unknown[];
	/** Rows dropped on purpose (podcasts, zero-length), not errors. */
	ignored: number;
	/** Saved settings from a v3 backup, by localStorage key. */
	settings?: Record<string, unknown>;
	/** Spotify's files only, and only when asked for: what the entries hold besides the song. */
	trail?: DataTrail | null;
}

export class ImportFormatError extends Error {}

const V1_CSV = "Track,Artist,Album,Duration (ms),Played (ms),Started At,Ended At";
const V2_CSV = `${V1_CSV},Type,Track URI,Artist URI,Album URI,Album Art`;

const unformula = (s: string) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s);

async function parseCsv(text: string): Promise<Parsed> {
	const lines = text.split(/\r?\n/).filter((l) => l.trim());
	const header = (lines[0] ?? "").replace(/^﻿/, "").trim();
	const isV2 = header === V2_CSV;
	if (!isV2 && header !== V1_CSV) {
		if (/^(Period|Rank),/.test(header)) {
			throw new ImportFormatError(
				t("This CSV is a stats summary, not play history. Export your play history instead."),
			);
		}
		throw new ImportFormatError(t("This CSV isn't a play history export from Soundtrail."));
	}
	const rows: unknown[] = [];
	for (const line of lines.slice(1)) {
		const f = splitCsvRow(line).map(unformula);
		if (f.length < 7) {
			rows.push(null); // counted as an error by the cleaner
			continue;
		}
		const [trackName, artistName, albumName, dur, played, started, ended] = f;
		const uris =
			isV2 && f[8]
				? { trackUri: f[8], artistUri: f[9] ?? "", albumUri: f[10] ?? "" }
				: await syntheticUris(trackName, artistName, albumName);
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
			...uris,
		});
	}
	return { format: isV2 ? "Listening Stats CSV" : "Listening Stats v1 CSV", rows, ignored: 0 };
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
}

const isSpotifyRecord = (v: unknown): v is SpotifyRecord =>
	!!v && typeof v === "object" && "ms_played" in v && "ts" in v;

/**
 * Spotify history rows. Only track fields are read here: IP, country and
 * device fields never reach a play. The data trail counts them separately.
 */
async function fromSpotify(
	records: SpotifyRecord[],
	skipBelowMs: number,
): Promise<{ rows: unknown[]; ignored: number }> {
	const rows: unknown[] = [];
	let ignored = 0;
	for (const r of records) {
		const name = r.master_metadata_track_name;
		const played = typeof r.ms_played === "number" ? r.ms_played : 0;
		if (typeof name !== "string" || !name || r.spotify_episode_uri || r.episode_name || played <= 0) {
			ignored++;
			continue;
		}
		const artist = typeof r.master_metadata_album_artist_name === "string" ? r.master_metadata_album_artist_name : "";
		const album = typeof r.master_metadata_album_album_name === "string" ? r.master_metadata_album_album_name : "";
		const synth = await syntheticUris(name, artist, album);
		const endedAt = typeof r.ts === "string" ? Date.parse(r.ts) : Number.NaN; // ts = when the stream ended
		rows.push({
			trackName: name,
			artistName: artist,
			albumName: album,
			trackUri: typeof r.spotify_track_uri === "string" ? r.spotify_track_uri : synth.trackUri,
			artistUri: synth.artistUri,
			albumUri: synth.albumUri,
			durationMs: 0,
			playedMs: played,
			startedAt: endedAt - played,
			endedAt,
			type: played < skipBelowMs ? "skip" : "play",
		});
	}
	return { rows, ignored };
}

const SPOTIFY_FILE = /(^|\/)(Streaming_History_Audio_[^/]*|endsong_\d+)\.json$/i;
/** Video plays aren't imported as plays, but their entries carry the same device, country and IP fields. */
const SPOTIFY_VIDEO_FILE = /(^|\/)Streaming_History_Video_[^/]*\.json$/i;

export async function parseImport(
	name: string,
	data: ArrayBuffer,
	skipBelowMs: number,
	opts: { trail?: boolean; collector?: DataTrailCollector } = {},
): Promise<Parsed> {
	const lower = name.toLowerCase();
	// With a shared collector (several files picked at once) the caller builds one trail from all of them.
	const shared = opts.collector ?? null;
	const collector = shared ?? (opts.trail ? new DataTrailCollector() : null);
	const finish = () => (shared ? undefined : collector?.finish());
	if (lower.endsWith(".zip")) {
		const rows: unknown[] = [];
		let ignored = 0;
		let found = 0;
		try {
			// One file at a time: its text is dropped before the next is unpacked.
			const wanted = (n: string) => SPOTIFY_FILE.test(n) || (collector !== null && SPOTIFY_VIDEO_FILE.test(n));
			for await (const f of zipTexts(data, wanted)) {
				const audio = SPOTIFY_FILE.test(f.name);
				if (audio) found++;
				const j: unknown = JSON.parse(f.text);
				if (!Array.isArray(j)) continue;
				const records = j.filter(isSpotifyRecord);
				collector?.add(records);
				if (!audio) continue;
				const part = await fromSpotify(records, skipBelowMs);
				for (const r of part.rows) rows.push(r);
				ignored += part.ignored;
			}
		} catch (e) {
			if (e instanceof ZipError) throw new ImportFormatError(e.message);
			if (e instanceof SyntaxError) throw new ImportFormatError(t("A history file in the zip isn't valid JSON."));
			throw new ImportFormatError(t("Couldn't read the zip file."));
		}
		if (found === 0) {
			throw new ImportFormatError(
				t('No streaming history found in the zip. Request "Extended streaming history" from Spotify.'),
			);
		}
		return { format: "Spotify streaming history", rows, ignored, trail: finish() };
	}
	const text = new TextDecoder().decode(data);
	if (lower.endsWith(".csv")) return parseCsv(text);
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		throw new ImportFormatError(t("The file isn't valid JSON or CSV."));
	}
	if (json && typeof json === "object" && !Array.isArray(json)) {
		const o = json as Record<string, unknown>;
		if (o.format === "listening-stats" && Array.isArray(o.events)) {
			const settings =
				o.settings && typeof o.settings === "object" ? (o.settings as Record<string, unknown>) : undefined;
			return { format: "Listening Stats v3 export", rows: o.events, ignored: 0, settings };
		}
		if (o.version === 1 && Array.isArray(o.events))
			return { format: "Listening Stats v2 backup", rows: o.events, ignored: 0 };
		if ("topTracks" in o || "totalPlays" in o) {
			throw new ImportFormatError(t("This is a stats summary export, not play history."));
		}
	}
	if (Array.isArray(json)) {
		if (json.length > 0 && isSpotifyRecord(json[0])) {
			const records = json.filter(isSpotifyRecord);
			collector?.add(records);
			return {
				format: "Spotify streaming history",
				...(await fromSpotify(records, skipBelowMs)),
				trail: finish(),
			};
		}
		// "Account data" (StreamingHistory_music_0.json): only a year, and no ids to match plays by.
		const head = json[0] as Record<string, unknown> | undefined;
		if (head && typeof head === "object" && "endTime" in head && "msPlayed" in head) {
			throw new ImportFormatError(
				t(
					'This is the short history from "Account data" (one year, no song ids). Request "Extended streaming history" from Spotify and import that zip.',
				),
			);
		}
		return { format: "Listening Stats JSON", rows: json, ignored: 0 };
	}
	throw new ImportFormatError(t("Soundtrail doesn't recognise this file."));
}
