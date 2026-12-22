import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isSafeImageUrl } from "../src/shared/util/url-allowlist";

const csp = new Map(
	(readFileSync("src/web/_headers", "utf8").match(/^ {2}Content-Security-Policy: (.*)$/m)?.[1] ?? "")
		.split(";")
		.map((d) => d.trim().split(/\s+/))
		.map(([name, ...sources]) => [name, sources]),
);
/** The CSP host rule: exact, or any depth below "*.". */
const allows = (directive: string, url: string) => {
	const { hostname, protocol } = new URL(url);
	return (csp.get(directive) ?? []).some((s) => {
		if (!s.startsWith("https://") || protocol !== "https:") return false;
		const host = s.slice("https://".length);
		return host.startsWith("*.") ? hostname.endsWith(host.slice(1)) : hostname === host;
	});
};

const PICTURES = [
	"https://i.scdn.co/image/a",
	"https://mosaic.scdn.co/640/a",
	"https://image-cdn-ak.spotifycdn.com/image/a",
	"https://image-cdn-fa.spotifycdn.com/image/a",
	"https://is1-ssl.mzstatic.com/image/thumb/a.jpg",
	"https://cdn.stats.fm/file/statsfm/images/a.webp",
	"https://lastfm.freetls.fastly.net/i/u/300x300/a.png",
	"https://coverartarchive.org/release/a/front-250",
	"https://archive.org/download/a/a.jpg",
	"https://ia801609.us.archive.org/1/items/a.jpg",
	"https://dn720407.ca.archive.org/0/items/a.jpg",
	"https://upload.wikimedia.org/wikipedia/commons/thumb/a.jpg",
	"https://thumb.wikimedia.org/wikipedia/commons/thumb/a.jpg",
];
const APIS = [
	"https://api.stats.fm/api/v1/users/a",
	"https://ws.audioscrobbler.com/2.0/",
	"https://api.listenbrainz.org/1/stats",
	"https://musicbrainz.org/ws/2/artist",
	"https://www.wikidata.org/w/api.php",
	"https://commons.wikimedia.org/w/api.php",
	"https://open.spotify.com/oembed",
];

test("CSP: every service the app uses is allowed", () => {
	for (const url of PICTURES) {
		assert.ok(allows("img-src", url), `img-src ${url}`);
		// Share cards fetch the covers again as data.
		assert.ok(allows("connect-src", url), `connect-src ${url}`);
	}
	for (const url of APIS) assert.ok(allows("connect-src", url), url);
});

test("CSP: any other host is refused, no scheme or star lets everything in", () => {
	for (const url of ["https://evil.test/", "https://scdn.co.evil.test/", "https://evilscdn.co/", "http://i.scdn.co/a"])
		for (const directive of ["img-src", "connect-src"]) assert.ok(!allows(directive, url), `${directive} ${url}`);
	for (const [name, sources] of csp)
		for (const s of sources) assert.ok(!["*", "https:", "http:", "https://*"].includes(s), `${name} ${s}`);
	assert.deepEqual(csp.get("script-src"), ["'self'"]);
});

test("CSP: pictures accepted from an imported file can also be shown", () => {
	for (const url of PICTURES) if (isSafeImageUrl(url)) assert.ok(allows("img-src", url), url);
});
