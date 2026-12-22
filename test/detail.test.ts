import assert from "node:assert/strict";
import { test } from "node:test";
import { readAlbum } from "../src/shared/providers/local/album-detail";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { readTrack } from "../src/shared/providers/local/track-detail";
import { periodWindow } from "../src/shared/providers/periods";
import { setSetting } from "../src/shared/settings/registry";
import type { PlayEvent } from "../src/shared/types/play-event";
import { playsIn } from "../src/web/ui/artist-core";
import { isSameView, parseAddress, shareLink } from "../src/web/ui/route";
import allExpected from "./expected-detail.json";

const NOW = Date.UTC(2026, 11, 22, 18);
const rows: PlayEvent[] = [];
for (let i = 0, t = Date.UTC(2024, 2, 1); t <= NOW; i++, t += (7 * 60 + 13) * 60_000) {
	const late = Math.floor(i / 9) % 2 === 1;
	const ms = (100 + (i % 60)) * 1000;
	const artistName = (i % 5) % 2 ? "Odd" : "Even";
	rows.push({
		trackUri: `spotify:track:${artistName}${late ? "Late" : "Early"}${i % 9}`,
		trackName: `Song ${i % 9}`,
		artistName,
		artistUri: "",
		albumName: late ? "Late Album" : "Early Album",
		albumUri: "",
		durationMs: ms,
		playedMs: ms,
		startedAt: t,
		endedAt: t + ms,
		type: i % 11 ? "play" : "skip",
	});
}
const store: HistoryStore = {
	lastWriteAt: () => 1,
	forEachPlayEventChunk: async (start, end, onChunk) =>
		onChunk(rows.filter((e) => e.startedAt >= start && e.startedAt < end)),
	recentPlayEvents: async (limit) => rows.slice(-limit).reverse(),
	countTrackPlays: async () => 0,
	allArtistRecords: async () => new Map(),
};
const provider = makeHistoryProvider(store, "local", "Test");
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const expected = Object.entries(allExpected).find(
	([z]) => z === zone || (z === "Asia/Kolkata" && zone === "Asia/Calcutta"),
)?.[1];

test("a song's page: both releases together, in every period as counted by hand and as in the list", async () => {
	assert.ok(expected, zone);
	const d = await readTrack(store.forEachPlayEventChunk, { name: "song 4", artist: " EVEN " }, NOW);
	assert.ok(d?.days);
	assert.deepEqual([d.name, d.artistName, d.skips], ["Song 4", "Even", expected.skips]);
	assert.deepEqual([d.firstPlayAt, d.lastPlayAt], [expected.song.first, expected.song.last]);
	assert.deepEqual(d.hours, expected.song.hours);
	assert.deepEqual(
		d.months.filter((m) => m.count > 0).map((m) => [m.key, m.count]),
		expected.song.months,
	);
	assert.deepEqual(d.albums?.map((a) => a.name).sort(), ["Early Album", "Late Album"]);
	for (const [id, [count, durationMs]] of Object.entries(expected.song.periods)) {
		const window = periodWindow(id as "today", NOW);
		assert.deepEqual(playsIn(d.days, window), { count, durationMs }, id);
		const list = await provider.topTracks?.({ window, rank: "streams", limit: 50 });
		const row = list?.find((x) => x.name === "Song 4" && x.artistName === "Even");
		assert.deepEqual([row?.count ?? 0, row?.durationMs ?? 0], [count, durationMs], `${id}, list`);
		if (id === "all-time") assert.deepEqual([row?.uri, row?.albumName], [d.uri, d.albumName]);
	}
	const onArtist = await provider.artistDetail?.({ name: "Even" });
	assert.equal(onArtist?.tracks.find((x) => x.name === "Song 4")?.count, d.plays);
});

test("an album's page: only this artist's album of that name, with every song heard on it", async () => {
	assert.ok(expected, zone);
	const d = await readAlbum(store.forEachPlayEventChunk, { name: "late album", artist: "even" }, NOW);
	assert.ok(d?.days);
	assert.deepEqual([d.firstPlayAt, d.lastPlayAt], [expected.album.first, expected.album.last]);
	assert.deepEqual(d.tracks.map((x) => [x.name, x.count]).sort(), expected.songs);
	assert.ok(d.tracks.every((x, i) => i === 0 || x.count <= d.tracks[i - 1].count));
	for (const [id, [count, durationMs]] of Object.entries(expected.album.periods)) {
		const window = periodWindow(id as "today", NOW);
		assert.deepEqual(playsIn(d.days, window), { count, durationMs }, id);
		const list = await provider.topAlbums?.({ window, rank: "streams", limit: 50 });
		const row = list?.find((x) => x.name === "Late Album" && x.artistName === "Even");
		assert.deepEqual([row?.count ?? 0, row?.durationMs ?? 0], [count, durationMs], `${id}, list`);
	}
	const onArtist = await provider.artistDetail?.({ name: "Even" });
	assert.equal(onArtist?.albums?.find((x) => x.name === "Late Album")?.count, d.plays);
});

test("private sessions left out: they aren't counted, but the data still reaches to them", async () => {
	const DAY = 86_400_000;
	const now = Date.now();
	const row = (ago: number, more: Partial<PlayEvent> = {}): PlayEvent => ({
		...rows[1],
		trackName: "One",
		artistName: "A",
		albumName: "Record",
		type: "play",
		startedAt: now - ago * DAY,
		...more,
	});
	const all = [row(50, { incognito: true }), row(40), row(12), row(0.1, { incognito: true })];
	const { artistDetail, trackDetail, albumDetail } = makeHistoryProvider(
		{ ...store, forEachPlayEventChunk: async (_from, _to, onChunk) => onChunk(all) },
		"local",
		"Test",
	);
	setSetting("countPrivate", false);
	try {
		for (const d of [
			await artistDetail?.({ name: "A" }),
			await trackDetail?.({ name: "One", artist: "A" }),
			await albumDetail?.({ name: "Record", artist: "A" }),
		]) {
			assert.equal(d?.plays, 2);
			assert.equal(d.dataUntil, undefined, "the history reaches to today");
			assert.equal(d.dataFrom, now - 50 * DAY);
			assert.equal(d.lastPlayAt, now - 12 * DAY);
		}
	} finally {
		setSetting("countPrivate", true);
	}
});

test("songs and albums nobody played have no page of numbers", async () => {
	const read = store.forEachPlayEventChunk;
	assert.equal(await readTrack(read, { name: "Song 4", artist: "Nobody" }), null);
	assert.equal(await readAlbum(read, { name: "", artist: "Even" }), null);
	assert.equal(await provider.trackDetail?.({ name: "Song 99", artist: "Even" }), null);
});

test("links to songs and albums: any character survives, the same title by someone else is another page", () => {
	const name = "50% & more? #1 / „Größe“ + 🎧=";
	const link = `#/track?name=${encodeURIComponent(name)}&artist=${encodeURIComponent("AC/DC & Co.")}`;
	const at = parseAddress(link);
	assert.deepEqual([at.page, at.params.get("name"), at.params.get("artist")], ["track", name, "AC/DC & Co."]);
	assert.ok(isSameView(link, at));
	assert.ok(!isSameView(`#/track?name=${encodeURIComponent(name)}&artist=Else`, at));
	assert.equal(shareLink("track"), "#/share?what=tracks");
	assert.equal(shareLink("album"), "#/share?what=albums");
});
