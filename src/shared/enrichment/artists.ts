/**
 * Looks up genres and images for artists in the local history.
 *
 * First choice is Spotify's own Web API with the client's token (nothing goes
 * to anyone but Spotify). Spotify often throttles that token for long
 * stretches, so when allowed, stats.fm's public search is used instead: it
 * gets artist names (never a username) and results are only accepted when
 * the Spotify artist id matches exactly. That second source is used when the
 * user connected stats.fm or turned on "genres via stats.fm".
 */
import { LOG_PREFIX } from "../constants/app";
import { IS_WEB } from "../constants/env";
import { getJson } from "../net/http";
import { isConnected } from "../providers/registry";
import { getSetting } from "../settings/registry";
import { allArtistRecords, putArtistRecords } from "../storage/artists";
import { forEachPlayEventChunk } from "../storage/play-events";
import type { ArtistRecord } from "../types/play-event";
import { norm } from "./art";

const BATCH = 50;
const SPOTIFY_ARTIST = /^spotify:artist:[A-Za-z0-9]{22}$/;
const STALE_MS = 30 * 86_400_000;
let pausedUntil = 0;

interface WebArtist {
	id: string;
	name: string;
	genres?: string[];
	images?: Array<{ url: string; width?: number }>;
}

export class RateLimited extends Error {
	constructor(
		public retryAfterMs: number,
		message = `Spotify asked to wait ${Math.round(retryAfterMs / 1000)}s`,
	) {
		super(message);
	}
}

/** Retry gap when Spotify's API can't be reached (offline, blocked). */
const UNREACHABLE_RETRY_MS = 5 * 60_000;

function token(): string | undefined {
	try {
		return Spicetify.Platform?.AuthorizationAPI?.getState?.()?.token?.accessToken;
	} catch {
		return undefined;
	}
}

/** One Web API call for up to 50 artist ids. */
export async function fetchArtists(ids: string[]): Promise<WebArtist[]> {
	const t = token();
	if (!t) throw new Error("No Spotify session token");
	// A network failure is expected now and then; it waits like a rate limit
	// instead of being reported as a crash.
	const res = await fetch(`https://api.spotify.com/v1/artists?ids=${ids.join(",")}`, {
		headers: { Authorization: `Bearer ${t}` },
	}).catch(() => {
		throw new RateLimited(UNREACHABLE_RETRY_MS, "Couldn't reach Spotify, retrying in 5 minutes");
	});
	if (res.status === 429) throw new RateLimited((Number(res.headers.get("retry-after")) || 60) * 1000);
	// The session token expired between reading and use; Spotify renews it itself.
	if (res.status === 401) throw new RateLimited(60_000, "Spotify session expired, retrying in a minute");
	if (!res.ok) throw new Error(`Spotify artist lookup failed (${res.status})`);
	const body = (await res.json()) as { artists?: Array<WebArtist | null> };
	return (body.artists ?? []).filter((a): a is WebArtist => !!a && typeof a.id === "string");
}

async function artistsNeedingLookupWithNames(now = Date.now(), since = 0): Promise<Map<string, string>> {
	const records = await allArtistRecords();
	const want = new Map<string, string>();
	await forEachPlayEventChunk(since, now + 1, (rows) => {
		for (const e of rows) {
			// Imported Spotify histories have no artist ids, only stand-ins (matched by name on stats.fm).
			if (!SPOTIFY_ARTIST.test(e.artistUri) && !e.artistUri.startsWith("listening-stats:artist:")) continue;
			const r = records.get(e.artistUri);
			if (!r || now - r.updatedAt > STALE_MS) want.set(e.artistUri, e.artistName.trim());
		}
	});
	return want;
}

function toRecord(a: WebArtist, now: number): ArtistRecord {
	const img = [...(a.images ?? [])].sort((x, y) => (x.width ?? 0) - (y.width ?? 0)).find((i) => (i.width ?? 0) >= 160);
	return {
		uri: `spotify:artist:${a.id}`,
		name: a.name,
		genres: Array.isArray(a.genres) ? a.genres.filter((g) => typeof g === "string") : [],
		imageUrl: img?.url ?? a.images?.[0]?.url ?? null,
		updatedAt: now,
	};
}

/** Whether artist names may go to stats.fm for genre lookups. */
export function statsFmGenresAllowed(): boolean {
	return getSetting("genresViaStatsFm") || isConnected("statsfm");
}

interface SfmSearchArtist {
	name: string;
	genres?: string[];
	image?: string | null;
	externalIds?: { spotify?: string[] };
}

async function searchStatsFm(name: string): Promise<SfmSearchArtist[]> {
	const qs = new URLSearchParams({ query: name, type: "artist", limit: "10" });
	const body = await getJson<{ items?: { artists?: SfmSearchArtist[] } }>(
		`https://api.stats.fm/api/v1/search/elastic?${qs}`,
	);
	return body?.items?.artists ?? [];
}

/** The first result with exactly this name; search lists the most popular first. */
const byName = (hits: SfmSearchArtist[], name: string) => hits.find((a) => norm(a.name ?? "") === norm(name));

/**
 * One artist through stats.fm search, accepted only on an exact Spotify id
 * match, or on an exact name match for imports that carry no artist id.
 */
export async function lookupViaStatsFm(uri: string, name: string): Promise<ArtistRecord> {
	const hits = await searchStatsFm(name);
	const hit = SPOTIFY_ARTIST.test(uri)
		? hits.find((a) => a.externalIds?.spotify?.includes(uri.slice("spotify:artist:".length)))
		: byName(hits, name);
	// No match is saved too (empty genres), so the artist isn't searched again for a month.
	return {
		uri,
		name,
		genres: hit?.genres?.filter((g) => typeof g === "string") ?? [],
		imageUrl: hit?.image ?? null,
		updatedAt: Date.now(),
	};
}

/** An artist photo by name, for enrichment/art. undefined when stats.fm may not be asked. */
export async function statsFmArtistImage(name: string): Promise<string | null | undefined> {
	if (!statsFmGenresAllowed()) return undefined;
	return byName(await searchStatsFm(name), name)?.image ?? null;
}

const STATSFM_PER_RUN = 60;

/**
 * Looks up at most `maxBatches` Spotify batches, then (when allowed) up to
 * 60 more artists through stats.fm. Returns how many artists were saved.
 */
export async function enrichArtists(
	maxBatches = 4,
	lookup = fetchArtists,
	viaStatsFm = lookupViaStatsFm,
	/** A person pressed a button and waits for an answer: say when stats.fm couldn't be reached at all. */
	opts: { failLoudly?: boolean } = {},
): Promise<number> {
	const need = await artistsNeedingLookupWithNames();
	const uris = [...need.keys()].filter((u) => SPOTIFY_ARTIST.test(u));
	const standIns = [...need.keys()].filter((u) => !SPOTIFY_ARTIST.test(u));
	let saved = 0;
	let next = 0;
	// The browser build has no Spotify session token; only stats.fm can answer there.
	if (!IS_WEB && Date.now() >= pausedUntil) {
		for (; next < uris.length && next / BATCH < maxBatches; next += BATCH) {
			const ids = uris.slice(next, next + BATCH).map((u) => u.slice("spotify:artist:".length));
			try {
				const now = Date.now();
				const found = await lookup(ids);
				await putArtistRecords(found.map((a) => toRecord(a, now)));
				saved += found.length;
			} catch (err) {
				if (err instanceof RateLimited) {
					pausedUntil = Date.now() + err.retryAfterMs;
					console.info(`${LOG_PREFIX} artist lookup paused: ${err.message}`);
					break;
				}
				throw err;
			}
		}
	}
	if (!statsFmGenresAllowed()) return saved;
	const rest = [...uris.slice(next), ...standIns].slice(0, STATSFM_PER_RUN);
	let failed = 0;
	let lastError: unknown = null;
	for (let i = 0; i < rest.length; i += 6) {
		const batch = await Promise.all(
			rest.slice(i, i + 6).map((u) =>
				viaStatsFm(u, need.get(u) ?? "").catch((err: unknown) => {
					failed++;
					lastError = err;
					return null;
				}),
			),
		);
		const ok = batch.filter((r): r is ArtistRecord => !!r);
		await putArtistRecords(ok);
		saved += ok.length;
	}
	// One artist failing is fine; every one failing means stats.fm couldn't be reached,
	// which the caller should say instead of "no new genres".
	if (opts.failLoudly && rest.length > 0 && failed === rest.length)
		throw lastError ?? new Error("stats.fm lookup failed");
	return saved;
}
