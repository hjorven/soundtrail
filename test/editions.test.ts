/** A backup of the desktop app with two editions of an album, or two artists of one name: one number everywhere. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { putArtistRecords } from "../src/shared/storage/artists";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { hasGenre } from "../src/web/ui/components/genre-artists";
import { itemKey } from "../src/web/ui/data";
import { pickNamed } from "../src/web/ui/same-name";
import { entry, file } from "./helpers";

const DAY = 86_400_000;
const NOW = Date.now();
const id = (kind: string, c: string) => `spotify:${kind}:${c.repeat(22)}`;
const { topAlbums, topArtists, topGenres, topTracks, albumDetail, artistDetail, genreDetail, summary } = localProvider;
assert.ok(topAlbums && topArtists && topGenres && topTracks && albumDetail && artistDetail && genreDetail && summary);

/** `n` plays of 200 s, one every hour, the first one `days` ago. */
const plays = (n: number, days: number, artist: string, artistId: string, album: string, albumId: string) =>
	Array.from({ length: n }, (_, i) => ({
		trackUri: id("track", albumId),
		trackName: `Song ${albumId}`,
		artistName: artist,
		artistUri: id("artist", artistId),
		albumName: album,
		albumUri: id("album", albumId),
		durationMs: 200_000,
		playedMs: 200_000,
		startedAt: NOW - days * DAY + i * 3_600_000,
		endedAt: NOW - days * DAY + i * 3_600_000 + 200_000,
		type: "play",
	}));
const backup = (events: object[]) => file("desktop.json", { format: "listening-stats", version: 3, events });
const args = (id: "all-time" | "last-4-weeks" = "all-time") => ({
	window: periodWindow(id, NOW),
	rank: "streams" as const,
	limit: 50,
});

beforeEach(clearPlayEvents);

test("two editions with 80 and 30 plays are one album with 110, in the list, its rank and its page", async () => {
	await importFile(
		backup([
			...plays(80, 200, "Weezer", "w", "Weezer", "b"),
			...plays(30, 100, "Weezer", "w", "Weezer", "g"),
			...plays(90, 300, "Else", "e", "Other", "o"),
		]),
	);
	// Spotify's export has no ids for albums; its plays belong to the same one.
	await importFile(
		file(
			"a.json",
			[1, 2, 3, 4, 5].map((h) =>
				entry(NOW - 20 * DAY + h * 3_600_000, "Island", "Weezer", 200_000, {
					master_metadata_album_album_name: "Weezer",
				}),
			),
		),
	);
	const albums = await topAlbums(args());
	assert.deepEqual(
		albums.map((x) => [x.rank, x.name, x.count, (x.durationMs ?? 0) / 200_000]),
		[
			[1, "Weezer", 115, 115],
			[2, "Other", 90, 90],
		],
	);
	assert.equal((await albumDetail({ name: "Weezer", artist: "Weezer" }))?.plays, 115);
	assert.equal(albums[0].uri, id("album", "b"));
	// A period with only the export's plays: the same entry, so it isn't "New" there.
	const [recent] = await topAlbums(args("last-4-weeks"));
	assert.deepEqual([itemKey(recent), recent.count], [itemKey(albums[0]), 5]);
});

test("the export's plays came first: the album still gets the id of its real edition", async () => {
	await importFile(
		file("a.json", [
			entry(NOW - 300 * DAY, "Island", "Weezer", 200_000, { master_metadata_album_album_name: "Weezer" }),
		]),
	);
	await importFile(backup(plays(3, 100, "Weezer", "w", "Weezer", "g")));
	assert.deepEqual(
		(await topAlbums(args())).map((x) => [x.uri, x.count]),
		[[id("album", "g"), 4]],
	);
});

test("an old link with an id opens the album, and nothing is said about a second one", async () => {
	await importFile(
		backup([...plays(80, 200, "Weezer", "w", "Weezer", "b"), ...plays(30, 100, "Weezer", "w", "Weezer", "g")]),
	);
	const albums = (await topAlbums(args())) as { id?: string; name: string; count?: number }[];
	for (const link of [undefined, "statsfm-12", "mbid-g1", id("album", "g")]) {
		const { top, namesakes, unsure } = pickNamed(albums, link, (x) => x.name === "Weezer");
		assert.deepEqual([top?.count, namesakes.length, unsure], [110, 0, false], link);
	}
});

test("two artists of one name with 70 and 20 plays are one with 90, and the genres say the same", async () => {
	await importFile(
		backup([
			...plays(70, 200, "Nova", "n", "First", "f"),
			...plays(20, 10, "Nova", "m", "Second", "s"),
			...plays(30, 300, "Ada", "a", "Third", "t"),
		]),
	);
	const record = (c: string, name: string, genres: string[]) => ({
		uri: id("artist", c),
		name,
		genres,
		imageUrl: null,
		updatedAt: NOW,
	});
	await putArtistRecords([record("n", "Nova", ["rock"]), record("m", "Nova", ["jazz"]), record("a", "Ada", ["folk"])]);
	assert.deepEqual(
		(await topArtists(args())).map((x) => [x.rank, x.name, x.count]),
		[
			[1, "Nova", 90],
			[2, "Ada", 30],
		],
	);
	assert.equal((await artistDetail({ name: "Nova" }))?.plays, 90);
	assert.equal((await summary(args())).uniqueArtists, 2);
	// Heard 200 days ago for the first time, so not new in the last four weeks.
	assert.equal((await summary(args("last-4-weeks"))).newArtists, 0);

	for (const [period, plays] of [
		["all-time", 90],
		["last-4-weeks", 20],
	] as const) {
		const a = args(period);
		assert.equal((await topGenres(a)).find((g) => g.name === "rock")?.count, plays, period);
		assert.equal(
			(await topTracks({ ...a, genre: "rock" })).reduce((sum, x) => sum + (x.count ?? 0), 0),
			plays,
			period,
		);
		assert.deepEqual(
			(await topArtists(a)).filter(hasGenre("rock")).map((x) => x.count),
			[plays],
			period,
		);
		assert.equal(
			(await topGenres(a)).some((g) => g.name === "jazz"),
			false,
			period,
		);
	}
	assert.equal(
		(await genreDetail({ name: "rock" }))?.months.reduce((sum, m) => sum + m.count, 0),
		90,
	);
});
