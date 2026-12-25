/** The service worker (src/web/public/sw.js) against a stand-in for the browser's caches and network. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const SOURCE = readFileSync("src/web/public/sw.js", "utf8");
const SITE = "https://site.test/";

interface Req {
	url: string;
	method: string;
	mode: string;
}
type Net = (url: string) => Promise<Response>;
type Handler = (e: {
	request?: Req;
	data?: unknown;
	waitUntil(p: Promise<unknown>): void;
	respondWith(p: Promise<Response>): void;
}) => void;

function browser() {
	const stores = new Map<string, Map<string, string>>();
	const messages: unknown[] = [];
	let net: Net = async () => new Response("");
	const abs = (r: string | Req) => new URL(typeof r === "string" ? r : r.url, SITE).href;
	const hit = (name: string, r: string | Req) => {
		const body = stores.get(name)?.get(abs(r));
		return body === undefined ? undefined : new Response(body);
	};
	const caches = {
		keys: async () => [...stores.keys()],
		delete: async (k: string) => stores.delete(k),
		match: async (r: string | Req) => [...stores.keys()].map((k) => hit(k, r)).find(Boolean),
		open: async (k: string) => {
			if (!stores.has(k)) stores.set(k, new Map());
			return {
				match: async (r: string | Req) => hit(k, r),
				keys: async () => [...(stores.get(k)?.keys() ?? [])].map((url) => ({ url })),
				addAll: async (rs: (string | Req)[]) => {
					const got = await Promise.all(rs.map(async (r) => [abs(r), await (await net(abs(r))).text()] as const));
					for (const [url, body] of got) stores.get(k)?.set(url, body);
				},
			};
		},
	};
	/** Runs a release's worker; `send` hands it an event and waits for the outcome. */
	const worker = (release: string) => {
		const on = new Map<string, Handler>();
		runInNewContext(
			SOURCE.replace('"soundtrail-dev"', `"soundtrail-${release}"`)
				.replace('["app.js", "app.css"]', `["app-${release}.js"]`)
				.replace("LANGUAGES = []", `LANGUAGES = ["assets/part-es-${release}.js", "assets/part-pl-${release}.js"]`),
			{
				URL,
				Promise,
				AbortController,
				caches,
				Request: class {
					constructor(public url: string) {}
				},
				fetch: (r: Req) => net(abs(r)),
				// Time runs 100 times faster: 3 s become 30 ms.
				setTimeout: (f: () => void, ms: number) => setTimeout(f, ms / 100),
				self: {
					location: new URL(SITE),
					addEventListener: (type: string, f: Handler) => on.set(type, f),
					skipWaiting: async () => {},
					clients: {
						claim: async () => {},
						matchAll: async () => [{ postMessage: (m: unknown) => messages.push(m) }],
					},
				},
			},
		);
		const send = async (type: string, request?: Req, data?: unknown) => {
			let wait: Promise<unknown> | undefined;
			on.get(type)?.({
				request,
				data,
				waitUntil: (p) => (wait = p),
				respondWith: (p) => (wait = p),
			} as Parameters<Handler>[0]);
			return wait;
		};
		return {
			install: () => send("install"),
			activate: () => send("activate"),
			read: (language: string) => send("message", undefined, { language }),
			get: async (path: string, mode = "navigate") => {
				const res = (await send("fetch", { url: SITE + path, method: "GET", mode })) as Response | undefined;
				return res && `${res.status} ${await res.text()}`;
			},
		};
	};
	return { stores, messages, worker, network: (f: Net) => (net = f) };
}

const says =
	(text: string, status = 200): Net =>
	async (url) =>
		new Response(`${text} ${new URL(url).pathname}`, { status });
const hang: Net = () => new Promise(() => {});
const gone: Net = () => Promise.reject(new TypeError("offline"));

async function installed(release = "a") {
	const b = browser();
	b.network(says(release));
	const sw = b.worker(release);
	await sw.install();
	await sw.activate();
	return { ...b, sw };
}

test("service worker: the server's answer wins while it works", async () => {
	const { sw, network } = await installed();
	network(says("fresh"));
	assert.equal(await sw.get(""), "200 fresh /");
	network(says("missing", 404));
	assert.equal(await sw.get("nope"), "404 missing /nope");
});

test("service worker: no network, 5xx, silence and a stalled transfer all open the stored app", async () => {
	const { sw, network } = await installed();
	const stalled: Net = async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array([60])) }));
	for (const net of [gone, says("broken", 500), says("broken", 503), hang, stalled]) {
		network(net);
		assert.equal(await sw.get(""), "200 a /");
		assert.equal(await sw.get("?x=1"), "200 a /");
		assert.equal(await sw.get("app-a.js", "no-cors"), "200 a /app-a.js");
	}
	// A script that isn't stored fails instead of arriving as HTML.
	network(gone);
	await assert.rejects(sw.get("other.js", "no-cors"));
});

test("service worker: a page from a newer release never replaces the stored one without its files", async () => {
	const { sw, network } = await installed();
	network(says("b"));
	assert.equal(await sw.get(""), "200 b /");
	network(gone);
	assert.equal(await sw.get(""), "200 a /");
});

test("service worker: an update opens the new release, keeps the last one's files and tells open tabs", async () => {
	const { stores, messages, worker, network } = await installed("a");
	stores.set("other-project", new Map());
	for (const release of ["b", "c"]) {
		network(says(release));
		const next = worker(release);
		await next.install();
		await next.activate();
	}
	assert.deepEqual([...stores.keys()], ["other-project", "soundtrail-b", "soundtrail-c"]);
	assert.equal(JSON.stringify(messages.at(-1)), '{"release":["app-c.js"]}');
	network(gone);
	assert.equal(await worker("c").get(""), "200 c /");
});

test("service worker: only the language that is read is stored, and the next release brings it along", async () => {
	const { sw, stores, worker, network } = await installed("a");
	const texts = (release: string) =>
		[...(stores.get(`soundtrail-${release}`)?.keys() ?? [])].filter((u) => u.includes("part-"));
	assert.deepEqual(texts("a"), []);
	for (const lang of ["en", "de", "es"]) await sw.read(lang);
	assert.deepEqual(texts("a"), [`${SITE}assets/part-es-a.js`]);
	network(says("b"));
	const next = worker("b");
	await next.install();
	await next.activate();
	assert.deepEqual(texts("b"), [`${SITE}assets/part-es-b.js`]);
	network(gone);
	assert.equal(await next.get("assets/part-es-b.js", "no-cors"), "200 b /assets/part-es-b.js");
});
