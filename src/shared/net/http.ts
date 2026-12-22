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
	const host = new URL(url).host;
	const b = breakerFor(host);
	if (Date.now() < b.openUntil)
		throw new HttpError("circuit-open", t("{host} is paused after repeated failures", { host }));

	const ctrl = new AbortController();
	const timer = setTimeout(
		() => ctrl.abort(new HttpError("timeout", t("{host} took too long", { host }))),
		opts.timeoutMs ?? 15_000,
	);
	const onAbort = () => ctrl.abort(opts.signal?.reason);
	opts.signal?.addEventListener("abort", onAbort);

	const fail = (e: HttpError): never => {
		// Our own mistakes (404, bad key) and private profiles don't mean the host is down.
		if (e.kind !== "not-found" && e.kind !== "auth" && e.kind !== "private") {
			b.failures++;
			if (b.failures >= FAILURES_TO_OPEN) b.openUntil = Date.now() + (e.retryAfterMs ?? OPEN_MS);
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
		if (!res.ok)
			return fail(new HttpError("server", t("{host} returned {status}", { host, status: res.status }), res.status));
		let body: T;
		try {
			body = (await res.json()) as T;
		} catch (err) {
			if (opts.signal?.aborted) throw err; // caller cancelled mid-body: not a host failure
			return fail(new HttpError("bad-response", t("{host} sent something unreadable", { host })));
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
