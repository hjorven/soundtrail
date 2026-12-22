/**
 * fetch with a timeout, abort support, typed errors and a per-host circuit
 * breaker: after 3 failures in a row a host is left alone for a minute
 * instead of hammering it while it's down or rate limiting us.
 */
import { t } from "../i18n/i18n";

export type HttpErrorKind =
	| "offline"
	| "timeout"
	| "rate-limited"
	| "not-found"
	| "auth"
	| "private"
	| "server"
	| "bad-response"
	| "circuit-open";

export class HttpError extends Error {
	/** How much longer our own circuit breaker keeps the host closed; `retryAfterMs` is what the host asked for. */
	pausedForMs?: number;

	constructor(
		public kind: HttpErrorKind,
		message: string,
		public status?: number,
		public retryAfterMs?: number,
	) {
		super(message);
		this.name = "HttpError";
	}
}

interface Breaker {
	failures: number;
	openUntil: number;
}

const breakers = new Map<string, Breaker>();
const FAILURES_TO_OPEN = 3;
const OPEN_MS = 60_000;

/** What people call the service behind a host, for every text that names it. */
const SERVICES: Record<string, string> = {
	"api.stats.fm": "stats.fm",
	"ws.audioscrobbler.com": "Last.fm",
	"musicbrainz.org": "MusicBrainz",
	"www.wikidata.org": "Wikidata",
	"open.spotify.com": "Spotify",
};

/**
 * Lets the next request through although a host is paused: someone pressed "Try again", or the
 * connection is back. The failures stay counted, so one more failure pauses the host again.
 */
export function liftPauses(): void {
	for (const b of breakers.values()) {
		b.openUntil = 0;
		b.failures = Math.min(b.failures, FAILURES_TO_OPEN - 1);
	}
}

/** The device itself says it has no network, so no host is to blame. */
const deviceOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

const notAnswering = (source: string) => t("{source} isn't answering properly right now. Try again later.", { source });

function breakerFor(host: string): Breaker {
	let b = breakers.get(host);
	if (!b) {
		b = { failures: 0, openUntil: 0 };
		breakers.set(host, b);
	}
	return b;
}

export async function getJson<T>(
	url: string,
	opts: {
		signal?: AbortSignal;
		timeoutMs?: number;
		headers?: Record<string, string>;
		/** For APIs that explain errors (rate limits too) in the body, whatever the status. */
		bodyError?: (body: unknown) => HttpError | null;
	} = {},
): Promise<T> {
	const address = new URL(url).host;
	const host = SERVICES[address] ?? address;
	const b = breakerFor(address);
	const left = b.openUntil - Date.now();
	if (left > 0) {
		const shut = new HttpError("circuit-open", t("{host} is paused after repeated failures", { host }));
		shut.pausedForMs = left;
		throw shut;
	}

	const ctrl = new AbortController();
	const timer = setTimeout(
		() => ctrl.abort(new HttpError("timeout", t("{host} took too long", { host }))),
		opts.timeoutMs ?? 15_000,
	);
	const onAbort = () => ctrl.abort(opts.signal?.reason);
	opts.signal?.addEventListener("abort", onAbort);

	const fail = (e: HttpError): never => {
		// Our own mistakes (404, bad key) and private profiles don't mean the host is down.
		// Neither does a device without network.
		const ours = e.kind === "not-found" || e.kind === "auth" || e.kind === "private";
		if (!ours && !(e.kind === "offline" && deviceOffline())) {
			b.failures++;
			if (b.failures >= FAILURES_TO_OPEN) {
				e.pausedForMs = e.retryAfterMs ?? OPEN_MS;
				b.openUntil = Date.now() + e.pausedForMs;
			}
		}
		throw e;
	};

	try {
		let res: Response;
		try {
			res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json", ...opts.headers } });
		} catch (err) {
			if (opts.signal?.aborted) throw err; // caller cancelled: not a host failure
			if (err instanceof HttpError) return fail(err);
			if (ctrl.signal.reason instanceof HttpError) return fail(ctrl.signal.reason);
			return fail(new HttpError("offline", t("Couldn't reach {host}", { host })));
		}
		if (res.status === 429) {
			const retry = Number(res.headers.get("retry-after"));
			return fail(
				new HttpError(
					"rate-limited",
					t("{host} asked us to slow down", { host }),
					429,
					retry > 0 ? retry * 1000 : undefined,
				),
			);
		}
		if (!res.ok && opts.bodyError) {
			const told = opts.bodyError(await res.json().catch(() => null));
			if (told) return fail(told);
		}
		if (res.status === 404) return fail(new HttpError("not-found", t("Not found on {host}", { host }), 404));
		if (res.status === 401 || res.status === 403)
			return fail(new HttpError("auth", t("{host} refused access", { host }), res.status));
		if (!res.ok) return fail(new HttpError("server", notAnswering(host), res.status));
		let body: T;
		try {
			body = (await res.json()) as T;
		} catch (err) {
			if (opts.signal?.aborted) throw err; // caller cancelled mid-body: not a host failure
			return fail(new HttpError("bad-response", notAnswering(host)));
		}
		const bad = opts.bodyError?.(body);
		if (bad) return fail(bad);
		b.failures = 0;
		return body;
	} finally {
		clearTimeout(timer);
		opts.signal?.removeEventListener("abort", onAbort);
	}
}
