/** Cover and photo lookup against made-up answers of Spotify, MusicBrainz, the Cover Art Archive and Wikimedia. */
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import {
	ART_DB_NAME,
	ART_FOUND,
	type ArtWant,
	artKey,
	artStatus,
	forgetArt,
	forgetArtWants,
	knownArt,
	photoCredit,
	plainText,
	resetArtMemory,
	searchArtAgain,
	setStatsFmArtistLookup,
} from "../src/shared/enrichment/art";
import { mainArtist, sameName, titleParts } from "../src/shared/enrichment/art-match";
import { withArt } from "../src/shared/enrichment/with-art";
import type { Provider } from "../src/shared/providers/types";
import { setSetting } from "../src/shared/settings/registry";
import { loadPictures } from "../src/web/ui/share/canvas";
import { photoLine } from "../src/web/ui/share/card";

type Answer = object | number | "abort" | Promise<object>;
let answer: (url: URL) => Answer | undefined;
let sent: { at: number; url: string; host: string; signal?: AbortSignal | null }[] = [];

const hourMs = 3_600_000;
mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 11, 22, 10) });

/** Lets time pass in small steps, so timers, answers and storage take turns. */
async function pass(ms: number, step = 100) {
	for (let t = 0; t < ms; t += step) {
		mock.timers.tick(step);
		for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
	}
}

globalThis.fetch = (async (input: string, init?: RequestInit) => {
	const url = new URL(input);
	sent.push({ at: Date.now(), url: decodeURIComponent(url.href), host: url.host, signal: init?.signal });
	const a = await (answer(url) ?? usual(url));
	init?.signal?.throwIfAborted();
	if (a === "abort") throw new TypeError("Failed to fetch");
	return typeof a === "number" ? new Response("{}", { status: a }) : new Response(JSON.stringify(a));
}) as typeof fetch;

const query = (u: URL) => u.searchParams.get("query") ?? "";
const quoted = (u: URL, field: string) => new RegExp(`${field}:"(.*?)"`).exec(query(u))?.[1] ?? "";
const credit = (...names: string[]) => names.map((name) => ({ name, artist: { id: `id-${name}`, name } }));
const front = (id: string) => ({
	images: [{ front: true, thumbnails: { 250: `http://caa/${id}-250`, 500: `http://caa/${id}` } }],
});

/** Every service knows everything. */
function usual(u: URL): Answer {
	if (u.host === "open.spotify.com")
		return { thumbnail_url: `https://sp/${u.searchParams.get("url")?.split("/").pop()}` };
	if (u.host === "coverartarchive.org") return front(decodeURIComponent(u.pathname.split("/").pop() ?? ""));
	if (u.host === "commons.wikimedia.org")
		return {
			query: { pages: { 1: { imageinfo: [{ thumburl: `https://wm/${u.searchParams.get("titles")?.slice(5)}` }] } } },
		};
	if (u.pathname.endsWith("/artist")) {
		const name = quoted(u, "artist");
		return { artists: [{ id: name, name, score: 100 }] };
	}
	if (u.pathname.includes("/artist/")) return photo(decodeURIComponent(u.pathname.split("/").pop() ?? ""));
	if (u.pathname.endsWith("/release-group")) {
		const title = quoted(u, "releasegroup");
		return {
			"release-groups": [{ id: `rg-${title}`, title, score: 100, "artist-credit": credit(quoted(u, "artist")) }],
		};
	}
	return { recordings: [] };
}
const photo = (file: string) => ({
	relations: [{ type: "image", url: { resource: `https://commons.wikimedia.org/wiki/File:${file}` } }],
});

const uri = (n: number | string) => `spotify:track:${String(n).padStart(22, "0")}`;
const songs = (p: string, n: number, spotify = true): ArtWant[] =>
	Array.from({ length: n }, (_, i) => ({
		kind: "track",
		name: `${p} song ${i}`,
		artist: `${p} artist ${i}`,
		album: `${p} album ${i}`,
		trackUri: spotify ? uri(`${p}${i}`) : undefined,
		rank: i,
	}));
const artists = (p: string, n: number): ArtWant[] =>
	Array.from({ length: n }, (_, i) => ({ kind: "artist", name: `${p} ${i}`, rank: i }));
const found = async (wants: ArtWant[]) => (await knownArt(wants)).size;
const pictureOf = async (w: ArtWant, ms = 12_000) => {
	await knownArt([w]);
	await pass(ms);
	return (await knownArt([w])).get(artKey(w));
};
const count = (host: string) => sent.filter((s) => s.host === host).length;

beforeEach(async () => {
	resetArtMemory();
	setStatsFmArtistLookup(null);
	setSetting("coverLookup", true);
	await pass(5 * 60_000, 60_000);
	answer = () => undefined;
	sent = [];
});

test("different albums and songs keep their own cover", async () => {
	const album = (name: string, artist: string, n: number): ArtWant => ({
		kind: "album",
		name,
		artist,
		trackUri: uri(n),
	});
	const wants: ArtWant[] = [
		...["÷", "×", "+", "="].map((name, i) => album(name, "Ed Sheeran", i + 1)),
		album("Fearless", "Taylor Swift", 5),
		album("Fearless (Taylor's Version)", "Taylor Swift", 6),
		album("Fearless (Live)", "Taylor Swift", 7),
		{ kind: "track", name: "Around", artist: "ATC", trackUri: uri(8) },
		{ kind: "track", name: "Around - Remix", artist: "ATC", trackUri: uri(9) },
		{ kind: "track", name: "Intro", artist: "Band", album: "First", trackUri: uri(10) },
		{ kind: "track", name: "Intro", artist: "Band", album: "Second", trackUri: uri(11) },
	];
	await knownArt(wants);
	await pass(3000);
	const got = await knownArt(wants);
	assert.deepEqual(
		wants.map((w) => got.get(artKey(w))),
		wants.map((w) => `https://sp/${w.trackUri?.split(":")[2]}`),
	);
	assert.notEqual(artKey({ kind: "artist", name: "!!!" }), artKey({ kind: "artist", name: "+/-" }));
});

test("without a Spotify id a re-recording or a symbol title never gets another album's cover", async () => {
	const listed = ["Fearless", "÷", "Red (Taylor's Version)"];
	answer = (u) =>
		u.pathname.endsWith("/release-group")
			? { "release-groups": listed.map((title) => ({ id: title, title, score: 100, "artist-credit": credit("X") })) }
			: undefined;
	const of = (name: string) => pictureOf({ kind: "album", name, artist: "X" });
	assert.equal(await of("Fearless (Taylor's Version)"), undefined);
	assert.equal(await of("×"), undefined);
	assert.equal(await of("Red"), undefined);
	assert.equal(await of("÷"), "https://caa/÷");
	assert.equal(await of("Fearless (Deluxe Edition)"), "https://caa/Fearless");
});

test("title notes: editions go, words inside other words and own recordings stay", () => {
	const core = (s: string) => titleParts(s).core;
	assert.equal(core("Abbey Road (Remastered 2019)"), "Abbey Road");
	assert.equal(core("Song - 2004 Remaster"), "Song");
	assert.equal(core("Evermore (deluxe version)"), "Evermore");
	assert.equal(core("Song (feat. Someone) - Radio Edit"), "Song");
	for (const s of [
		"1989 (Taylor's Version)",
		"Song - Skrillex Remix",
		"Intro (Monologue)",
		"Song (Alive)",
		"Home (Without You)",
		"Track (Olive Mix)",
		"A - Alive Again",
		"Album - EP",
	])
		assert.equal(core(s), s);
	assert.deepEqual(titleParts("MTV Unplugged (Live)"), { core: "MTV Unplugged", live: true });
	assert.deepEqual(titleParts("Song - Live at Wembley"), { core: "Song", live: true });
	assert.equal(sameName("Simon & Garfunkel", "Simon and Garfunkel"), true);
	assert.equal(sameName("÷", "×"), false);
	assert.equal(mainArtist("Daft Punk feat. Pharrell Williams"), "Daft Punk");
	assert.equal(mainArtist("Little Feat"), "Little Feat");
});

test("one lost Spotify request: the rest goes on, the lost one is asked again", async () => {
	let n = 0;
	answer = (u) => (u.host === "open.spotify.com" && ++n === 4 ? "abort" : undefined);
	const wants = songs("a", 50);
	await knownArt(wants);
	await pass(5000);
	assert.equal(await found(wants), 49);
	await pass(15_000);
	assert.equal(await found(wants), 50);
	assert.equal(count("musicbrainz.org"), 0);
});

for (const status of [429, 503])
	test(`one ${status} from Spotify or MusicBrainz is a pause`, async () => {
		const seen = new Set<string>();
		answer = (u) => {
			if (!/spotify|musicbrainz/.test(u.host) || seen.has(u.host)) return undefined;
			seen.add(u.host);
			return status;
		};
		const wants = [...songs(`b${status}`, 20), ...artists(`B${status}`, 5)];
		await knownArt(wants);
		await pass(40_000);
		assert.equal(await found(wants), 25);
	});

test("MusicBrainz down three times in a row: artist photos still arrive", async () => {
	let n = 0;
	answer = (u) => (u.host === "musicbrainz.org" && ++n > 4 && n <= 7 ? 503 : undefined);
	const wants = artists("Down", 10);
	await knownArt(wants);
	await pass(150_000, 200);
	assert.equal(await found(wants), 10);
});

test("Spotify out of reach: the name search fills in, and Spotify is asked again later", async () => {
	let down = true;
	answer = (u) => (down && u.host === "open.spotify.com" ? "abort" : undefined);
	const wants = songs("c", 30);
	await knownArt(wants);
	await pass(20_000);
	assert.ok((await found(wants)) >= 8, "covers by name while Spotify is away");
	assert.ok(count("open.spotify.com") <= 6, "a service that is down isn't hammered");
	down = false;
	await pass(70_000);
	assert.equal(await found(wants), 30);
});

test("quick Spotify covers don't wait for artist photos", async () => {
	await knownArt(artists("Slow", 20));
	const wants = songs("d", 50);
	await knownArt(wants);
	await pass(3000);
	assert.equal(await found(wants), 50);
});

test("MusicBrainz gets at most one request a second", async () => {
	await knownArt([...artists("Gap", 6), ...songs("e", 6, false)]);
	await pass(25_000);
	const at = sent.filter((s) => s.host === "musicbrainz.org").map((s) => s.at);
	assert.ok(at.length > 15);
	for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 1000, `${at[i] - at[i - 1]} ms`);
});

test("a song Spotify no longer has is found by name; a miss is asked again after a month", async () => {
	answer = (u) => (u.host === "open.spotify.com" ? 404 : undefined);
	const [gone] = songs("f", 1);
	assert.equal(await pictureOf(gone), "https://caa/rg-f album 0");

	answer = (u) => (u.host === "open.spotify.com" ? 404 : { "release-groups": [], recordings: [] });
	const [none] = songs("g", 1);
	assert.equal(await pictureOf(none), undefined);
	const before = sent.length;
	await pass(29 * 24 * hourMs, 24 * hourMs);
	await pictureOf(none);
	assert.equal(sent.length, before);
	await pass(2 * 24 * hourMs, 24 * hourMs);
	await pictureOf(none);
	assert.ok(sent.length > before);
});

test("the page just opened goes first, and a full queue keeps its top places", async () => {
	await knownArt(songs("old", 50, false));
	await pass(4000);
	const wants = artists("New", 5);
	await knownArt(wants);
	const from = sent.length;
	await pass(14_000);
	assert.equal(await found(wants), 5);
	const after = sent.slice(from).filter((s) => s.host === "musicbrainz.org");
	const lastNew = after.findIndex((s) => s.url.includes("New 4"));
	const oldBefore = after.slice(0, lastNew).filter((s) => s.url.includes("old")).length;
	assert.ok(oldBefore <= 2, `${oldBefore} requests of the old page came first, only the two running may finish`);

	resetArtMemory();
	sent = [];
	for (const p of ["p", "q", "r", "s", "t"]) {
		await knownArt(songs(p, 50));
		await pass(600, 600);
	}
	await pass(30_000);
	for (const p of ["q", "r", "s", "t"]) assert.equal(await found(songs(p, 50)), 50, p);
});

test("switched off: no further request, running ones are cancelled; on again goes on", async () => {
	setStatsFmArtistLookup(null);
	const wants = [...artists("Off", 20), ...songs("h", 30), ...songs("i", 30, false)];
	let release = () => {};
	answer = (u) =>
		u.host === "open.spotify.com"
			? new Promise((r) => {
					release = () => r({ thumbnail_url: "https://sp/late" });
				})
			: undefined;
	await knownArt(wants);
	await pass(3500);
	const before = sent.length;
	const spotifyRunning = sent.filter((s) => s.host === "open.spotify.com");
	assert.equal(spotifyRunning.length, 3);
	setSetting("coverLookup", false);
	assert.ok(spotifyRunning.every((s) => s.signal?.aborted));
	release();
	await pass(60_000);
	await knownArt(wants);
	await pass(60_000);
	assert.equal(sent.length, before);

	answer = () => undefined;
	setSetting("coverLookup", true);
	await knownArt(wants);
	await pass(120_000);
	assert.equal(await found(wants), 80);
});

test("switched off in another tab: nothing more is sent either", async () => {
	await knownArt(artists("Tab", 20));
	await pass(3500);
	const before = sent.length;
	localStorage.setItem("listening-stats:v3:cover-lookup", "false");
	await pass(60_000);
	assert.equal(sent.length, before);
});

test("name search: guests, aliases, other scripts", async () => {
	answer = (u) =>
		u.pathname.endsWith("/recording")
			? {
					recordings: [
						{
							title: "Get Lucky",
							score: 100,
							"artist-credit": [{ ...credit("Daft Punk")[0], joinphrase: " feat. " }, ...credit("Pharrell Williams")],
							releases: [{ "release-group": { id: "ram", "primary-type": "Album" } }],
						},
					],
				}
			: undefined;
	assert.equal(
		await pictureOf({ kind: "track", name: "Get Lucky", artist: "Daft Punk feat. Pharrell Williams" }),
		"https://caa/ram",
	);
	answer = (u) =>
		u.pathname.endsWith("/release-group")
			? {
					"release-groups": [
						{
							id: "fl",
							title: "First Love",
							score: 100,
							"artist-credit": [{ name: "Hikaru Utada", artist: { name: "宇多田ヒカル" } }],
						},
					],
				}
			: u.pathname.endsWith("/artist")
				? { artists: [{ id: "utada", name: "宇多田ヒカル", score: 100, aliases: [{ name: "Hikaru Utada" }] }] }
				: undefined;
	assert.equal(await pictureOf({ kind: "album", name: "First Love", artist: "Hikaru Utada" }), "https://caa/fl");
	assert.equal(await pictureOf({ kind: "artist", name: "Hikaru Utada" }), "https://wm/utada");
});

test("a song's cover: album before single before sampler, never a back side", async () => {
	const group = (id: string, type: string, ...secondary: string[]) => ({
		"release-group": { id, "primary-type": type, "secondary-types": secondary },
	});
	const sampler = group("sampler", "Album", "Compilation");
	let releases = [sampler, group("single", "Single"), group("studio", "Album")];
	answer = (u) =>
		u.pathname.endsWith("/recording")
			? { recordings: [{ title: quoted(u, "recording"), score: 100, "artist-credit": credit("Band"), releases }] }
			: undefined;
	const of = (name: string) => pictureOf({ kind: "track", name, artist: "Band" });
	assert.equal(await of("Hit"), "https://caa/studio");
	releases = [sampler, group("single", "Single")];
	assert.equal(await of("Hit 2"), "https://caa/single");

	answer = (u) =>
		u.host === "coverartarchive.org"
			? { images: [{ front: false, back: true, types: ["Back"], thumbnails: { 500: "https://caa/back" } }] }
			: undefined;
	assert.equal(await pictureOf({ kind: "album", name: "Back only", artist: "Band" }), undefined);
});

test("two artists of one name: the albums heard decide, otherwise the best known", async () => {
	answer = (u) => {
		if (u.pathname.endsWith("/artist"))
			return { artists: ["uk", "us"].map((id) => ({ id, name: quoted(u, "artist"), score: 100 })) };
		if (u.pathname.endsWith("/release-group"))
			return {
				"release-groups": [
					{ id: "n", title: "Nevermind", artist: "", "artist-credit": [{ name: "Nirvana", artist: { id: "us" } }] },
				],
			};
		return undefined;
	};
	const provider = {
		topArtists: async () => [{ name: "Nirvana", uri: "", rank: 1 }],
		artistDetail: async () => ({
			tracks: [{ uri: "", name: "Lithium", count: 3, albumName: "Nevermind (Remastered)" }],
		}),
	} as unknown as Provider;
	const ask = async () => (await withArt(provider).topArtists?.({} as never))?.[0].image;
	await ask();
	await pass(10_000);
	assert.equal(await ask(), "https://wm/us");
	assert.equal(await pictureOf({ kind: "artist", name: "Nirvana Two" }), "https://wm/uk");
});

test("pictures are asked for in 500 px", async () => {
	await pictureOf({ kind: "artist", name: "Sharp" });
	assert.ok(sent.some((s) => s.host === "commons.wikimedia.org" && s.url.includes("iiurlwidth=500")));
	assert.equal(await pictureOf({ kind: "album", name: "Sharp", artist: "Sharp" }), "https://caa/rg-Sharp");
});

test("a dead picture address is looked up again, once a day", async () => {
	const [w] = songs("j", 1);
	const url = await pictureOf(w);
	assert.ok(url);
	let told = 0;
	window.addEventListener(ART_FOUND, () => told++);
	const before = sent.length;
	await forgetArt(url);
	await pass(1000);
	assert.equal(told, 1);
	assert.equal(await pictureOf(w), url);
	assert.equal(sent.length, before + 1);
	await forgetArt(url);
	await pictureOf(w);
	assert.equal(sent.length, before + 1, "not again on the same day");
	await pass(25 * hourMs, hourMs);
	await forgetArt(url);
	await pictureOf(w);
	assert.equal(sent.length, before + 2);
});

test("a stats.fm outage doesn't turn into a month without a photo", async () => {
	setStatsFmArtistLookup(async () => {
		throw new Error("down");
	});
	answer = (u) => (u.pathname.endsWith("/artist") ? { artists: [] } : undefined);
	const w: ArtWant = { kind: "artist", name: "Only on stats.fm" };
	assert.equal(await pictureOf(w), undefined);
	setStatsFmArtistLookup(async () => "https://sfm/photo");
	await pass(11 * 60_000, 60_000);
	assert.equal(await pictureOf(w), "https://sfm/photo");
});

test("covers saved by the version before: artist photos stay, album and song covers are looked up again", async () => {
	const done = (r: IDBRequest) =>
		new Promise((resolve, reject) => {
			r.onsuccess = () => resolve(r.result);
			r.onerror = () => reject(r.error);
		});
	await done(indexedDB.deleteDatabase(ART_DB_NAME));
	const open = indexedDB.open(ART_DB_NAME, 1);
	open.onupgradeneeded = () => {
		const store = open.result.createObjectStore("art", { keyPath: "key" });
		for (const key of ["artist:beyonce", "artist:", "album:ed sheeran|", "track:x|1989"])
			store.put({ key, url: "https://old", at: Date.now() });
		store.put({ key: "artist:nobody", url: null, at: Date.now() });
	};
	await done(open);
	open.result.close();
	setSetting("coverLookup", false);
	const beyonce: ArtWant = { kind: "artist", name: "Beyoncé" };
	assert.equal((await knownArt([beyonce])).get(artKey(beyonce)), "https://old");
	const now = indexedDB.open(ART_DB_NAME);
	await done(now);
	const keys = await done(now.result.transaction("art").objectStore("art").getAllKeys());
	now.result.close();
	assert.deepEqual(keys, ["artist:beyonce"]);
});

test("a Commons photo names its author and licence, older finds are asked about once", async () => {
	const url = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Jane_%26_Co.jpg/500px-Jane_%26_Co.jpg";
	const info = {
		thumburl: url,
		extmetadata: {
			Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:J" title="x">Jane&nbsp;D&ouml;e</a> &amp; Co' },
			LicenseShortName: { value: "CC BY-SA 4.0" },
			LicenseUrl: { value: "http://creativecommons.org/licenses/by-sa/4.0" },
		},
	};
	const credit = {
		page: "https://commons.wikimedia.org/wiki/File:Jane_%26_Co.jpg",
		author: "Jane D&ouml;e & Co",
		license: "CC BY-SA 4.0",
		licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
	};
	answer = (u) => (u.host === "commons.wikimedia.org" ? { query: { pages: { 1: { imageinfo: [info] } } } } : undefined);
	// Not in the store: asked, by the file's own name.
	assert.deepEqual(await photoCredit(url), credit);
	assert.equal(sent.at(-1)?.url.includes("titles=File:Jane+&+Co.jpg"), true);
	// Found with the lookup: kept with the photo, nothing more is sent.
	answer = (u) =>
		u.host === "commons.wikimedia.org"
			? { query: { pages: { 1: { imageinfo: [info] } } } }
			: u.pathname.includes("/artist/")
				? photo("Jane_%26_Co.jpg")
				: undefined;
	assert.equal(await pictureOf({ kind: "artist", name: "Credited" }), url);
	const before = sent.length;
	assert.deepEqual(await photoCredit(url), credit);
	assert.equal(sent.length, before);
	assert.equal(await photoCredit("https://i.scdn.co/image/1"), null);
});

test("on a card, only a photographer's name of more than 80 characters is cut", async () => {
	const url = (n: number) => `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/By_${n}.jpg/500px-By_${n}.jpg`;
	answer = (u) => {
		const n = Number(/By[ _+](\d+)/.exec(decodeURIComponent(u.href))?.[1]);
		const extmetadata = { Artist: { value: "x".repeat(n) }, LicenseShortName: { value: "CC0" } };
		return u.host === "commons.wikimedia.org"
			? { query: { pages: { 1: { imageinfo: [{ thumburl: url(n), extmetadata }] } } } }
			: {};
	};
	const real = globalThis.createImageBitmap;
	globalThis.createImageBitmap = (async () => ({})) as unknown as typeof createImageBitmap;
	try {
		await loadPictures([url(80), url(81)]);
	} finally {
		globalThis.createImageBitmap = real;
	}
	const line = (n: number) =>
		photoLine({ title: "", kicker: "", footer: "", rows: [{ rank: 1, name: "A", image: url(n) }] });
	assert.ok(line(80).endsWith(` ${"x".repeat(80)} (CC0)`), line(80));
	assert.ok(line(81).endsWith(` ${"x".repeat(80)}… (CC0)`), line(81));
});

test("a photo on Wikimedia's server for scaled pictures names its author too", async () => {
	const path = "wikipedia/commons/thumb/a/ab/Jane_%26_Co.jpg/500px-Jane_%26_Co.jpg";
	const url = `https://thumb.wikimedia.org/${path}?utm_source=commons.wikimedia.org&utm_campaign=imageinfo`;
	const info = { thumburl: url, extmetadata: { Artist: { value: "Jane" }, LicenseShortName: { value: "CC0" } } };
	answer = (u) =>
		u.host === "commons.wikimedia.org"
			? { query: { pages: { 1: { imageinfo: [info] } } } }
			: u.pathname.includes("/artist/")
				? photo("Jane_%26_Co.jpg")
				: undefined;
	assert.equal(await pictureOf({ kind: "artist", name: "New server" }), url);
	const credit = await photoCredit(url);
	assert.equal(credit?.page, "https://commons.wikimedia.org/wiki/File:Jane_%26_Co.jpg");
	assert.equal(credit?.author, "Jane");
	assert.equal(credit?.license, "CC0");
	assert.equal(await photoCredit(`https://thumb.wikimedia.org.evil.test/${path}`), null);
});

test("names in Hindi, Thai and Japanese keep the signs that make them another name", async () => {
	const key = (name: string) => artKey({ kind: "artist", name });
	for (const [a, b] of [
		["सोनू", "सीना"],
		["ก้อง", "กอง"],
		["ガガ", "カカ"],
	]) {
		assert.notEqual(key(a), key(b), `${a} ${b}`);
		assert.ok(!sameName(a, b), `${a} ${b}`);
	}
	// The same name in another spelling: composed or not, with a joiner, with short vowels.
	for (const [a, b] of [
		["ज़ाकिर", "ज\u093cाकिर"],
		["क्ष", "क्\u200dष"],
		["محمد", "مُحَمَّد"],
		["BEYONCÉ", "Beyonce"],
		["Tiësto", "tiesto"],
	])
		assert.equal(key(a), key(b), `${a} ${b}`);
	// A heart is no letter, with or without its colour sign.
	assert.equal(key("❤\ufe0f"), "artist:❤\ufe0f");
	assert.ok(sameName("❤\ufe0f Band", "❤ Band"));

	answer = (u) =>
		u.pathname.endsWith("/artist")
			? { artists: ["सीना", "सोनू", "กอง", "ก้อง"].map((name) => ({ id: name, name, score: 100 })) }
			: undefined;
	for (const name of ["सोनू", "सीना", "ก้อง", "กอง"])
		assert.equal(await pictureOf({ kind: "artist", name }), `https://wm/${name}`);
	assert.equal(await pictureOf({ kind: "artist", name: "सेना" }), undefined, "no picture rather than a wrong one");
});

test("without an answer, or with the switch off, the photo's page is still named", async () => {
	const url = "https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Off.jpg/500px-Off.jpg";
	const page = { page: "https://commons.wikimedia.org/wiki/File:Off.jpg" };
	answer = () => "abort";
	assert.deepEqual(await photoCredit(url), page);
	setSetting("coverLookup", false);
	const before = sent.length;
	assert.deepEqual(await photoCredit(url), page);
	assert.equal(sent.length, before);
});

test("names from Commons are plain text", () => {
	assert.equal(plainText("<style>a{}</style><b>A</b>, <i>B</i>"), "A, B");
	assert.equal(plainText("&#74;o &#x26; &lt;script&gt;"), "Jo & <script>");
	assert.equal(plainText("<span></span>"), undefined);
	assert.equal(plainText(7), undefined);
});

test("the search says what it found, what doesn't exist and what is open, and asks again on demand", async () => {
	const nobody = { artists: [] };
	const songs: ArtWant[] = [1, 2].map((n) => ({ kind: "track", name: `Song ${n}`, artist: "Band", trackUri: uri(n) }));
	const artist: ArtWant = { kind: "artist", name: "Niemand" };
	answer = (u) => (u.host === "musicbrainz.org" ? nobody : undefined);
	const before = await artStatus();
	await knownArt([...songs, artist]);
	assert.equal((await artStatus()).open, 3);
	await pass(5000);
	const after = await artStatus();
	assert.deepEqual([after.found - before.found, after.missing - before.missing, after.open], [2, 1, 0]);

	// The service knows the artist by now; without a second press nobody asks for a month.
	answer = (u) =>
		u.host !== "musicbrainz.org"
			? undefined
			: u.pathname.endsWith("/artist")
				? { artists: [{ id: "n", name: "Niemand", score: 100 }] }
				: { relations: [{ type: "image", url: { resource: "https://commons.wikimedia.org/wiki/File:N.jpg" } }] };
	sent = [];
	await knownArt([artist]);
	await pass(3000);
	assert.equal(sent.length, 0);
	assert.ok((await searchArtAgain()) >= 1);
	await pass(60_000);
	assert.equal((await knownArt([artist])).get(artKey(artist)), "https://wm/N.jpg");
});

test("names without a picture are forgotten when they may no longer be asked for", async () => {
	const artist: ArtWant = { kind: "artist", name: "Geheim" };
	answer = (u) => (u.host === "musicbrainz.org" ? { artists: [] } : undefined);
	await knownArt([artist]);
	await pass(3000);
	await forgetArtWants();
	sent = [];
	await searchArtAgain();
	await pass(30_000);
	assert.equal(sent.filter((s) => s.url.includes("Geheim")).length, 0);
});
