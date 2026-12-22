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
import { EVENTS, listen } from "../constants/events";
import { getJson, HttpError } from "../net/http";
import { isPlay } from "../providers/local/aggregate";
import { counted, privateStamp } from "../providers/local/private-plays";
import { storedHistory } from "../providers/local/stored-history";
import { isConnected } from "../providers/registry";
import { getSetting, onSettingChange } from "../settings/registry";
import { allArtistRecords, putArtistRecords } from "../storage/artists";
import { openChannel } from "../storage/channel";
import { lastWriteAt } from "../storage/play-events";
import type { ArtistRecord } from "../types/play-event";
import { isUnknownArtist } from "../util/unknown-artist";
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

interface Tally {
	name: string;
	plays: number;
}
type Range = { start: number; end: number };

/** Artists that can be looked up, with their plays in the range. Skips never show up in a genre, so they don't count. */
async function tallyArtists(start: number, end: number): Promise<Map<string, Tally>> {
	const out = new Map<string, Tally>();
	await storedHistory.forEachPlayEventChunk(start, end, (rows) => {
		for (const e of counted(rows)) {
			if (!isPlay(e)) continue;
			const seen = out.get(e.artistUri);
			if (seen) {
				seen.plays++;
				continue;
			}
			// Imported Spotify histories have no artist ids, only stand-ins (matched by name on stats.fm).
			if (!SPOTIFY_ARTIST.test(e.artistUri) && !e.artistUri.startsWith("listening-stats:artist:")) continue;
			const name = e.artistName.trim();
			if (name && !isUnknownArtist(name)) out.set(e.artistUri, { name, plays: 1 });
		}
	});
	return out;
}

let allTime: { stamp: string; tally: Promise<Map<string, Tally>> } | null = null;
// The stamp shows writes from other tabs, but only to the millisecond; writes from this page say so themselves.
listen(EVENTS.PLAY_RECORDED, () => {
	allTime = null;
});

/** Every artist in the history. Reading all plays takes a moment, so it's kept until the plays change. */
function allArtists(): Promise<Map<string, Tally>> {
	const stamp = `${lastWriteAt()}|${privateStamp()}`;
	if (allTime?.stamp !== stamp) {
		const tally = tallyArtists(0, Number.MAX_SAFE_INTEGER);
		allTime = { stamp, tally };
		tally.catch(() => {
			if (allTime?.tally === tally) allTime = null;
		});
		return tally;
	}
	return allTime.tally;
}

/** Artists to look up, most played first; with a period, the ones played most in it come before the rest. */
async function artistsNeedingLookup(period?: Range): Promise<{ need: Map<string, string>; total: number }> {
	const now = Date.now();
	const [records, all, inPeriod] = await Promise.all([
		allArtistRecords(),
		allArtists(),
		period ? tallyArtists(period.start, period.end) : new Map<string, Tally>(),
	]);
	const want = [...all].filter(([uri]) => {
		const r = records.get(uri);
		return !r || now - r.updatedAt > STALE_MS;
	});
	const recent = (uri: string) => inPeriod.get(uri)?.plays ?? 0;
	want.sort(([a, x], [b, y]) => recent(b) - recent(a) || y.plays - x.plays);
	return { need: new Map(want.map(([uri, a]) => [uri, a.name])), total: all.size };
}

/** How many of the history's artists have been looked up, whether or not they turned out to have genres. */
export async function lookupCoverage(): Promise<{ done: number; total: number }> {
	const [records, all] = await Promise.all([allArtistRecords(), allArtists()]);
	return { done: [...all.keys()].filter((uri) => records.has(uri)).length, total: all.size };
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

async function searchStatsFm(name: string, signal?: AbortSignal): Promise<SfmSearchArtist[]> {
	const qs = new URLSearchParams({ query: name, type: "artist", limit: "10" });
	const body = await getJson<{ items?: { artists?: SfmSearchArtist[] } }>(
		`https://api.stats.fm/api/v1/search/elastic?${qs}`,
		{ signal },
	);
	return body?.items?.artists ?? [];
}

/** The first result with exactly this name; search lists the most popular first. */
const byName = (hits: SfmSearchArtist[], name: string) => hits.find((a) => norm(a.name ?? "") === norm(name));

/**
 * One artist through stats.fm search, accepted only on an exact Spotify id
 * match, or on an exact name match for imports that carry no artist id.
 */
export async function lookupViaStatsFm(uri: string, name: string, signal?: AbortSignal): Promise<ArtistRecord> {
	const hits = await searchStatsFm(name, signal);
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

/** The desktop app looks on its own every half hour, a little each time. The browser goes on until every artist is asked. */
const STATSFM_PER_RUN = IS_WEB ? Number.POSITIVE_INFINITY : 60;
const PACKET = 6;
/** Pause between packets, so a long history doesn't flood a free public search. */
const GAP_MS = 200;
/** getJson leaves a failing host alone for a minute; wait that long when stats.fm names no time itself. */
const BREAK_MS = 60_000;
/** A longer break than this isn't worth waiting for: stop and say so. */
const LONGEST_BREAK_MS = 5 * 60_000;
const MAX_BREAKS = 3;

export interface LookupState {
	running: boolean;
	/** stats.fm asked for a break; the lookup goes on by itself. */
	waiting: boolean;
	/** Artists looked up so far, out of all in the history. */
	done: number;
	total: number;
	/** Artists this run found genres for. */
	found: number;
	/** How the last run ended. */
	outcome: "done" | "stopped" | "failed" | null;
	error?: unknown;
}

const IDLE: LookupState = { running: false, waiting: false, done: 0, total: 0, found: 0, outcome: null };
let state = IDLE;
const watchers = new Set<() => void>();

function update(next: Partial<LookupState>): void {
	state = { ...state, ...next };
	for (const fn of watchers) fn();
	sayProgress();
}

export const lookupState = (): LookupState => state;

export function watchLookup(fn: () => void): () => void {
	watchers.add(fn);
	return () => watchers.delete(fn);
}

/** Forgets the last run's result once it has been read. */
export function clearLookupResult(): void {
	if (!state.running && state.outcome) update(IDLE);
}

interface Run {
	ctrl: AbortController;
	/** Asked for again meanwhile (an import finished): check for new artists before ending. */
	again: boolean;
	/** Artists that couldn't be looked up; they are left out until the next run. */
	tried: Set<string>;
	/** While waiting for another tab: what that one said last. */
	heard: Progress | null;
	result: Promise<Result>;
}
type Result = { found: number; error?: unknown };
let current: Run | null = null;

/*
 * All tabs together look up each artist once. The tab at work holds a lock and says how far it is;
 * the others show that and wait in line. Closing the tab at work frees the lock, so the next one goes
 * on from what is stored. A tab that ends its run normally says so before, and then nobody starts again.
 */
const LOCK = "soundtrail-lookup";
/** How long the last word of the tab before may take to arrive after its lock. */
const LAST_WORD_MS = 300;
/** Errors lose their class on the way to another tab. */
type SentError = Pick<HttpError, "kind" | "message" | "retryAfterMs">;
interface Progress {
	state: LookupState;
	tried: string[];
}
type Message = "ask" | "stop" | { state: Omit<LookupState, "error">; error?: SentError; tried: string[] };

let channel: BroadcastChannel | null = null;
/** The run of this tab that has the lock and something to look up. */
let atWork: Run | null = null;

function say(message: Message): void {
	channel?.postMessage(message);
}

function sayProgress(): void {
	if (!atWork) return;
	const { error, ...rest } = state;
	const sent = error instanceof HttpError && {
		kind: error.kind,
		message: error.message,
		retryAfterMs: error.retryAfterMs,
	};
	say({ state: rest, tried: [...atWork.tried], ...(sent && { error: sent }) });
}

/** Shows lookups of other tabs here and goes on with them when their tab is closed. `onEnd` runs after each. */
export function shareLookups(onEnd: () => void): void {
	// Without locks nobody could wait in line, and two tabs would do the same work.
	if (channel || !navigator.locks) return;
	channel = openChannel(LOCK);
	channel?.addEventListener("message", (e: MessageEvent<Message>) => {
		if (e.data === "stop") return current?.ctrl.abort();
		if (e.data === "ask") return sayProgress();
		if (atWork) return;
		const { state: theirs, error, tried } = e.data;
		if (!current) {
			if (!theirs.running) return;
			void enrichArtists(undefined, undefined, undefined, { follow: true }).then(onEnd, onEnd);
		}
		const run = current;
		if (!run || run.ctrl.signal.aborted) return;
		const sent = error && new HttpError(error.kind, error.message, undefined, error.retryAfterMs);
		run.heard = { state: { ...theirs, error: sent }, tried };
		// Until it is this tab's turn the lookup isn't over here.
		update({ ...run.heard.state, running: true, outcome: null });
	});
	say("ask");
}

/** Runs `work` once no other tab is looking up, unless that one's result settles it. */
async function inTurn(run: Run, work: () => Promise<Result>): Promise<Result> {
	// Inside Spotify there is only one window.
	if (!IS_WEB || !navigator.locks) return work();
	const { signal } = run.ctrl;
	const over = () => !!run.heard && !run.heard.state.running;
	let started = false;
	const turn = async (): Promise<Result> => {
		started = true;
		for (let ms = 0; run.heard && !over() && ms < LAST_WORD_MS && !signal.aborted; ms += 20) await sleep(20, signal);
		const { heard } = run;
		if (heard && over() && (heard.state.outcome !== "done" || !run.again)) {
			update(heard.state);
			return { found: heard.state.found, error: heard.state.error };
		}
		for (const uri of heard?.tried ?? []) run.tried.add(uri);
		try {
			return await work();
		} finally {
			atWork = null;
		}
	};
	update({ ...IDLE, running: true });
	say("ask");
	try {
		return await navigator.locks.request(LOCK, { signal }, turn);
	} catch (err) {
		if (started) throw err;
		// Refused, as in Firefox with cookies blocked: then there are no other tabs to wait for either.
		if (!signal.aborted) return turn();
		update({ running: false, waiting: false, outcome: "stopped" });
		return { found: state.found };
	}
}

/**
 * Ends a running lookup at once: requests under way are cancelled, no further name is sent.
 * Resolves when nothing more will be written by this tab either. Other tabs stop too, or they would
 * carry on in its place; "here" is for what every tab does on its own.
 */
export async function stopLookup(where: "everywhere" | "here" = "everywhere"): Promise<void> {
	if (where !== "here") say("stop");
	const run = current;
	run?.ctrl.abort();
	await run?.result.catch(() => {});
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (signal.aborted) return resolve();
		const end = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", end);
			resolve();
		};
		const timer = setTimeout(end, ms);
		signal.addEventListener("abort", end);
	});
}

/** How long to wait when an error means "slow down", or null for any other error. */
function breakAfter(err: unknown): number | null {
	if (!(err instanceof HttpError) || (err.kind !== "rate-limited" && err.kind !== "circuit-open")) return null;
	return err.retryAfterMs ?? BREAK_MS;
}

interface LookupOptions {
	/** A person pressed a button and waits for an answer: reject when stats.fm couldn't be reached. */
	failLoudly?: boolean;
	/** Artists played in this period come first. */
	period?: Range;
	gapMs?: number;
	/** Only shows what another tab looks up, and takes over if that tab is closed. */
	follow?: boolean;
}

/**
 * Looks up at most `maxBatches` Spotify batches, then (when allowed) the
 * remaining artists through stats.fm, most played first. Returns how many
 * artists genres were found for. Only one lookup runs at a time: a second
 * call joins it. Turning the setting off ends it.
 */
export async function enrichArtists(
	maxBatches = 4,
	lookup = fetchArtists,
	viaStatsFm = lookupViaStatsFm,
	opts: LookupOptions = {},
): Promise<number> {
	let run = current;
	if (run && !run.ctrl.signal.aborted) run.again = true;
	else {
		const before = run?.result;
		const ctrl = new AbortController();
		const next: Run = {
			ctrl,
			again: !opts.follow,
			tried: new Set(),
			heard: null,
			result: Promise.resolve({ found: 0 }),
		};
		const unlisten = onSettingChange("genresViaStatsFm", () => {
			if (!statsFmGenresAllowed()) ctrl.abort();
		});
		next.result = (async () => {
			// A lookup that was just stopped finishes first, so two never overlap.
			await before?.catch(() => {});
			try {
				return await inTurn(next, () => lookUpAll(next, maxBatches, lookup, viaStatsFm, opts));
			} finally {
				unlisten();
				if (current === next) current = null;
			}
		})();
		current = next;
		run = next;
	}
	const { found, error } = await run.result;
	if (error !== undefined && opts.failLoudly) throw error;
	return found;
}

async function lookUpAll(
	run: Run,
	maxBatches: number,
	lookup: typeof fetchArtists,
	viaStatsFm: typeof lookupViaStatsFm,
	opts: LookupOptions,
): Promise<Result> {
	const { tried } = run;
	const { signal } = run.ctrl;
	let found = run.heard?.state.found ?? 0;
	let reached = false;
	const save = async (records: ArtistRecord[]) => {
		await putArtistRecords(records);
		found += records.filter((r) => r.genres.length > 0).length;
	};
	const end = (outcome: LookupState["outcome"], error?: unknown) => {
		update({ running: false, waiting: false, found, outcome, error });
		return { found, error };
	};
	if (signal.aborted) return end("stopped");
	update({ ...IDLE, running: true, found });
	try {
		do {
			run.again = false;
			const { need, total } = await artistsNeedingLookup(opts.period);
			for (const uri of tried) need.delete(uri);
			// With nothing left to ask there is nothing to follow in another tab.
			if (IS_WEB && need.size > 0) atWork = run;
			const uris = [...need.keys()].filter((u) => SPOTIFY_ARTIST.test(u));
			const asked = new Set<string>();
			// The browser build has no Spotify session token; only stats.fm can answer there.
			if (!IS_WEB && Date.now() >= pausedUntil) {
				for (let next = 0; next < uris.length && next / BATCH < maxBatches; next += BATCH) {
					const batch = uris.slice(next, next + BATCH);
					try {
						const now = Date.now();
						const hits = await lookup(batch.map((u) => u.slice("spotify:artist:".length)));
						await save(hits.map((a) => toRecord(a, now)));
						for (const u of batch) asked.add(u);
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
			const queue = [...need.keys()].filter((u) => !asked.has(u)).slice(0, STATSFM_PER_RUN);
			let done = total - need.size + asked.size - tried.size;
			update({ done, total, found });
			let breaks = 0;
			while (queue.length > 0) {
				// Asked before every packet: the setting is the permission to send names, and another tab can take it back too.
				if (signal.aborted || !statsFmGenresAllowed()) return end("stopped");
				const packet = queue.splice(0, PACKET);
				const answers = await Promise.all(
					packet.map((uri) =>
						viaStatsFm(uri, need.get(uri) ?? "", signal).then(
							(record) => ({ uri, record, error: undefined as unknown }),
							(error: unknown) => ({ uri, record: null, error }),
						),
					),
				);
				if (signal.aborted) return end("stopped");
				const ok = answers.flatMap((a) => (a.record ? [a.record] : []));
				await save(ok);
				done += ok.length;
				update({ done, found });
				if (ok.length > 0) {
					breaks = 0;
					reached = true;
				}

				const failed = answers.filter((a) => !a.record);
				const pauses = failed.flatMap((a) => breakAfter(a.error) ?? []);
				if (pauses.length > 0) {
					const wait = Math.max(...pauses);
					const slowDown = failed.find((a) => breakAfter(a.error) !== null)?.error;
					// Paused before this run got anything (stats.fm was down a moment ago): say so instead of making someone wait.
					const down = !reached && slowDown instanceof HttpError && slowDown.kind === "circuit-open";
					if (!IS_WEB || down || wait > LONGEST_BREAK_MS || breaks >= MAX_BREAKS) return end("failed", slowDown);
					breaks++;
					queue.unshift(...failed.map((a) => a.uri));
					update({ waiting: true });
					await sleep(wait + 250, signal);
					update({ waiting: false });
					continue;
				}
				for (const a of failed) tried.add(a.uri);
				// One artist failing is fine; a whole packet failing means stats.fm can't be reached.
				if (ok.length === 0 && (packet.length > 1 || !reached)) return end("failed", failed[0].error);
				if (queue.length > 0) await sleep(opts.gapMs ?? GAP_MS, signal);
			}
		} while (run.again && !signal.aborted);
		return end(signal.aborted ? "stopped" : "done");
	} catch (err) {
		end("failed", err);
		throw err;
	}
}
