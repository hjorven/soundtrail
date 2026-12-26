/*
 * Soundtrail service worker: lets the installed app open without a network.
 * - Only this site's own files are handled. Requests to stats.fm, Last.fm,
 *   ListenBrainz and cover hosts go straight to the network, untouched.
 * - A release is stored as a whole when its worker installs (index.html, script,
 *   style, font) and never changed afterwards, so index.html always finds its files.
 * - Hashed files in /assets/ never change: cache first.
 * - Everything else (index.html, manifest, icons): network first, so a new release
 *   shows up on the next visit. The stored copy steps in when the network is gone,
 *   the server fails (5xx) or doesn't answer in time.
 * - A page names the file of its language once a worker runs (src/web/ui/shell/update.tsx). It is
 *   stored then, and with every later release.
 * - Open tabs hear which files the new release has (src/web/ui/shell/update.tsx).
 * - The build writes this release's file names into FILES and a hash of their
 *   content into CACHE, so every release installs a fresh worker and cache.
 */
const PREFIX = "soundtrail-";
const CACHE = "soundtrail-dev";
const FILES = ["app.js", "app.css"];
// One file per language beside English and German. Only those that were read are stored.
const LANGUAGES = [];
const TIMEOUT_MS = 3000;

self.addEventListener("install", (e) => {
	e.waitUntil(
		readLanguages()
			.then(async (read) => {
				const c = await caches.open(CACHE);
				await c.addAll(
					["./", ...FILES, ...read, "manifest.webmanifest", "icon-192.png"].map(
						(u) => new Request(u, { cache: "no-cache" }),
					),
				);
			})
			.then(() => self.skipWaiting()),
	);
});

/** "part-es-": the start of the name stays the same in every release, the hash after it doesn't. */
const languageOf = (url) => /\/(part-[a-z]{2}-)[^/]*$/.exec(url)?.[1];

/** This release's files of the languages that an earlier release has stored. */
async function readLanguages() {
	const stored = new Set();
	for (const key of (await caches.keys()).filter((k) => k.startsWith(PREFIX)))
		for (const { url } of await (await caches.open(key)).keys()) stored.add(languageOf(url));
	return LANGUAGES.filter((f) => stored.has(languageOf(f)));
}

self.addEventListener("message", (e) => {
	// A page that began to load while the worker took over the open tabs was left out.
	if (e.data?.language) e.waitUntil(self.clients.claim());
	const file = LANGUAGES.find((f) => languageOf(f) === `part-${e.data?.language}-`);
	if (file)
		e.waitUntil(
			caches.open(CACHE).then(async (c) => {
				if (!(await c.match(file))) await c.addAll([file]);
			}),
		);
});

self.addEventListener("activate", (e) => {
	e.waitUntil(
		(async () => {
			// The release before this one stays: a tab that still runs it may need its files.
			// Other projects can share the origin (GitHub Pages), so only our own caches go.
			const old = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
			await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
			await self.clients.claim();
			for (const tab of await self.clients.matchAll({ type: "window" })) tab.postMessage({ release: FILES });
		})(),
	);
});

/** The answer with its whole body, so a transfer that stalls halfway counts as no answer. */
async function load(req, signal) {
	// cache: "no-cache" revalidates with the server, so index.html never comes
	// from a stale HTTP cache and always names the current release's files.
	const res = await fetch(req, { cache: "no-cache", signal });
	await res.clone().arrayBuffer();
	return res;
}

async function networkFirst(req) {
	const stop = new AbortController();
	const answer = load(req, stop.signal);
	const late = new Promise((done) => setTimeout(done, TIMEOUT_MS));
	const res = await Promise.race([answer.catch(() => undefined), late]);
	if (res && res.status < 500) return res;
	// Only a page gets the app itself as fallback; a script or style that
	// can't load should fail, not arrive as HTML.
	const cache = await caches.open(CACHE);
	const copy = await cache.match(req.mode === "navigate" ? "./" : req);
	if (!copy) return answer;
	// A request that still hangs would hold up the next one for the same address.
	answer.catch(() => {});
	stop.abort();
	return copy;
}

self.addEventListener("fetch", (e) => {
	const req = e.request;
	if (req.method !== "GET") return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;
	if (url.pathname.includes("/assets/")) e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
	else e.respondWith(networkFirst(req));
});
