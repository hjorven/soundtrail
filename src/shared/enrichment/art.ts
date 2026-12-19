/**
 * Covers and artist photos for sources that don't bring their own: an
 * imported Spotify history has names and track ids but no pictures, Last.fm
 * only returns a placeholder star, ListenBrainz has no artist photos.
 *
 * There is no Soundtrail server, so the browser asks public sources that
 * allow it directly, and only for the items on screen:
 * - Songs and albums with a Spotify track id: Spotify's oEmbed endpoint
 *   (the track id goes to Spotify, nothing else).
 * - Other songs and albums: MusicBrainz search by name, then the Cover Art
 *   Archive.
 * - Artists: stats.fm search by name when the user allowed stats.fm,
 *   otherwise MusicBrainz, then the photo Wikidata lists for that artist
 *   (from Wikimedia Commons).
 * Names are sent, never an account. Results, misses included, are kept in
 * their own IndexedDB database so each item is looked up once a month at most.
 * The "coverLookup" setting turns all of it off.
 */
import { emit } from "../constants/events";
import { getJson, HttpError } from "../net/http";
import { getSetting } from "../settings/registry";
import { req, txDone } from "../storage/idb";

export const ART_DB_NAME = "soundtrail-art";
const STORE = "art";
/** A miss is asked again after this long (new covers get added upstream). */
const MISS_TTL_MS = 30 * 86_400_000;
/** MusicBrainz allows one request a second per client. */
const MB_GAP_MS = 1100;
const MB = "https://musicbrainz.org/ws/2";
export const ART_FOUND = "soundtrail:art-found";

export type ArtKind = "artist" | "album" | "track";

export interface ArtWant {
	kind: ArtKind;
	name: string;
	/** Artist of an album or song. */
	artist?: string;
	/** Album of a song. */
	album?: string;
	/** A Spotify track uri on this song or album, when known. */
	trackUri?: string;
	/** Position on screen; lower is looked up first. */
	rank?: number;
}

interface Entry {
	key: string;
	url: string | null;
	at: number;
}

/** Lowercase, no accents, letters and digits only: "Beyoncé" and "BEYONCE" match. */
export function norm(s: string): string {
	return s
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/** "Abbey Road (Remastered 2019)" and "Song - 2004 Remaster" without the edition note. */
export function baseTitle(s: string): string {
	const cut = s
		.replace(
			/\s*[([][^)\]]*(remaster|deluxe|edition|version|live|mono|stereo|anniversary|expanded|bonus|feat|with)[^)\]]*[)\]]/gi,
			"",
		)
		.replace(/\s+-\s+.*(remaster|version|edit|mix|live|single|mono|stereo).*$/i, "")
		.trim();
	return cut || s.trim();
}

export function artKey(w: Pick<ArtWant, "kind" | "name" | "artist">): string {
	return w.kind === "artist"
		? `artist:${norm(w.name)}`
		: `${w.kind}:${norm(w.artist ?? "")}|${norm(baseTitle(w.name))}`;
}

// ---- storage -------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
	if (!dbPromise) {
		dbPromise = new Promise((resolve, reject) => {
			const r = indexedDB.open(ART_DB_NAME, 1);
			r.onupgradeneeded = () => {
				if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "key" });
			};
			r.onsuccess = () => {
				// A wipe deletes this database; let it go instead of blocking the delete.
				r.result.onversionchange = () => {
					r.result.close();
					dbPromise = null;
					cache = null;
				};
				resolve(r.result);
			};
			r.onerror = () => reject(r.error);
		});
		dbPromise.catch(() => {
			dbPromise = null;
		});
	}
	return dbPromise;
}

let cache: Map<string, Entry> | null = null;
let loading: Promise<Map<string, Entry>> | null = null;

async function loadCache(): Promise<Map<string, Entry>> {
	if (cache) return cache;
	if (!loading) {
		loading = (async () => {
			try {
				const d = await db();
				const rows = (await req(d.transaction(STORE).objectStore(STORE).getAll())) as Entry[];
				cache = new Map(rows.map((r) => [r.key, r]));
			} catch {
				// Private windows can refuse IndexedDB: keep results for this visit only.
				cache = new Map();
			}
			loading = null;
			return cache;
		})();
	}
	return loading;
}

async function save(e: Entry): Promise<void> {
	(await loadCache()).set(e.key, e);
	try {
		const d = await db();
		const tx = d.transaction(STORE, "readwrite");
		tx.objectStore(STORE).put(e);
		await txDone(tx);
	} catch {
		// Kept in memory; asked again on the next visit.
	}
}

// ---- sources -------------------------------------------------------------

/** Spotify's oEmbed answers with the album cover of a track. Off for the visit once it can't be reached. */
let oembedOff = false;
async function viaSpotify(trackUri: string): Promise<string | null | undefined> {
	const id = /^spotify:track:([A-Za-z0-9]{22})$/.exec(trackUri)?.[1];
	if (!id || oembedOff) return undefined;
	try {
		const body = await getJson<{ thumbnail_url?: string }>(
			`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`,
			{ timeoutMs: 10_000 },
		);
		return typeof body.thumbnail_url === "string" && body.thumbnail_url.startsWith("https://")
			? body.thumbnail_url
			: null;
	} catch (err) {
		if (err instanceof HttpError && err.kind === "not-found") return null;
		if (err instanceof HttpError && (err.kind === "offline" || err.kind === "circuit-open")) oembedOff = true;
		return undefined;
	}
}

let mbNext = 0;
async function mb<T>(path: string): Promise<T> {
	const wait = mbNext - Date.now();
	mbNext = Math.max(Date.now(), mbNext) + MB_GAP_MS;
	if (wait > 0) await new Promise((r) => setTimeout(r, wait));
	return getJson<T>(`${MB}/${path}${path.includes("?") ? "&" : "?"}fmt=json`, { timeoutMs: 15_000 });
}

/** Lucene phrase for MusicBrainz search. */
const phrase = (s: string) => `"${s.replace(/["\\]/g, " ").trim()}"`;

interface MbCredit {
	name?: string;
	artist?: { id?: string; name?: string };
}
interface MbReleaseGroup {
	id: string;
	title?: string;
	score?: number;
	"artist-credit"?: MbCredit[];
}

const creditMatches = (credits: MbCredit[] | undefined, artist: string) =>
	!artist || !!credits?.some((c) => norm(c.artist?.name ?? c.name ?? "") === norm(artist));

async function caaFront(releaseGroupId: string): Promise<string | null> {
	try {
		const body = await getJson<{ images?: { front?: boolean; image?: string; thumbnails?: Record<string, string> }[] }>(
			`https://coverartarchive.org/release-group/${releaseGroupId}`,
			{ timeoutMs: 15_000 },
		);
		const img = body.images?.find((i) => i.front) ?? body.images?.[0];
		const url = img?.thumbnails?.["250"] ?? img?.thumbnails?.small ?? img?.image;
		return url ? url.replace(/^http:/, "https:") : null;
	} catch (err) {
		if (err instanceof HttpError && err.kind === "not-found") return null;
		throw err;
	}
}

async function albumViaMusicBrainz(album: string, artist: string): Promise<string | null> {
	const title = baseTitle(album);
	const q = artist ? `releasegroup:${phrase(title)} AND artist:${phrase(artist)}` : `releasegroup:${phrase(title)}`;
	const body = await mb<{ "release-groups"?: MbReleaseGroup[] }>(
		`release-group?query=${encodeURIComponent(q)}&limit=5`,
	);
	const hits = (body["release-groups"] ?? []).filter(
		(g) =>
			(g.score ?? 0) >= 80 &&
			norm(baseTitle(g.title ?? "")) === norm(title) &&
			creditMatches(g["artist-credit"], artist),
	);
	for (const g of hits.slice(0, 2)) {
		const url = await caaFront(g.id);
		if (url) return url;
	}
	return null;
}

async function trackViaMusicBrainz(track: string, artist: string): Promise<string | null> {
	const q = `recording:${phrase(baseTitle(track))}${artist ? ` AND artist:${phrase(artist)}` : ""}`;
	const body = await mb<{
		recordings?: {
			title?: string;
			score?: number;
			"artist-credit"?: MbCredit[];
			releases?: { "release-group"?: { id?: string; "primary-type"?: string } }[];
		}[];
	}>(`recording?query=${encodeURIComponent(q)}&limit=5`);
	const tried = new Set<string>();
	for (const r of body.recordings ?? []) {
		if ((r.score ?? 0) < 80 || norm(baseTitle(r.title ?? "")) !== norm(baseTitle(track))) continue;
		if (!creditMatches(r["artist-credit"], artist)) continue;
		// Albums and singles before compilations.
		const groups = (r.releases ?? [])
			.map((x) => x["release-group"])
			.filter((g): g is { id: string; "primary-type"?: string } => !!g?.id)
			.sort((a, b) => Number(a["primary-type"] !== "Album") - Number(b["primary-type"] !== "Album"));
		for (const g of groups) {
			if (tried.has(g.id) || tried.size >= 3) continue;
			tried.add(g.id);
			const url = await caaFront(g.id);
			if (url) return url;
		}
	}
	return null;
}

async function commonsThumb(file: string): Promise<string | null> {
	const qs = new URLSearchParams({
		action: "query",
		titles: `File:${file}`,
		prop: "imageinfo",
		iiprop: "url",
		iiurlwidth: "330",
		format: "json",
		origin: "*",
	});
	const body = await getJson<{ query?: { pages?: Record<string, { imageinfo?: { thumburl?: string }[] }> } }>(
		`https://commons.wikimedia.org/w/api.php?${qs}`,
	);
	const page = Object.values(body.query?.pages ?? {})[0];
	return page?.imageinfo?.[0]?.thumburl ?? null;
}

async function artistViaMusicBrainz(name: string): Promise<string | null> {
	const body = await mb<{ artists?: { id: string; name?: string; score?: number }[] }>(
		`artist?query=${encodeURIComponent(`artist:${phrase(name)}`)}&limit=5`,
	);
	const hit = (body.artists ?? []).find((a) => (a.score ?? 0) >= 90 && norm(a.name ?? "") === norm(name));
	if (!hit) return null;
	const detail = await mb<{ relations?: { type?: string; url?: { resource?: string } }[] }>(
		`artist/${hit.id}?inc=url-rels`,
	);
	const rels = detail.relations ?? [];
	const commons = rels.find((r) => r.type === "image")?.url?.resource;
	let file = commons?.includes("commons.wikimedia.org/wiki/File:")
		? decodeURIComponent(commons.slice(commons.indexOf("File:") + 5))
		: undefined;
	if (!file) {
		const qid = rels.find((r) => r.type === "wikidata")?.url?.resource?.match(/(Q\d+)$/)?.[1];
		if (!qid) return null;
		const claims = await getJson<{ claims?: { P18?: { mainsnak?: { datavalue?: { value?: string } } }[] } }>(
			`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=P18&format=json&origin=*`,
		);
		file = claims.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
	}
	return file ? commonsThumb(file.replace(/_/g, " ")) : null;
}

/** Set by the caller that knows whether stats.fm may be asked (enrichment/artists). */
type NameLookup = (name: string) => Promise<string | null | undefined>;
let statsFm: NameLookup | null = null;
export function setStatsFmArtistLookup(fn: NameLookup | null): void {
	statsFm = fn;
}

/** A url, null for "there is none", undefined for "couldn't ask now". */
async function resolve(w: ArtWant): Promise<string | null | undefined> {
	if (w.kind === "artist") {
		if (statsFm) {
			const url = await statsFm(w.name).catch(() => undefined);
			if (url) return url;
		}
		return artistViaMusicBrainz(w.name);
	}
	if (w.trackUri) {
		const url = await viaSpotify(w.trackUri);
		if (url !== undefined) return url;
	}
	if (w.kind === "album") return albumViaMusicBrainz(w.name, w.artist ?? "");
	// A song's cover is its album's: ask once per album.
	if (w.album) {
		const url = await lookup({ kind: "album", name: w.album, artist: w.artist });
		if (url) return url;
	}
	return trackViaMusicBrainz(w.name, w.artist ?? "");
}

// ---- queue ---------------------------------------------------------------

const inflight = new Map<string, Promise<string | null | undefined>>();
const queue: { key: string; want: ArtWant; seq: number }[] = [];
let seq = 0;
let running = 0;
const PARALLEL = 3;
/** Keys that failed for a reason other than "none exists": not retried this visit. */
const failed = new Set<string>();

function lookup(w: ArtWant): Promise<string | null | undefined> {
	const key = artKey(w);
	const hit = cache?.get(key);
	if (hit && (hit.url || Date.now() - hit.at < MISS_TTL_MS)) return Promise.resolve(hit.url);
	let p = inflight.get(key);
	if (!p) {
		p = resolve(w).then(
			async (url) => {
				if (url !== undefined) await save({ key, url, at: Date.now() });
				else failed.add(key);
				return url;
			},
			() => {
				failed.add(key);
				return undefined;
			},
		);
		inflight.set(key, p);
		void p.finally(() => inflight.delete(key));
	}
	return p;
}

let notifyTimer: ReturnType<typeof setTimeout> | undefined;
function notify(): void {
	if (notifyTimer) return;
	notifyTimer = setTimeout(() => {
		notifyTimer = undefined;
		emit(ART_FOUND);
	}, 800);
}

function pump(): void {
	// The switch went off: drop what's waiting, so no new request starts.
	if (!coverLookupOn()) {
		queue.length = 0;
		return;
	}
	while (running < PARALLEL && queue.length) {
		queue.sort((a, b) => (a.want.rank ?? 99) - (b.want.rank ?? 99) || a.seq - b.seq);
		const job = queue.shift();
		if (!job) break;
		running++;
		void lookup(job.want)
			.then((url) => {
				if (url) notify();
			})
			.finally(() => {
				running--;
				pump();
			});
	}
}

export function coverLookupOn(): boolean {
	return getSetting("coverLookup");
}

/**
 * Pictures already found for these items (key → url), and a background
 * lookup for the rest when the setting allows it. ART_FOUND fires once new
 * pictures are in.
 */
export async function knownArt(wants: ArtWant[]): Promise<Map<string, string>> {
	const c = await loadCache();
	const out = new Map<string, string>();
	const on = coverLookupOn();
	for (const w of wants) {
		if (!w.name.trim()) continue;
		const key = artKey(w);
		const e = c.get(key);
		if (e?.url) {
			out.set(key, e.url);
			continue;
		}
		if (!on || failed.has(key) || inflight.has(key) || (e && Date.now() - e.at < MISS_TTL_MS)) continue;
		if (queue.some((q) => q.key === key)) continue;
		queue.push({ key, want: w, seq: seq++ });
	}
	// Keep the queue to what's likely on screen.
	if (queue.length > 200) queue.splice(0, queue.length - 200);
	pump();
	return out;
}

/** For tests and the wipe: forget everything held in memory. */
export function resetArtMemory(): void {
	cache = null;
	queue.length = 0;
	failed.clear();
	oembedOff = false;
}
