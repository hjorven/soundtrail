/**
 * Last.fm API (ws.audioscrobbler.com/2.0). Needs the user's own API key, as
 * in v2. Last.fm reports some errors as HTTP 200 with an `error` field, so
 * every response goes through `lfmCall`.
 */
import { V2_KEYS } from "../../constants/storage-keys";
import { t } from "../../i18n/i18n";
import { getJson, HttpError } from "../../net/http";

const BASE = "https://ws.audioscrobbler.com/2.0/";

export interface LastFmConfig {
	apiKey: string;
	username: string;
}

/** v2 stored { apiKey, username } in lastfm-provider and the key alone in lastfm-api-key. */
export function readLastFmConfig(): LastFmConfig | null {
	try {
		const raw = localStorage.getItem(V2_KEYS.LASTFM_CONFIG);
		const c = raw ? (JSON.parse(raw) as Partial<LastFmConfig>) : {};
		const apiKey = c.apiKey || localStorage.getItem(V2_KEYS.LASTFM_API_KEY) || "";
		if (!apiKey || typeof c.username !== "string" || !c.username) return null;
		return { apiKey, username: c.username };
	} catch {
		return null;
	}
}

export function writeLastFmConfig(c: LastFmConfig | null): void {
	if (c) {
		localStorage.setItem(V2_KEYS.LASTFM_CONFIG, JSON.stringify(c));
		localStorage.setItem(V2_KEYS.LASTFM_API_KEY, c.apiKey);
	} else {
		localStorage.removeItem(V2_KEYS.LASTFM_CONFIG);
		localStorage.removeItem(V2_KEYS.LASTFM_API_KEY);
	}
}

export const isValidApiKey = (k: string) => /^[a-f0-9]{32}$/i.test(k.trim());
export const isValidLfmUsername = (u: string) => /^[A-Za-z][A-Za-z0-9_-]{1,14}$/.test(u.trim());

// Last.fm error codes we treat specially
const ERR_NOT_FOUND = 6;
const ERR_INVALID_KEY = 10;
const ERR_PRIVATE = 17;
const ERR_SUSPENDED_KEY = 26;
const ERR_RATE = 29;
const ERR_NEEDS_PRO = 33;

// Since 1 Dec 2026 Last.fm only accepts keys whose owner has Pro, so a valid key can be rejected too
const KEY_REJECTED = () =>
	t(
		"Last.fm didn't accept the API key. Since 1 December, keys only work if the account that owns them has Last.fm Pro.",
	);
const NOT_ANSWERING = () => t("Last.fm isn't answering properly right now. Try again later.");

/**
 * Last.fm explains errors in the body, with status 200 or an error status.
 * Reported as a failure so the circuit breaker sees outages and rate limits,
 * instead of resetting on "success".
 */
function lfmError(body: unknown): HttpError | null {
	const code = Number((body as { error?: unknown } | null)?.error);
	if (!code) return null;
	switch (code) {
		case ERR_INVALID_KEY:
		case ERR_SUSPENDED_KEY:
		case ERR_NEEDS_PRO:
			return new HttpError("auth", KEY_REJECTED());
		case ERR_PRIVATE:
			return new HttpError(
				"private",
				t("This Last.fm profile hides its recent listening. Turn that off in your Last.fm privacy settings."),
			);
		case ERR_NOT_FOUND:
			return new HttpError("not-found", t("Last.fm doesn't know that user"));
		case ERR_RATE:
			return new HttpError("rate-limited", t("Last.fm asked us to slow down"));
		default:
			return new HttpError("server", NOT_ANSWERING());
	}
}

// A handful of calls at a time across all widgets: Last.fm allows about 5 a second per key.
const MAX_RUNNING = 4;
let running = 0;
const waiting: Array<() => void> = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
	if (running >= MAX_RUNNING) await new Promise<void>((r) => waiting.push(r));
	running++;
	try {
		return await fn();
	} finally {
		running--;
		waiting.shift()?.();
	}
}

export async function lfmCall<T>(
	method: string,
	params: Record<string, string | number>,
	cfg: LastFmConfig,
	signal?: AbortSignal,
): Promise<T> {
	const qs = new URLSearchParams({
		method,
		user: cfg.username,
		api_key: cfg.apiKey,
		format: "json",
		...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
	});
	try {
		return await limited(() => getJson<T>(`${BASE}?${qs}`, { signal, bodyError: lfmError }));
	} catch (e) {
		// Without an explanation in the body, 403 means a bad key; the rest is an outage.
		if (e instanceof HttpError && e.kind === "auth") throw new HttpError("auth", KEY_REJECTED(), e.status);
		if (e instanceof HttpError && (e.kind === "server" || e.kind === "bad-response"))
			throw new HttpError(e.kind, NOT_ANSWERING(), e.status);
		throw e;
	}
}

/** A number Last.fm should have sent. Missing is an error, never zero. */
export function lfmCount(s: string | undefined): number {
	const n = Number.parseInt(s ?? "", 10);
	if (!Number.isFinite(n)) throw new HttpError("bad-response", NOT_ANSWERING());
	return n;
}

// --- shapes ---------------------------------------------------------------

export interface LfmImage {
	size: string;
	"#text": string;
}

export interface LfmTrack {
	name: string;
	artist: { "#text"?: string; name?: string };
	album?: { "#text"?: string };
	image?: LfmImage[];
	playcount?: string;
	date?: { uts: string };
	"@attr"?: { nowplaying?: string; rank?: string };
}

export interface LfmArtist {
	name: string;
	playcount?: string;
	image?: LfmImage[];
}

export interface LfmAlbum {
	name: string;
	artist: { "#text"?: string; name?: string };
	playcount?: string;
	image?: LfmImage[];
}

/** Last.fm's placeholder star image: treat as no image. */
const PLACEHOLDER = "2a96cbd8b46e442fc41c2b86b821562f";

export function lfmImage(images: LfmImage[] | undefined): string | undefined {
	const url = images?.find((i) => i.size === "extralarge")?.["#text"] || images?.at(-1)?.["#text"];
	return url && !url.includes(PLACEHOLDER) && url.startsWith("https://") ? url : undefined;
}

export const lfmArtistName = (a: { "#text"?: string; name?: string }) => a["#text"] ?? a.name ?? "";

export const asArray = <T>(v: T | T[] | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);
