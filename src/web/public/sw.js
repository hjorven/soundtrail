/*
 * Soundtrail service worker: lets the installed app open without a network.
 * - Only this site's own files are handled. Requests to stats.fm, Last.fm,
 *   ListenBrainz and cover hosts go straight to the network, untouched.
 * - Hashed files in /assets/ never change: cache first.
 * - Everything else (index.html, app.js, app.css): network first, so a new
 *   release shows up on the next visit; the cached copy is the offline fallback.
 */
const CACHE = "soundtrail-v2";

self.addEventListener("install", (e) => {
	e.waitUntil(
		caches
			.open(CACHE)
			.then((c) =>
				c.addAll(
					["./", "app.js", "app.css", "manifest.webmanifest", "icon-192.png"].map(
						(u) => new Request(u, { cache: "no-cache" }),
					),
				),
			)
			.then(() => self.skipWaiting()),
	);
});

self.addEventListener("activate", (e) => {
	e.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (e) => {
	const req = e.request;
	if (req.method !== "GET") return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;
	if (url.pathname.includes("/assets/")) {
		e.respondWith(
			caches.match(req).then(
				(hit) =>
					hit ||
					fetch(req).then((res) => {
						const copy = res.clone();
						if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
						return res;
					}),
			),
		);
		return;
	}
	// cache: "no-cache" revalidates with the server, so app.js and app.css
	// (max-age=3600, no hash in the name) never come from a stale HTTP cache.
	e.respondWith(
		fetch(req, { cache: "no-cache" })
			.then((res) => {
				const copy = res.clone();
				if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
				return res;
			})
			// Only a page gets the app shell as fallback; a script or style that
			// can't load should fail, not arrive as HTML.
			.catch(() =>
				caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./") : Response.error())),
			),
	);
});
