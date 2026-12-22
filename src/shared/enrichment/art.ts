/**
 * Covers and artist photos for sources that don't bring their own: an
 * imported Spotify history has names and track ids but no pictures, Last.fm
 * only returns a placeholder star, ListenBrainz has no artist photos.
 *
 * There is no Soundtrail server, so the browser asks public sources that
 * allow it directly, and only for the items on screen:
 * - Songs and albums with a Spotify track id: Spotify's oEmbed endpoint
 *   (the track id goes to Spotify, nothing else).
 * - Other songs and albums, and ones Spotify no longer has: MusicBrainz
 *   search by name, then the Cover Art Archive.
 * - Artists: stats.fm search by name when the user allowed stats.fm,
 *   otherwise MusicBrainz, then the photo Wikidata lists for that artist
 *   (from Wikimedia Commons).
 * Names are sent, never an account. Results, misses included, are kept in
 * their own IndexedDB database so each item is looked up once a month at most.
 * The "coverLookup" setting turns all of it off, running lookups included.
 *
 * Each service has its own places in the queue, so quick Spotify covers don't
 * wait for MusicBrainz (one request a second). A service that fails gets a
 * pause, not a ban: its items stay queued.
 */
import { emit } from "../constants/events";
import { getJson, HttpError } from "../net/http";
import { getSetting, onSettingChange } from "../settings/registry";
import { req, txDone } from "../storage/idb";
import {
	type ArtWant,
	albumMatch,
	artKey,
	creditMatches,
	groupOrder,
	isLiveGroup,
	type MbCredit,
	type MbReleaseGroup,
	mainArtist,
	sameName,
	spotifyTrackId,
	titleParts,
} from "./art-match";

export { type ArtKind, type ArtWant, artKey, norm } from "./art-match";

export const ART_DB_NAME = "soundtrail-art";
/** 2: songs and albums got stricter keys; version 1 could hold another album's cover. */
const ART_DB_VERSION = 2;
const STORE = "art";
const DAY_MS = 86_400_000;
/** A miss is asked again after this long (new covers get added upstream). */
const MISS_TTL_MS = 30 * DAY_MS;
/** MusicBrainz allows one request a second per client. */
const MB_GAP_MS = 1100;
const MB = "https://musicbrainz.org/ws/2";
export const ART_FOUND = "soundtrail:art-found";

/** Who took a photo and what its licence asks for. The texts are plain, the links https. */
export interface PhotoCredit {
	/** The photo's own page on Wikimedia Commons. */
	page: string;
	author?: string;
	license?: string;
	licenseUrl?: string;
}

interface Picture {
	url: string;
	credit?: PhotoCredit;
}

interface Entry {
	key: string;
	url: string | null;
	/** Photos from Wikimedia Commons only; missing on ones found before 12/2026. */
	credit?: PhotoCredit;
	at: number;
	/** When a picture at this item's address last turned out to be gone. */
	deadAt?: number;
	/** Of a miss: what was asked for, so it can be asked again without the page that showed it. */
	want?: SavedWant;
}

type SavedWant = Omit<ArtWant, "albumsHeard" | "rank">;
const savedWant = ({ kind, name, artist, album, trackUri }: ArtWant): SavedWant => ({
	kind,
	name,
	artist,
	album,
	trackUri,
});

const isSettled = (e: Entry | undefined): e is Entry => !!e && (!!e.url || Date.now() - e.at < MISS_TTL_MS);

// ---- storage -------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
	if (!dbPromise) {
		dbPromise = new Promise((resolve, reject) => {
			const r = indexedDB.open(ART_DB_NAME, ART_DB_VERSION);
			r.onupgradeneeded = () => {
				if (!r.result.objectStoreNames.contains(STORE)) {
					r.result.createObjectStore(STORE, { keyPath: "key" });
					return;
				}
				// Artist photos found by version 1 stay; the rest is looked up again.
				const rows = r.transaction?.objectStore(STORE).openCursor();
				if (!rows) return;
				rows.onsuccess = () => {
					const c = rows.result;
					if (!c) return;
					const e = c.value as Entry;
					if (!e.url || !/^artist:./.test(e.key)) c.delete();
					c.continue();
				};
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
	changed();
	try {
		const d = await db();
		const tx = d.transaction(STORE, "readwrite");
		tx.objectStore(STORE).put(e);
		await txDone(tx);
	} catch {
		// Kept in memory; asked again on the next visit.
	}
}

// ---- services ------------------------------------------------------------

/** Thrown when a request has to wait for its service's pause to end. */
class Later extends Error {}

interface Service {
	pausedUntil: number;
	/** Pauses and unreachable answers in a row, back to 0 with the first good answer. */
	pauses: number;
	unreachable: number;
	/** net/http stopped asking after repeated failures. */
	shut: boolean;
}
const newService = (): Service => ({ pausedUntil: 0, pauses: 0, unreachable: 0, shut: false });
const spotify = newService();
const musicBrainz = newService();
const PAUSES_MS = [5_000, 15_000, 60_000];
/** How soon to look whether net/http lets requests through again. */
const SHUT_CHECK_MS = 10_000;

const isPaused = (s: Service) => Date.now() < s.pausedUntil;

/** One lost request is bad luck; a second in a row, or a service that says it's busy, means a pause. */
function noteFailure(s: Service, err: unknown): void {
	if (!(err instanceof HttpError)) return;
	const now = Date.now();
	if (err.kind === "circuit-open") {
		s.shut = true;
		s.pausedUntil = Math.max(s.pausedUntil, now + SHUT_CHECK_MS);
		return;
	}
	const isBusy = err.kind === "rate-limited" || (err.status ?? 0) >= 500;
	if (err.kind === "offline" || err.kind === "timeout") s.unreachable++;
	else if (!isBusy) return;
	if (!isBusy && s.unreachable < 2) return;
	// Several requests failing together are one pause.
	if (now >= s.pausedUntil) s.pauses++;
	const ms = err.retryAfterMs ?? PAUSES_MS[Math.min(s.pauses, PAUSES_MS.length) - 1];
	s.pausedUntil = Math.max(s.pausedUntil, now + ms);
}

/** Every request of this file goes through here, so none starts once the switch is off. */
async function ask<T>(url: string, signal: AbortSignal, service?: Service, timeoutMs = 15_000): Promise<T> {
	if (!coverLookupOn()) stopAll();
	signal.throwIfAborted();
	if (service && isPaused(service)) throw new Later();
	try {
		const body = await getJson<T>(url, { signal, timeoutMs });
		if (service) Object.assign(service, newService());
		return body;
	} catch (err) {
		if (service && !signal.aborted) noteFailure(service, err);
		throw err;
	}
}

/** Spotify's oEmbed answers with the album cover of a track; null when it doesn't know the track. */
async function viaSpotify(trackId: string, signal: AbortSignal): Promise<string | null> {
	try {
		const body = await ask<{ thumbnail_url?: string }>(
			`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${trackId}`)}`,
			signal,
			spotify,
			10_000,
		);
		return typeof body.thumbnail_url === "string" && body.thumbnail_url.startsWith("https://")
			? body.thumbnail_url
			: null;
	} catch (err) {
		if (err instanceof HttpError && err.kind === "not-found") return null;
		throw err;
	}
}

let mbNext = 0;
async function mb<T>(path: string, signal: AbortSignal): Promise<T> {
	const wait = mbNext - Date.now();
	mbNext = Math.max(Date.now(), mbNext) + MB_GAP_MS;
	if (wait > 0) await new Promise((r) => setTimeout(r, wait));
	return ask<T>(`${MB}/${path}${path.includes("?") ? "&" : "?"}fmt=json`, signal, musicBrainz);
}
const mbSearch = <T>(entity: string, query: string, signal: AbortSignal) =>
	mb<T>(`${entity}?query=${encodeURIComponent(query)}&limit=10`, signal);

/** Lucene phrase for MusicBrainz search. */
const phrase = (s: string) => `"${s.replace(/["\\]/g, " ").trim()}"`;
/** "artist" is the name as credited, "artistname" the artist's main name. */
const byArtist = (artist: string) => {
	const p = phrase(mainArtist(artist));
	return artist ? ` AND (artist:${p} OR artistname:${p})` : "";
};

async function caaFront(releaseGroupId: string, signal: AbortSignal): Promise<string | null> {
	try {
		const body = await ask<{
			images?: { front?: boolean; types?: string[]; image?: string; thumbnails?: Record<string, string> }[];
		}>(`https://coverartarchive.org/release-group/${releaseGroupId}`, signal);
		// Without a front there is no cover: the back or the disc would look wrong.
		const img = body.images?.find((i) => i.front) ?? body.images?.find((i) => i.types?.includes("Front"));
		const sizes = img?.thumbnails;
		const url = sizes?.["500"] ?? sizes?.large ?? sizes?.["250"] ?? sizes?.small ?? img?.image;
		return url ? url.replace(/^http:/, "https:") : null;
	} catch (err) {
		if (err instanceof HttpError && err.kind === "not-found") return null;
		throw err;
	}
}

async function firstFront(groups: MbReleaseGroup[], signal: AbortSignal): Promise<string | null> {
	const ids = new Set(groups.flatMap((g) => (g.id ? [g.id] : [])));
	for (const id of [...ids].slice(0, 3)) {
		const url = await caaFront(id, signal);
		if (url) return url;
	}
	return null;
}

async function albumViaMusicBrainz(album: string, artist: string, signal: AbortSignal): Promise<string | null> {
	const body = await mbSearch<{ "release-groups"?: MbReleaseGroup[] }>(
		"release-group",
		`releasegroup:${phrase(titleParts(album).core)}${byArtist(artist)}`,
		signal,
	);
	const hits = (body["release-groups"] ?? []).flatMap((g) => {
		const match = albumMatch(album, g);
		const ok = match !== undefined && (g.score ?? 0) >= 80 && creditMatches(g["artist-credit"], artist);
		return ok ? [{ g, order: match * 100 + groupOrder(g) }] : [];
	});
	hits.sort((a, b) => a.order - b.order);
	return firstFront(
		hits.map((h) => h.g),
		signal,
	);
}

async function trackViaMusicBrainz(track: string, artist: string, signal: AbortSignal): Promise<string | null> {
	const { core, live } = titleParts(track);
	const body = await mbSearch<{
		recordings?: {
			title?: string;
			score?: number;
			"artist-credit"?: MbCredit[];
			releases?: { "release-group"?: MbReleaseGroup }[];
		}[];
	}>("recording", `recording:${phrase(core)}${byArtist(artist)}`, signal);
	const groups = (body.recordings ?? [])
		.filter(
			(r) =>
				(r.score ?? 0) >= 80 &&
				sameName(titleParts(r.title ?? "").core, core) &&
				creditMatches(r["artist-credit"], artist),
		)
		.flatMap((r) => (r.releases ?? []).flatMap((x) => x["release-group"] ?? []))
		.filter((g) => !live || isLiveGroup(g))
		.sort((a, b) => groupOrder(a, live) - groupOrder(b, live));
	return firstFront(groups, signal);
}

interface CommonsInfo {
	thumburl?: string;
	extmetadata?: Record<string, { value?: unknown } | undefined>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Commons gives names as HTML ('<a href="...">Jane Doe</a>'); only their text is kept. */
export function plainText(html: unknown): string | undefined {
	if (typeof html !== "string") return undefined;
	const text = html
		.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "")
		.replace(/<[^>]*>/g, " ")
		.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
			if (name) return ENTITIES[name.toLowerCase()] ?? all;
			const code = dec ? Number(dec) : Number.parseInt(hex ?? "", 16);
			return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
		})
		.replace(/\s+/g, " ")
		.replace(/ ([,.;:)])/g, "$1")
		.trim();
	return text || undefined;
}

const commonsPage = (file: string) =>
	`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`;

/** The file behind a Commons picture address: ".../commons/thumb/a/ab/Name.jpg/500px-Name.jpg". */
function commonsFile(url: string): string | null {
	const m = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?\w\/\w\w\/([^/?#]+)/.exec(
		url,
	);
	try {
		return m && decodeURIComponent(m[1]).replace(/_/g, " ");
	} catch {
		return null;
	}
}

function creditFrom(file: string, info: CommonsInfo): PhotoCredit {
	const text = (field: string) => plainText(info.extmetadata?.[field]?.value);
	const link = text("LicenseUrl")?.replace(/^(?:http:)?\/\//, "https://");
	return {
		page: commonsPage(file),
		// Some photographers say how they want to be named.
		author: text("Attribution") ?? text("Artist"),
		license: text("LicenseShortName"),
		licenseUrl: link?.startsWith("https://") ? link : undefined,
	};
}

async function commonsInfo(file: string, signal: AbortSignal): Promise<CommonsInfo | undefined> {
	const qs = new URLSearchParams({
		action: "query",
		titles: `File:${file}`,
		prop: "imageinfo",
		iiprop: "url|extmetadata",
		iiextmetadatafilter: "Artist|Attribution|LicenseShortName|LicenseUrl",
		// One of Wikimedia's standard widths; sharp at 220 px on a 2x screen.
		iiurlwidth: "500",
		format: "json",
		origin: "*",
	});
	const body = await ask<{ query?: { pages?: Record<string, { imageinfo?: CommonsInfo[] }> } }>(
		`https://commons.wikimedia.org/w/api.php?${qs}`,
		signal,
	);
	const page = Object.values(body.query?.pages ?? {})[0];
	return page?.imageinfo?.[0];
}

async function commonsPhoto(file: string, signal: AbortSignal): Promise<Picture | null> {
	const info = await commonsInfo(file, signal);
	return info?.thumburl ? { url: info.thumburl, credit: creditFrom(file, info) } : null;
}

interface MbArtist {
	id: string;
	name?: string;
	score?: number;
	aliases?: { name?: string }[] | null;
}

/** Of several artists with one name, the one whose albums were heard; the best known when that's unclear. */
async function rightArtist(same: MbArtist[], w: ArtWant, signal: AbortSignal): Promise<MbArtist> {
	const heard = (await w.albumsHeard?.().catch(() => [])) ?? [];
	if (!heard.length) return same[0];
	const ids = same.map((a) => a.id);
	const titles = heard.slice(0, 5).map((h) => phrase(titleParts(h).core));
	const body = await mbSearch<{ "release-groups"?: MbReleaseGroup[] }>(
		"release-group",
		`arid:(${ids.join(" OR ")}) AND releasegroup:(${titles.join(" OR ")})`,
		signal,
	);
	const hits = (body["release-groups"] ?? []).filter((g) => heard.some((h) => albumMatch(h, g) !== undefined));
	const count = (id: string) => hits.filter((g) => g["artist-credit"]?.some((c) => c.artist?.id === id)).length;
	return same.reduce((best, a) => (count(a.id) > count(best.id) ? a : best));
}

async function artistViaMusicBrainz(w: ArtWant, signal: AbortSignal): Promise<Picture | null> {
	const name = mainArtist(w.name);
	const body = await mbSearch<{ artists?: MbArtist[] }>(
		"artist",
		`artist:${phrase(name)} OR alias:${phrase(name)}`,
		signal,
	);
	const hits = (body.artists ?? []).filter((a) => (a.score ?? 0) >= 80);
	const same = hits.filter((a) => sameName(a.name ?? "", name));
	const hit =
		same.length > 1
			? await rightArtist(same, w, signal)
			: (same[0] ?? hits.find((a) => a.aliases?.some((x) => sameName(x.name ?? "", name))));
	if (!hit) return null;
	const detail = await mb<{ relations?: { type?: string; url?: { resource?: string } }[] }>(
		`artist/${hit.id}?inc=url-rels`,
		signal,
	);
	const rels = detail.relations ?? [];
	const commons = rels.find((r) => r.type === "image")?.url?.resource;
	let file = commons?.includes("commons.wikimedia.org/wiki/File:")
		? decodeURIComponent(commons.slice(commons.indexOf("File:") + 5))
		: undefined;
	if (!file) {
		const qid = rels.find((r) => r.type === "wikidata")?.url?.resource?.match(/(Q\d+)$/)?.[1];
		if (!qid) return null;
		const claims = await ask<{ claims?: { P18?: { mainsnak?: { datavalue?: { value?: string } } }[] } }>(
			`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=P18&format=json&origin=*`,
			signal,
		);
		file = claims.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
	}
	return file ? commonsPhoto(file.replace(/_/g, " "), signal) : null;
}

/** Set by the caller that knows whether stats.fm may be asked (enrichment/artists). */
type NameLookup = (name: string) => Promise<string | null | undefined>;
let statsFm: NameLookup | null = null;
export function setStatsFmArtistLookup(fn: NameLookup | null): void {
	statsFm = fn;
}

/** Album covers being searched for a song, and the ones MusicBrainz didn't have this visit. */
const albumSearches = new Map<string, Promise<string | null>>();
const albumsNotFound = new Set<string>();

/** A song's cover is its album's: ask once per album. */
function coverOfAlbum(name: string, artist: string, signal: AbortSignal): Promise<string | null> {
	const key = artKey({ kind: "album", name, artist });
	const known = cache?.get(key);
	if (isSettled(known)) return Promise.resolve(known.url);
	if (albumsNotFound.has(key)) return Promise.resolve(null);
	let p = albumSearches.get(key);
	if (!p) {
		p = albumViaMusicBrainz(name, artist, signal).then(async (url) => {
			// A miss isn't saved: the album itself may bring a Spotify id.
			if (url) await save({ key, url, at: Date.now() });
			else albumsNotFound.add(key);
			return url;
		});
		albumSearches.set(key, p);
		const done = () => {
			if (albumSearches.get(key) === p) albumSearches.delete(key);
		};
		p.then(done, done);
	}
	return p;
}

async function coverByName(w: ArtWant, signal: AbortSignal): Promise<string | null> {
	const artist = w.artist ?? "";
	if (w.kind === "album") return albumViaMusicBrainz(w.name, artist, signal);
	const url = w.album ? await coverOfAlbum(w.album, artist, signal) : null;
	return url ?? trackViaMusicBrainz(w.name, artist, signal);
}

// ---- queue ---------------------------------------------------------------

type Lane = "spotify" | "statsfm" | "names";
/** Two for the name search: while one waits for a picture address, the other uses the next second. */
const PLACES: Record<Lane, number> = { spotify: 3, statsfm: 3, names: 2 };
const LANES = Object.keys(PLACES) as Lane[];
const MAX_WAITING = 200;
const MAX_TRIES = 3;
const RETRY_MS = [15_000, 60_000];
/** An item that failed for a reason other than "none exists" is left alone this long. */
const FAILED_MS = 10 * 60_000;

interface Job {
	key: string;
	want: ArtWant;
	/** The page that asked last; newer pages go first. */
	page: number;
	seq: number;
	lane: Lane;
	tries: number;
	notBefore: number;
	/** A better source couldn't be asked, so "nothing found" isn't saved. */
	unsure?: boolean;
	/** The name search already had nothing while Spotify was away. */
	namesTried?: boolean;
	/** Asked for with "Search again": it stays in the queue however long that gets. */
	again?: boolean;
}

const newJob = (key: string, want: ArtWant, page: number): Job => ({
	key,
	want,
	page,
	seq: seq++,
	lane: want.kind === "artist" ? "statsfm" : spotifyTrackId(want.trackUri) ? "spotify" : "names",
	tries: 0,
	notBefore: 0,
});

const waiting = new Map<string, Job>();
const running = new Map<string, { job: Job; lane: Lane }>();
const failed = new Map<string, { until: number; want: ArtWant }>();
let stop = new AbortController();
let seq = 0;
let page = 0;
let pageStart = 0;

/** Drops everything queued and cancels what's running. */
function stopAll(): void {
	waiting.clear();
	running.clear();
	albumSearches.clear();
	stop.abort();
	stop = new AbortController();
	changed();
}

const watchers = new Set<() => void>();
let changeTimer: ReturnType<typeof setTimeout> | undefined;
/** The queue or the results changed. Told at most five times a second. */
function changed(): void {
	if (changeTimer || watchers.size === 0) return;
	changeTimer = setTimeout(() => {
		changeTimer = undefined;
		for (const fn of watchers) fn();
	}, 200);
}

let notifyTimer: ReturnType<typeof setTimeout> | undefined;
function notify(): void {
	if (notifyTimer) return;
	notifyTimer = setTimeout(() => {
		notifyTimer = undefined;
		emit(ART_FOUND);
	}, 800);
}

/** While Spotify stays away, the name search helps out instead of idling. */
const spotifyIsAway = () => isPaused(spotify) && (spotify.shut || spotify.pauses > 1);

const inLane = (j: Job, lane: Lane) =>
	j.lane === lane || (lane === "names" && j.lane === "spotify" && !j.namesTried && spotifyIsAway());

/** Newest page first, then the order on screen. */
const byTurn = (a: Job, b: Job) => b.page - a.page || (a.want.rank ?? 99) - (b.want.rank ?? 99) || a.seq - b.seq;

const pauseOf = (lane: Lane) =>
	lane === "spotify" ? spotify.pausedUntil : lane === "names" ? musicBrainz.pausedUntil : 0;

let wakeTimer: ReturnType<typeof setTimeout> | undefined;
function pump(): void {
	clearTimeout(wakeTimer);
	if (!coverLookupOn()) {
		stopAll();
		return;
	}
	// Offline every request would fail; the "online" event starts the queue again.
	if (typeof navigator !== "undefined" && navigator.onLine === false) return;
	const now = Date.now();
	let wake = Number.POSITIVE_INFINITY;
	for (const lane of LANES) {
		const turn = [...waiting.values()].filter((j) => inLane(j, lane)).sort(byTurn);
		let free = PLACES[lane] - [...running.values()].filter((r) => r.lane === lane).length;
		for (const job of turn) {
			if (free <= 0) break;
			const from = Math.max(job.notBefore, pauseOf(lane));
			if (from > now) {
				wake = Math.min(wake, from);
				continue;
			}
			free--;
			start(job, lane);
		}
	}
	changed();
	if (wake < Number.POSITIVE_INFINITY) wakeTimer = setTimeout(pump, wake - now);
}

function start(job: Job, lane: Lane): void {
	const { signal } = stop;
	waiting.delete(job.key);
	running.set(job.key, { job, lane });
	void work(job, lane, signal)
		.catch((err: unknown) => (signal.aborted ? false : afterFailure(job, lane, err)))
		.then((again) => {
			// The switch went off meanwhile: this job is no longer part of the queue.
			if (signal.aborted) return;
			running.delete(job.key);
			if (again) waiting.set(job.key, job);
			pump();
		});
}

/** One step of a job. True when it goes back into the queue for the next one. */
async function work(job: Job, lane: Lane, signal: AbortSignal): Promise<boolean> {
	const { key, want } = job;
	// A song may have brought its album's cover in the meantime.
	let url = cache?.get(key)?.url ?? null;
	let credit: PhotoCredit | undefined;
	if (url) {
		notify();
		return false;
	}
	const id = spotifyTrackId(want.trackUri);
	if (lane === "spotify") url = id ? await viaSpotify(id, signal) : null;
	else if (lane === "names" && want.kind === "artist") {
		const photo = await artistViaMusicBrainz(want, signal);
		url = photo?.url ?? null;
		credit = photo?.credit;
	} else if (lane === "names") url = await coverByName(want, signal);
	else if (statsFm) url = (await statsFm(want.name)) ?? null;
	if (signal.aborted) return false;
	if (url) {
		await save({ key, url, credit, at: Date.now(), deadAt: cache?.get(key)?.deadAt });
		notify();
		return false;
	}
	if (lane !== "names") {
		toNames(job);
		return true;
	}
	if (job.lane === "spotify") {
		job.namesTried = true;
		return true;
	}
	if (job.unsure) failed.set(key, { until: Date.now() + FAILED_MS, want });
	else await save({ key, url: null, at: Date.now(), want: savedWant(want) });
	return false;
}

function toNames(job: Job): void {
	job.lane = "names";
	job.tries = 0;
	job.notBefore = 0;
}

/** True when the job is tried again. */
function afterFailure(job: Job, lane: Lane, err: unknown): boolean {
	const service = lane === "spotify" ? spotify : lane === "names" ? musicBrainz : undefined;
	const wasShut = err instanceof HttpError && err.kind === "circuit-open" && !!service && isPaused(service);
	// Not sent at all: the item waits for the service, that isn't a try.
	if (err instanceof Later || wasShut) return true;
	// Refused (401, 403 or another 4xx): asking again wouldn't change it.
	const refused =
		err instanceof HttpError &&
		(err.kind === "auth" || (err.kind === "server" && err.status !== undefined && err.status < 500));
	if (lane !== "statsfm" && !refused && ++job.tries < MAX_TRIES) {
		job.notBefore = Date.now() + RETRY_MS[job.tries - 1];
		return true;
	}
	if (lane === "names" && job.lane === "spotify") {
		job.namesTried = true;
		return true;
	}
	if (lane !== "names" && !job.namesTried) {
		toNames(job);
		job.unsure = true;
		return true;
	}
	failed.set(job.key, { until: Date.now() + FAILED_MS, want: job.want });
	return false;
}

export function coverLookupOn(): boolean {
	return getSetting("coverLookup");
}

let listening = false;
function listenOnce(): void {
	if (listening) return;
	listening = true;
	onSettingChange("coverLookup", (on) => {
		if (on) failed.clear();
		else stopAll();
	});
	window.addEventListener("online", () => {
		const hadFailed = failed.size > 0;
		failed.clear();
		Object.assign(spotify, newService());
		Object.assign(musicBrainz, newService());
		for (const j of waiting.values()) j.notBefore = 0;
		pump();
		// The lists on screen ask again for what had failed.
		if (hadFailed) notify();
	});
}

/**
 * Pictures already found for these items (key → url), and a background
 * lookup for the rest when the setting allows it. ART_FOUND fires once new
 * pictures are in.
 */
export async function knownArt(wants: ArtWant[]): Promise<Map<string, string>> {
	listenOnce();
	const c = await loadCache();
	const out = new Map<string, string>();
	const on = coverLookupOn();
	const now = Date.now();
	// The lists of one page ask within moments of each other.
	if (now - pageStart > 500) {
		page++;
		pageStart = now;
	}
	for (const w of wants) {
		if (!w.name.trim()) continue;
		const key = artKey(w);
		const e = c.get(key);
		if (e?.url) {
			out.set(key, e.url);
			continue;
		}
		if (!on || isSettled(e) || running.has(key) || (failed.get(key)?.until ?? 0) > now) continue;
		const queued = waiting.get(key);
		if (queued) {
			queued.page = page;
			queued.want = w;
			continue;
		}
		waiting.set(key, newJob(key, w, page));
	}
	// Keep the queue to what's likely on screen: the oldest pages' last items go.
	const seen = [...waiting.values()].filter((j) => !j.again);
	if (seen.length > MAX_WAITING) for (const j of seen.sort(byTurn).slice(MAX_WAITING)) waiting.delete(j.key);
	pump();
	return out;
}

/**
 * Call when a picture can't be loaded any more: its address is forgotten and
 * looked up again, at most once a day per item. The lists on screen ask again.
 */
export async function forgetArt(url: string): Promise<void> {
	// Without a connection no picture loads; that says nothing about the address.
	if (typeof navigator !== "undefined" && navigator.onLine === false) return;
	if (!coverLookupOn()) return;
	const now = Date.now();
	const dead = [...(await loadCache()).values()].filter(
		(e) => e.url === url && now - (e.deadAt ?? Number.NEGATIVE_INFINITY) >= DAY_MS,
	);
	await Promise.all(dead.map((e) => save({ key: e.key, url: null, at: 0, deadAt: now })));
	if (dead.length) notify();
}

/**
 * Who to name beside a picture; null when it isn't from Wikimedia Commons. Photos found before
 * credits were kept are asked about once. Without an answer the photo's page is still named.
 */
export async function photoCredit(url: string): Promise<PhotoCredit | null> {
	const file = commonsFile(url);
	if (!file) return null;
	const entries = [...(await loadCache()).values()].filter((e) => e.url === url);
	const kept = entries.find((e) => e.credit)?.credit;
	if (kept) return kept;
	if (!coverLookupOn()) return { page: commonsPage(file) };
	try {
		const info = await commonsInfo(file, stop.signal);
		if (!info) return { page: commonsPage(file) };
		const credit = creditFrom(file, info);
		await Promise.all(entries.map((e) => save({ ...e, credit })));
		return credit;
	} catch {
		return { page: commonsPage(file) };
	}
}

export interface ArtStatus {
	found: number;
	/** Asked, and no service has a picture. */
	missing: number;
	/** Still being looked for, or to be tried again later. */
	open: number;
	/** A service that has to be left alone for a moment, while something waits for it. */
	pause?: { service: "Spotify" | "MusicBrainz"; until: number };
}

export async function artStatus(): Promise<ArtStatus> {
	const now = Date.now();
	const isOpen = (key: string) => waiting.has(key) || running.has(key) || (failed.get(key)?.until ?? 0) > now;
	const out: ArtStatus = { found: 0, missing: 0, open: 0 };
	for (const e of (await loadCache()).values()) {
		if (e.url) out.found++;
		else if (!isOpen(e.key)) out.missing++;
	}
	const open = new Set([...waiting.keys(), ...running.keys()]);
	for (const [key, f] of failed) if (f.until > now) open.add(key);
	for (const key of open) if (!cache?.get(key)?.url) out.open++;
	const lanes = new Set([...waiting.values()].map((j) => j.lane));
	if (isPaused(musicBrainz) && lanes.has("names"))
		out.pause = { service: "MusicBrainz", until: musicBrainz.pausedUntil };
	else if (isPaused(spotify) && lanes.has("spotify")) out.pause = { service: "Spotify", until: spotify.pausedUntil };
	return out;
}

/** Calls back when `artStatus` may have changed. */
export function watchArt(fn: () => void): () => void {
	watchers.add(fn);
	return () => watchers.delete(fn);
}

/**
 * Asks once more for everything without a picture. Returns how many searches started; the rest was
 * missed before 12/2026, when only a key was kept, and is asked again when a page shows it.
 */
export async function searchArtAgain(): Promise<number> {
	listenOnce();
	if (!coverLookupOn()) return 0;
	// Read anew: another tab may have forgotten names since.
	if (dbPromise) cache = null;
	const missed = [...(await loadCache()).values()].filter((e) => !e.url && !waiting.has(e.key) && !running.has(e.key));
	const wants = new Map<string, ArtWant>([...failed].map(([key, f]) => [key, f.want]));
	for (const e of missed) if (e.want) wants.set(e.key, e.want);
	failed.clear();
	albumsNotFound.clear();
	await Promise.all(missed.map((e) => save({ ...e, at: 0 })));
	// Page 0: what a page shows right now goes first.
	for (const [key, want] of wants)
		if (!waiting.has(key) && !running.has(key)) waiting.set(key, { ...newJob(key, want, 0), again: true });
	pump();
	return wants.size;
}

/** Stops the search and forgets which names had no picture: some may no longer be asked for. */
export async function forgetArtWants(): Promise<void> {
	stopAll();
	failed.clear();
	const kept = [...(await loadCache()).values()].filter((e) => e.want);
	await Promise.all(kept.map(({ want: _want, ...e }) => save(e)));
}

/** For tests and the wipe: forget everything held in memory. */
export function resetArtMemory(): void {
	stopAll();
	clearTimeout(wakeTimer);
	cache = null;
	failed.clear();
	albumsNotFound.clear();
	Object.assign(spotify, newService());
	Object.assign(musicBrainz, newService());
	mbNext = 0;
}
