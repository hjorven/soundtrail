/** Things that share a name: spaces and languages make no second one, ids keep two apart. */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { statsFmProvider } from "../src/shared/providers/statsfm/statsfm-provider";
import type { TopTrack } from "../src/shared/providers/types";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { albumHref, artistHref } from "../src/web/ui/components/cards";
import { itemKey } from "../src/web/ui/data";
import { isSameView, parseAddress } from "../src/web/ui/route";
import { isNamesakes, pickNamed, sameCredit } from "../src/web/ui/same-name";
import { entry, file } from "./helpers";

const DAY = 86_400_000;
const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});
const allTime = () => ({ window: periodWindow("all-time", Date.now()), rank: "streams" as const, limit: 50 });

test("a space around a title, an album or an artist makes no second one, in lists and on every page", async () => {
	await clearPlayEvents();
	const now = Date.now();
	const plays = (n: number, days: number, song: string, artist: string, album: string) =>
		Array.from({ length: n }, (_, i) =>
			entry(now - days * DAY - i * 300_000, song, artist, 200_000, { master_metadata_album_album_name: album }),
		);
	await importFile(file("a.json", [...plays(3, 2, "Echo ", "Ada ", "Hall "), ...plays(6, 9, "Echo", "Ada", "Hall")]));
	const { topTracks, topArtists, topAlbums, summary, artistDetail, trackDetail, albumDetail } = localProvider;
	assert.ok(topTracks && topArtists && topAlbums && summary && artistDetail && trackDetail && albumDetail);
	const lists = [await topTracks(allTime()), await topArtists(allTime()), await topAlbums(allTime())];
	assert.deepEqual(
		lists.map((l) => l.map((x) => [x.name, x.count])),
		[[["Echo", 9]], [["Ada", 9]], [["Hall", 9]]],
	);
	const { uniqueTracks, uniqueArtists } = await summary(allTime());
	assert.deepEqual([uniqueTracks, uniqueArtists], [1, 1]);
	const artist = await artistDetail({ name: "Ada" });
	assert.deepEqual(
		[artist?.tracks, artist?.albums].map((l) => l?.map((x) => [x.name, x.count])),
		[[["Echo", 9]], [["Hall", 9]]],
	);
	const song = await trackDetail({ name: "Echo", artist: "Ada" });
	const album = await albumDetail({ name: "Hall", artist: "Ada" });
	assert.deepEqual([song?.plays, song?.albums?.length, album?.plays, album?.tracks.length], [9, 1, 9, 1]);

	// A period with only one of the spellings: still the same ones, so none of them is "New" there.
	const recent = { ...allTime(), window: { ...allTime().window, start: now - 5 * DAY } };
	const before = [await topTracks(recent), await topArtists(recent), await topAlbums(recent)];
	assert.deepEqual(
		before.map((l) => [itemKey(l[0]), l[0].count]),
		lists.map((l) => [itemKey(l[0]), 3]),
	);
});

test("songs without an artist count once, whichever language they were imported in", async () => {
	await clearPlayEvents();
	const now = Date.now();
	const songs = ["One", "Two", "Three"];
	const rows = (artist: string, days: number) => songs.map((s, i) => entry(now - days * DAY - i * 300_000, s, artist));
	await importFile(file("de.json", rows("Unbekannter Künstler", 9)));
	await importFile(file("en.json", rows("Unknown artist", 2)));
	const { topTracks, topArtists, summary, artistDetail, trackDetail } = localProvider;
	assert.ok(topTracks && topArtists && summary && artistDetail && trackDetail);
	const { plays, uniqueTracks, uniqueArtists } = await summary(allTime());
	assert.deepEqual([plays, uniqueTracks, uniqueArtists], [6, 3, 1]);
	assert.deepEqual((await topTracks(allTime())).map((x) => [x.name, x.count]).sort(), [
		["One", 2],
		["Three", 2],
		["Two", 2],
	]);
	// The name follows the language of the app, not the one of the import.
	const name = process.env.TEST_LANG === "en" ? "Unknown artist" : "Unbekannter Künstler";
	const [artist] = await topArtists(allTime());
	for (const n of ["Unknown artist", "Unbekannter Künstler"]) {
		assert.equal((await artistDetail({ name: n }))?.plays, 6, n);
		assert.equal((await trackDetail({ name: "One", artist: n }))?.plays, 2, n);
		assert.ok(sameCredit(artist.name, n));
	}
	assert.equal(artist.name, name);
	assert.ok(!sameCredit("Ada", "Unknown artist"));
});

test("a link finds its own entry among several of one name, an old one says it can't tell", () => {
	const list = [
		{ id: "statsfm-1", name: "Weezer", rank: 2 },
		{ id: "statsfm-2", name: "Else", rank: 3 },
		{ id: "statsfm-3", name: "Weezer", rank: 4 },
	];
	const pick = (id?: string, of: { id?: string; name: string; rank: number }[] = list) => {
		const { top, namesakes, unsure } = pickNamed(of, id, (x) => x.name === "Weezer");
		return [top?.rank, namesakes.map((x) => x.rank), unsure];
	};
	assert.deepEqual(pick("statsfm-1"), [2, [4], false]);
	assert.deepEqual(pick("statsfm-3"), [4, [2], false]);
	assert.deepEqual(pick(), [2, [4], true], "a link without an id");
	assert.deepEqual(pick("mbid-3"), [2, [4], true], "a link from another source");
	assert.deepEqual(pick("statsfm-9"), [undefined, [2, 4], true], "not in this period: never another one's numbers");
	assert.deepEqual(pick("statsfm-9", [{ name: "Weezer", rank: 1 }]), [1, [], false], "a list without ids");
	const mixed = [{ name: "Weezer", rank: 1 }, ...list];
	assert.deepEqual(pick("statsfm-3", mixed), [4, [1, 2], false], "the id before an entry without one");
	assert.deepEqual(pick(undefined, list.slice(1)), [4, [], false], "only one of that name");
	assert.deepEqual(
		pickNamed(undefined, "statsfm-1", () => true),
		{ top: undefined, namesakes: [], unsure: false },
	);
});

test("without ids the exact credit decides, and a link without an id means the entry without one", () => {
	const lastFm: { id?: string; name: string; artistName: string; rank: number }[] = [
		{ name: "Nebel", artistName: "Edda feat. Kontra", rank: 2 },
		{ name: "Nebel", artistName: "Edda", rank: 3 },
	];
	const open = (artist: string) =>
		pickNamed(
			lastFm,
			undefined,
			(x) => x.artistName.startsWith("Edda"),
			(x) => x.artistName === artist,
		).top?.rank;
	assert.deepEqual([open("Edda"), open("Edda feat. Kontra"), open("Else")], [3, 2, 2]);
	// ListenBrainz: some plays of the album aren't matched to one.
	const mixed: { id?: string; name: string; rank: number }[] = [
		{ id: "mbid-a", name: "Weezer", rank: 2 },
		{ name: "Weezer", rank: 6 },
	];
	const pick = (id?: string) => pickNamed(mixed, id, () => true).top?.rank;
	assert.deepEqual([pick(), pick("mbid-a")], [6, 2]);
	// Their songs: one without an id is on the entry without one.
	assert.deepEqual(
		[isNamesakes(undefined, [mixed[1]], mixed[0]), isNamesakes("mbid-a", [mixed[1]], mixed[0])],
		[true, false],
	);
	assert.deepEqual(
		[isNamesakes("mbid-a", [mixed[0]], mixed[1]), isNamesakes(undefined, [mixed[0]], mixed[1])],
		[true, false],
	);
	assert.equal(isNamesakes(undefined, [lastFm[0]], lastFm[1]), false);
});

test("the address tells two of one name apart; without an id it is as before", () => {
	const link = albumHref("Weezer", "Weezer", "statsfm-3");
	const here = parseAddress(link);
	assert.equal(here.params.get("id"), "statsfm-3");
	assert.ok(isSameView(link, here));
	assert.ok(!isSameView(albumHref("Weezer", "Weezer", "statsfm-1"), here));
	assert.ok(!isSameView(albumHref("Weezer", "Weezer"), here));
	assert.ok(!isSameView(artistHref("Nova", "mbid-a"), parseAddress(artistHref("Nova", "mbid-b"))));
	assert.equal(albumHref("A&B", "C"), "#/album?name=A%26B&artist=C");
	assert.equal(artistHref("A&B"), "#/artist?name=A%26B");
});

const credited = (list: TopTrack[] | undefined) => list?.map((x) => [x.name, x.artistId, x.albumId]);

test("stats.fm names the artist and the album of a song by the ids its lists have", async () => {
	localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "same.name", isPlus: true }));
	const [one, two] = [11, 12].map((id) => ({ id, name: "Weezer", artists: [{ name: "Weezer" }] }));
	const spotify = (c: string) => ({ externalIds: { spotify: [c.repeat(22)] } });
	const items: Record<string, object[]> = {
		albums: [one, two].map((a, i) => ({ streams: 9 - i, playedMs: 9, album: { ...a, ...spotify(`${i}`) } })),
		artists: [21, 22].map((id, i) => ({
			streams: 9 - i,
			playedMs: 9,
			artist: { id, name: "Weezer", ...spotify(`${i}`) },
		})),
		tracks: ["Buddy", "Island"].map((name, i) => ({
			streams: 9 - i,
			playedMs: 9,
			track: { id: i, name, artists: [{ id: 21 + i, name: "Weezer" }], albums: [[one, two][i]] },
		})),
	};
	globalThis.fetch = (async (url: string) =>
		new Response(
			JSON.stringify({ items: items[new URL(url).pathname.split("/").at(-1) ?? ""] ?? [] }),
		)) as typeof fetch;
	const ids = async (list: Promise<{ id?: string }[]> | undefined) => (await list)?.map((x) => x.id);
	assert.deepEqual(await ids(statsFmProvider.topAlbums?.(allTime())), ["statsfm-11", "statsfm-12"]);
	assert.deepEqual(await ids(statsFmProvider.topArtists?.(allTime())), ["statsfm-21", "statsfm-22"]);
	assert.deepEqual(credited(await statsFmProvider.topTracks?.(allTime())), [
		["Buddy", "statsfm-21", "statsfm-11"],
		["Island", "statsfm-22", "statsfm-12"],
	]);
});

test("ListenBrainz: an album has one id, whether its own numbers or the single plays are counted", async () => {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: "samename" }));
	const now = Math.floor(Date.now() / 1000);
	const listens = ["g1", "g1", "g2"].map((group, i) => ({
		listened_at: now - 600 * (i + 1),
		track_metadata: {
			track_name: `Song ${group}`,
			artist_name: "Weezer",
			release_name: "Weezer",
			// Editions have their own Spotify ids; the group is the same.
			additional_info: { spotify_album_id: `${i}`.repeat(22) },
			mbid_mapping: { release_group_mbid: group, artists: [{ artist_mbid: "w", artist_credit_name: "Weezer" }] },
		},
	}));
	globalThis.fetch = (async (url: string) => {
		const { pathname, searchParams } = new URL(url);
		const json = (payload: object) => new Response(JSON.stringify({ payload }));
		if (pathname.endsWith("/listen-count")) return json({ count: 3 });
		if (!pathname.endsWith("/listens")) return new Response(null, { status: 204 });
		const below = Number(searchParams.get("max_ts") ?? now + 1);
		const page = listens.filter((l) => l.listened_at < below);
		return json({ count: page.length, listens: page, oldest_listen_ts: now - 1800 });
	}) as typeof fetch;
	const args = { ...allTime(), window: periodWindow("last-4-weeks", Date.now()) };
	const albums = await listenBrainzProvider.topAlbums?.(args);
	assert.deepEqual(
		albums?.map((x) => [x.id, x.count]),
		[
			["mbid-g1", 2],
			["mbid-g2", 1],
		],
	);
	assert.deepEqual(
		(await listenBrainzProvider.topArtists?.(args))?.map((x) => x.id),
		["mbid-w"],
	);
	assert.deepEqual(credited(await listenBrainzProvider.topTracks?.(args)), [
		["Song g1", "mbid-w", "mbid-g1"],
		["Song g2", "mbid-w", "mbid-g2"],
	]);
});
