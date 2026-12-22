/** A genre's page: its months, songs and artists against expected-genre-detail.json (counted in Python). */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { genreDetailOf, readMonths } from "../src/shared/providers/local/genre-detail";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { yearWindow } from "../src/shared/providers/periods";
import type { TopArtist } from "../src/shared/providers/types";
import { setSetting } from "../src/shared/settings/registry";
import type { ArtistRecord, PlayEvent } from "../src/shared/types/play-event";
import { hasGenre, relatedGenres } from "../src/web/ui/components/genre-artists";
import allExpected from "./expected-genre-detail.json";

const NOW = Date.UTC(2026, 11, 22, 18);
const GENRES: Record<string, string[]> = {
	Both: ["indie", "pop"],
	Indie: ["indie", "indie"],
	Late: ["late"],
	None: [],
	Pop: ["pop"],
};
const names = Object.keys(GENRES);
const standIn = (name: string) => `listening-stats:artist:${name}`;

const rows: PlayEvent[] = [];
for (let i = 0, t = Date.UTC(2024, 2, 1); t <= NOW; i++, t += (5 * 60 + 47) * 60_000) {
	const picked = names[(i * i + Math.floor(i / 7)) % 5];
	const artistName = picked === "Late" && i < 1000 ? "None" : picked;
	const ms = (90 + (i % 50)) * 1000;
	rows.push({
		trackUri: `spotify:track:${artistName}${i % 4}`,
		trackName: `Song ${i % 4}`,
		artistName,
		artistUri: standIn(artistName),
		albumName: "",
		albumUri: "",
		durationMs: ms,
		playedMs: ms,
		startedAt: t,
		endedAt: t + ms,
		type: i % 13 ? "play" : "skip",
		...(i % 7 === 0 && { incognito: true }),
	});
}
const records = new Map(names.map((n) => [standIn(n), { genres: GENRES[n] } as ArtistRecord]));
const storeOf = (events: PlayEvent[], known = records): HistoryStore => ({
	lastWriteAt: () => 1,
	forEachPlayEventChunk: async (start, end, onChunk) => {
		const inside = events.filter((e) => e.startedAt >= start && e.startedAt < end);
		// In pieces, as the database hands them out.
		for (let i = 0; i < inside.length; i += 500) await onChunk(inside.slice(i, i + 500));
	},
	recentPlayEvents: async (limit) => events.slice(-limit).reverse(),
	countTrackPlays: async () => 0,
	allArtistRecords: async () => known,
});
const store = storeOf(rows);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const expected = Object.entries(allExpected).find(
	([z]) => z === zone || (z === "Asia/Kolkata" && zone === "Asia/Calcutta"),
)?.[1];

beforeEach(() => setSetting("countPrivate", true));

for (const [which, count] of [
	["all", true],
	["open", false],
] as const) {
	test(`the months of a genre, and all plays beside them, private sessions ${count ? "counted" : "left out"}`, async () => {
		assert.ok(expected, zone);
		setSetting("countPrivate", count);
		const all = await readMonths(store.forEachPlayEventChunk);
		for (const [genre, want] of Object.entries(expected)) {
			const d = genreDetailOf(all, records, genre, NOW);
			assert.deepEqual([d?.firstPlayAt, d?.lastPlayAt], [want[which].first, want[which].last], genre);
			assert.deepEqual(
				d?.months.map((m) => [m.key, m.count, m.of]),
				want[which].months,
				genre,
			);
		}
	});

	test(`songs and artists of a genre in one year, private sessions ${count ? "counted" : "left out"}`, async () => {
		assert.ok(expected, zone);
		setSetting("countPrivate", count);
		const provider = makeHistoryProvider(store, "local", "Test");
		const window = yearWindow(2025, NOW);
		for (const [genre, { [which]: want }] of Object.entries(expected)) {
			const songs = await provider.topTracks?.({ window, rank: "streams", limit: 100, genre });
			const of = (pick: (x: NonNullable<typeof songs>[number]) => number | undefined) =>
				Object.fromEntries((songs ?? []).map((x) => [`${x.name} - ${x.artistName}`, pick(x)]));
			assert.deepEqual(
				of((x) => x.count),
				want.songs2025,
				genre,
			);
			assert.deepEqual(
				of((x) => (x.durationMs ?? 0) / 1000),
				want.seconds2025,
				genre,
			);
			assert.deepEqual(
				songs?.map((x) => x.rank),
				songs?.map((_, i) => i + 1),
			);
			const artists = (await provider.topArtists?.({ window, rank: "streams", limit: 100 }))?.filter(hasGenre(genre));
			assert.deepEqual(Object.fromEntries((artists ?? []).map((a) => [a.name, a.count])), want.artists2025, genre);
			// The number on the page is the sum of what is listed under it.
			const tile = (await provider.topGenres?.({ window, rank: "streams", limit: 100 }))?.find((g) => g.name === genre);
			assert.equal(
				tile?.count,
				Object.values(want.artists2025).reduce((a, b) => a + b, 0),
			);
			assert.equal(
				tile?.count,
				songs?.reduce((sum, x) => sum + (x.count ?? 0), 0),
			);
		}
	});
}

test("no genre by that name is no page of zeros", async () => {
	const provider = makeHistoryProvider(store, "local", "Test");
	assert.equal(await provider.genreDetail?.({ name: "metal" }), null);
	assert.equal(await makeHistoryProvider(storeOf([]), "local", "Test").genreDetail?.({ name: "indie" }), null);
});

test("genres that are looked up later count without a new import", async () => {
	const known = new Map<string, ArtistRecord>();
	const provider = makeHistoryProvider(storeOf(rows, known), "local", "Test");
	assert.equal(await provider.genreDetail?.({ name: "indie" }), null);
	for (const [uri, r] of records) known.set(uri, r);
	assert.ok(await provider.genreDetail?.({ name: "indie" }));
});

test("imported plays join the artist with a Spotify id of the same name", async () => {
	const real = "spotify:artist:both";
	const some = rows.slice(0, 200).filter((e) => e.artistName === "Both" && e.type === "play");
	const mixed = some.map((e, i) => (i % 2 ? { ...e, artistUri: real } : e));
	const known = new Map([[real, { genres: ["indie"] } as ArtistRecord]]);
	const provider = makeHistoryProvider(storeOf(mixed, known), "local", "Test");
	const d = await provider.genreDetail?.({ name: "indie" });
	assert.equal(
		d?.months.reduce((sum, m) => sum + m.count, 0),
		some.length,
	);
	const songs = await provider.topTracks?.({
		window: yearWindow(2024, NOW),
		rank: "streams",
		limit: 9,
		genre: "indie",
	});
	assert.equal(
		songs?.reduce((sum, x) => sum + (x.count ?? 0), 0),
		some.length,
	);
});

test("an export that ended says so, and has no months after its end", async () => {
	const old = rows.filter((e) => e.startedAt < Date.UTC(2025, 5, 15));
	const d = genreDetailOf(await readMonths(storeOf(old).forEachPlayEventChunk), records, "indie", NOW);
	assert.equal(d?.dataUntil, old[old.length - 1].startedAt);
	assert.equal(d?.months.at(-1)?.key, "2025-06");
});

test("what a genre goes together with: parts of its own plays or time", () => {
	const artist = (name: string, count: number, minutes: number, genres?: string[]): TopArtist => ({
		rank: 1,
		uri: name,
		name,
		count,
		durationMs: minutes * 60_000,
		genres,
	});
	const list = [
		artist("a", 60, 10, ["indie", "pop", "pop"]),
		artist("b", 30, 30, ["indie", "folk"]),
		artist("c", 10, 60, ["indie"]),
	];
	const of = (byTime: boolean) => relatedGenres(list, "indie", byTime).map((g) => [g.name, g.share]);
	assert.deepEqual(of(false), [
		["pop", 0.6],
		["folk", 0.3],
	]);
	assert.deepEqual(of(true), [
		["folk", 0.3],
		["pop", 0.1],
	]);
	assert.deepEqual(relatedGenres([], "indie", false), []);
});
