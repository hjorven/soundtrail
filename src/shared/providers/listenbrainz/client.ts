/**
 * ListenBrainz API (api.listenbrainz.org/1). Public reads need no token and
 * are served with CORS `*`, so only the username is stored.
 *
 * Stats endpoints answer 204 No Content while a user's stats haven't been
 * computed. getJson treats an empty body as a broken response (and counts it
 * against the host's circuit breaker), so 204 is handled here before the
 * body is parsed; everything else maps onto the same HttpError kinds.
 */

import { t } from "../../i18n/i18n";
import { HttpError } from "../../net/http";

const BASE = "https://api.listenbrainz.org/1";
const STORAGE_KEY = "listening-stats:listenbrainz";

export interface ListenBrainzConfig {
	username: string;
}

export function readListenBrainzConfig(): ListenBrainzConfig | null {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const c = JSON.parse(raw) as Partial<ListenBrainzConfig>;
		if (typeof c.username !== "string" || !isValidLbUsername(c.username)) return null;
		return { username: c.username };
	} catch {
		return null;
	}
}

export function writeListenBrainzConfig(c: ListenBrainzConfig | null): void {
	if (c) localStorage.setItem(STORAGE_KEY, JSON.stringify({ username: c.username }));
	else localStorage.removeItem(STORAGE_KEY);
}

/**
 * MetaBrainz usernames are free-form (spaces, dots, dashes, unicode all
 * occur, e.g. "Mocked Monkey"). Only rule out what can't be a name or would
 * break the URL path: empty, too long, slashes, control characters.
 */
export function isValidLbUsername(u: string): boolean {
	const s = u.trim();
	// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
	return s.length >= 1 && s.length <= 64 && !/[/\\\u0000-\u001f\u007f]/.test(s);
}

// --- requests -----------------------------------------------------------------

// ListenBrainz allows about 30 requests per 10 s per client (X-RateLimit-*
// headers, exposed to browsers). A few at a time across all widgets, and when
// fewer requests are left than may be in flight, wait for the window to reset.
const MAX_RUNNING = 4;
let running = 0;
const waiting: Array<() => void> = [];
let pausedUntil = 0;

async function limited<T>(fn: () => Promise<T>): Promise<T> {
	if (running >= MAX_RUNNING) await new Promise<void>((r) => waiting.push(r));
	running++;
	try {
		const wait = pausedUntil - Date.now();
		// Same cap as the retry in lbGet, so a retried request waits out the whole pause.
		if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 15_000)));
		return await fn();
	} finally {
		running--;
		waiting.shift()?.();
	}
}

function noteRateLimit(res: Response): void {
	const remaining = Number(res.headers.get("x-ratelimit-remaining"));
	const resetIn = Number(res.headers.get("x-ratelimit-reset-in"));
	if (res.headers.has("x-ratelimit-remaining") && remaining <= MAX_RUNNING && resetIn > 0) {
		pausedUntil = Math.max(pausedUntil, Date.now() + resetIn * 1000);
	}
}

/**
 * GET a ListenBrainz endpoint. Returns null for 204 (stats not computed yet,
 * or nothing in that range). Errors are HttpErrors like getJson's.
 */
export function lbGet<T>(
	path: string,
	params: Record<string, string | number | undefined> = {},
	signal?: AbortSignal,
): Promise<T | null> {
	const qs = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
	const q = qs.toString();
	const url = `${BASE}${path}${q ? `?${q}` : ""}`;
	const attempt = () => limited(() => fetchLb<T>(url, signal));
	// One retry after a short rate-limit pause; limited() waits it out first.
	return attempt().catch((e) => {
		const brief = e instanceof HttpError && e.kind === "rate-limited" && (e.retryAfterMs ?? 0) <= 15_000;
		if (!brief || signal?.aborted) throw e;
		return attempt();
	});
}

async function fetchLb<T>(url: string, signal?: AbortSignal): Promise<T | null> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(new HttpError("timeout", t("ListenBrainz took too long"))), 20_000);
	const onAbort = () => ctrl.abort(signal?.reason);
	if (signal?.aborted) throw signal.reason;
	signal?.addEventListener("abort", onAbort);
	try {
		let res: Response;
		try {
			res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
		} catch (err) {
			if (signal?.aborted) throw err;
			if (ctrl.signal.reason instanceof HttpError) throw ctrl.signal.reason;
			throw new HttpError("offline", t("Couldn't reach ListenBrainz"));
		}
		noteRateLimit(res);
		if (res.status === 204) return null;
		if (res.status === 429) {
			const retry = Number(res.headers.get("x-ratelimit-reset-in") || res.headers.get("retry-after"));
			const retryAfterMs = retry > 0 ? retry * 1000 : undefined;
			if (retryAfterMs) pausedUntil = Math.max(pausedUntil, Date.now() + retryAfterMs);
			throw new HttpError("rate-limited", t("ListenBrainz asked us to slow down"), 429, retryAfterMs);
		}
		if (!res.ok) {
			const message = await errorMessage(res);
			if (res.status === 404) throw new HttpError("not-found", message ?? t("Not found on ListenBrainz"), 404);
			if (res.status === 401 || res.status === 403)
				throw new HttpError("auth", message ?? t("ListenBrainz refused access"), res.status);
			throw new HttpError(
				"server",
				message ?? t("{host} returned {status}", { host: "ListenBrainz", status: res.status }),
				res.status,
			);
		}
		try {
			return (await res.json()) as T;
		} catch (err) {
			if (signal?.aborted) throw err;
			throw new HttpError("bad-response", t("ListenBrainz sent something unreadable"));
		}
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

/** ListenBrainz errors look like {"code": 404, "error": "Cannot find user: x"}. */
async function errorMessage(res: Response): Promise<string | undefined> {
	try {
		const body = (await res.json()) as { error?: unknown };
		return typeof body?.error === "string" ? `ListenBrainz: ${body.error}` : undefined;
	} catch {
		return undefined;
	}
}

export const userPath = (username: string) => `/user/${encodeURIComponent(username)}`;
export const statsPath = (username: string, what: string) => `/stats/user/${encodeURIComponent(username)}/${what}`;

// --- connecting -------------------------------------------------------------

/** "NAME", "listenbrainz.org/user/NAME/", "https://listenbrainz.org/user/NAME/stats/" -> "NAME". */
function parseInput(input: string): string {
	const s = input.trim();
	const m = /^(?:https?:\/\/)?(?:[a-z]+\.)?listenbrainz\.org\/user\/([^/?#]+)/i.exec(s);
	if (!m) return s.replace(/^@/, "");
	try {
		return decodeURIComponent(m[1]).trim();
	} catch {
		return m[1].trim();
	}
}

/**
 * Checks the username against the API, saves it and returns the name as
 * ListenBrainz spells it (lookups are case-insensitive).
 */
export async function connectListenBrainz(input: string, signal?: AbortSignal): Promise<string> {
	const name = parseInput(input);
	if (!name) throw new Error(t("Enter your ListenBrainz username or profile link."));
	if (!isValidLbUsername(name))
		throw new Error(t("That doesn't look like a ListenBrainz username. Copy it from your profile page."));
	try {
		await lbGet<{ payload: { count: number } }>(`${userPath(name)}/listen-count`, {}, signal);
	} catch (e) {
		if (e instanceof HttpError) {
			if (e.kind === "not-found")
				throw new Error(t("There's no ListenBrainz user with that name. Check the spelling."));
			if (e.kind === "rate-limited") throw new Error(t("ListenBrainz is busy right now. Try again in a minute."));
			if (e.kind === "offline" || e.kind === "timeout")
				throw new Error(t("Couldn't reach ListenBrainz. Check your connection and try again."));
			throw new Error(t("ListenBrainz isn't answering properly right now. Try again later."));
		}
		throw e;
	}
	const display = await canonicalName(name, signal);
	writeListenBrainzConfig({ username: display });
	return display;
}

/** The exact spelling from user search; falls back to what was typed. */
async function canonicalName(name: string, signal?: AbortSignal): Promise<string> {
	try {
		const r = await lbGet<{ users?: Array<{ user_name?: string }> }>("/search/users/", { search_term: name }, signal);
		const hit = r?.users?.find((u) => u.user_name?.toLowerCase() === name.toLowerCase());
		if (hit?.user_name) return hit.user_name;
	} catch {
		// Cosmetic only; the name already checked out.
	}
	return name;
}

// --- shapes (only fields we read) -------------------------------------------

export interface LbArtistCredit {
	artist_credit_name: string;
	artist_mbid?: string;
	join_phrase?: string;
}

export interface LbListen {
	listened_at: number;
	user_name?: string;
	track_metadata: {
		track_name: string;
		artist_name: string;
		release_name?: string;
		additional_info?: {
			duration_ms?: number;
			recording_mbid?: string;
			release_mbid?: string;
			release_group_mbid?: string;
			/** The artists one by one, from Spotify among others. */
			artist_names?: string[];
			/** Who sent it: "listenbrainz" itself for a connected Spotify account. */
			submission_client?: string;
			spotify_id?: string;
			spotify_album_id?: string;
			spotify_artist_ids?: string[];
		};
		mbid_mapping?: {
			recording_mbid?: string;
			recording_name?: string;
			release_mbid?: string;
			release_group_mbid?: string;
			caa_id?: number;
			caa_release_mbid?: string;
			artist_mbids?: string[];
			artists?: LbArtistCredit[];
		};
	};
}

export interface LbListensPayload {
	payload: { count: number; listens: LbListen[]; oldest_listen_ts?: number; latest_listen_ts?: number };
}

interface StatsPayload {
	range: string;
	from_ts: number;
	to_ts: number;
	last_updated: number;
}

export interface LbTopArtist {
	artist_name: string;
	artist_mbid?: string | null;
	listen_count: number;
}

export interface LbTopRecording {
	track_name: string;
	artist_name: string;
	artist_mbids?: string[];
	listen_count: number;
	recording_mbid?: string | null;
	release_name?: string | null;
	release_mbid?: string | null;
	caa_id?: number | null;
	caa_release_mbid?: string | null;
}

export interface LbTopReleaseGroup {
	release_group_name: string;
	release_group_mbid?: string | null;
	artist_name: string;
	listen_count: number;
	caa_id?: number | null;
	caa_release_mbid?: string | null;
}

export interface LbArtistsPayload {
	payload: StatsPayload & { artists: LbTopArtist[]; total_artist_count?: number };
}
export interface LbRecordingsPayload {
	payload: StatsPayload & { recordings: LbTopRecording[]; total_recording_count?: number };
}
export interface LbReleaseGroupsPayload {
	payload: StatsPayload & { release_groups: LbTopReleaseGroup[]; total_release_group_count?: number };
}
export interface LbListeningActivityPayload {
	payload: StatsPayload & {
		listening_activity: Array<{ from_ts: number; to_ts: number; listen_count: number; time_range: string }>;
	};
}
export interface LbDailyActivityPayload {
	payload: StatsPayload & { daily_activity: Record<string, Array<{ hour: number; listen_count: number }>> };
}

/** The thumbnail URL ListenBrainz's own site builds (coverartarchive.org/release/… redirects here). */
export function caaImage(releaseMbid: string | null | undefined, caaId: number | null | undefined): string | undefined {
	if (!releaseMbid || !caaId) return undefined;
	return `https://archive.org/download/mbid-${releaseMbid}/mbid-${releaseMbid}-${caaId}_thumb500.jpg`;
}

/** "https://open.spotify.com/track/ID" (how ListenBrainz stores it) or a bare id -> "spotify:track:ID". */
export function spotifyUri(kind: "track" | "artist" | "album", v: string | undefined): string | undefined {
	if (!v) return undefined;
	const m =
		/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|artist|album)\/|spotify:(track|artist|album):)?([A-Za-z0-9]{22})\b/.exec(
			v,
		);
	if (!m) return undefined;
	const k = m[1] ?? m[2] ?? kind;
	return k === kind ? `spotify:${kind}:${m[3]}` : undefined;
}
