/** Plays from private sessions: they count until they are left out, then nothing on a page knows them. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { enrichArtists, lookupCoverage } from "../src/shared/enrichment/artists";
import { englishLocale } from "../src/shared/i18n/i18n";
import { buildJsonExport } from "../src/shared/io/export";
import { importFile } from "../src/shared/io/import";
import { historyFacts } from "../src/shared/providers/local/history-facts";
import { importSummary } from "../src/shared/providers/local/import-summary";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { newestPlayAt } from "../src/shared/providers/local/newest-play";
import { markPrivatePlays } from "../src/shared/providers/local/private-plays";
import { periodWindow } from "../src/shared/providers/periods";
import { browserLocale, clockOf, setSetting, weekStartOf } from "../src/shared/settings/registry";
import { bulkAddPlayEvents, clearPlayEvents, recentPlayEvents } from "../src/shared/storage/play-events";
import { clearImported } from "../src/shared/storage/wipe";
import type { PlayEvent } from "../src/shared/types/play-event";
import { serviceOf } from "../src/web/ui/sources/requests";
import { at, entry, file } from "./helpers";

const secret = { incognito_mode: true, master_metadata_album_album_name: "Geheimalbum" };
/** 5 open plays of "Offen" from 08:00 on, 3 private ones of "Geheim" in the night after, and "Mix" with 1 of each. */
const history = [
	...Array.from({ length: 5 }, (_, i) => entry(at(2024, 3, 4 + i, 8), `Tag${i}`, "Offen")),
	...Array.from({ length: 3 }, (_, i) => entry(at(2024, 3, 12, 2, i * 5), `Nacht${i}`, "Geheim", 180_000, secret)),
	entry(at(2024, 3, 11, 8), "Beides", "Mix"),
	entry(at(2024, 3, 12, 3), "Beides", "Mix", 200_000, { incognito_mode: true }),
];
const all = { window: periodWindow("all-time", at(2024, 4, 1)), rank: "streams" as const, limit: 50 };

const BOTH = history[9].spotify_track_uri as string;

/** What every question a page can ask is answered with. */
async function everyAnswer() {
	const p = localProvider;
	return {
		summary: await p.summary?.(all),
		tracks: await p.topTracks?.(all),
		artists: await p.topArtists?.(all),
		albums: await p.topAlbums?.(all),
		genres: await p.topGenres?.(all),
		recent: await p.recent?.({ limit: 50 }),
		hourly: await p.hourly?.(all),
		weekday: await p.weekday?.(all),
		daily: await p.daily?.({ days: Math.ceil((Date.now() - at(2024, 3, 1)) / 86_400_000) }),
		monthly: await p.monthly?.({ window: all.window }),
		habits: await p.habits?.(all),
		dots: await p.playDots?.({ ...all, limit: 100 }),
		timeline: await p.timeline?.({}),
		artist: await p.artistDetail?.({ name: "Geheim" }),
		mix: await p.artistDetail?.({ name: "Mix" }),
		track: await p.trackDetail?.({ name: "Nacht0", artist: "Geheim" }),
		album: await p.albumDetail?.({ name: "Geheimalbum", artist: "Geheim" }),
		mixTrack: await p.trackDetail?.({ name: "Beides", artist: "Mix" }),
		genre: await p.genreDetail?.({ name: "geheim" }),
		both: await p.playCount?.({ track: { uri: BOTH, name: "Beides", artistName: "Mix" } }),
	};
}

beforeEach(async () => {
	await clearImported();
	setSetting("countPrivate", true);
	setSetting("genresViaStatsFm", true);
});

test("private sessions count like any other play until they are left out", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", history));
	const a = await everyAnswer();
	assert.equal(a.summary?.plays, 10);
	assert.equal(a.summary?.privatePlays, 4);
	assert.equal(a.tracks?.length, 9);
	assert.equal(a.artist?.plays, 3);
	assert.equal(a.dots?.plays, 10);
	assert.equal(a.mix?.plays, 2);
	assert.equal(a.track?.plays, 1);
	assert.equal(a.album?.plays, 3);
	assert.equal(a.mixTrack?.plays, 2);
	assert.equal(a.both, 2);
	assert.equal((await historyFacts()).privatePlays, 4);
});

test("left out: no list, number, hour, day, song, album or artist page has them, and they come back", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", history));
	const before = await everyAnswer();
	setSetting("countPrivate", false);
	const a = await everyAnswer();
	assert.doesNotMatch(JSON.stringify({ ...a, artist: null }), /Geheim|Nacht/);
	assert.equal(a.artist, null);
	assert.equal(a.track, null);
	assert.equal(a.album, null);
	assert.equal(a.summary?.plays, 6);
	assert.equal(a.summary?.durationMs, 6 * 200_000);
	assert.equal(
		a.timeline?.days.reduce((sum, d) => sum + d.count, 0),
		6,
	);
	assert.equal(a.summary?.uniqueArtists, 2);
	assert.equal(a.summary?.activeDays, 6);
	assert.equal(a.summary?.privatePlays, 4);
	assert.deepEqual(
		a.artists?.map((x) => [x.name, x.count]),
		[
			["Offen", 5],
			["Mix", 1],
		],
	);
	assert.equal(a.mix?.plays, 1);
	assert.equal(a.mixTrack?.plays, 1);
	assert.equal(a.both, 1);
	assert.equal(a.recent?.length, 6);
	assert.equal(a.recent?.[0].playedAt, at(2024, 3, 11, 8));
	assert.deepEqual(
		a.hourly?.counts,
		Array.from({ length: 24 }, (_, h) => (h === 8 ? 6 : 0)),
	);
	assert.equal(
		a.daily?.reduce((n, d) => n + (d.count ?? 0), 0),
		6,
	);
	assert.equal(a.dots?.plays, 6);
	assert.deepEqual(a.dots?.artists, ["Offen", "Mix"]);
	assert.equal(await newestPlayAt(), at(2024, 3, 11, 8));
	assert.equal((await importSummary(10)).plays, 6);
	setSetting("countPrivate", true);
	assert.deepEqual(await everyAnswer(), before);
});

test("left out: their artists aren't looked up, the backup still holds them", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", history));
	setSetting("countPrivate", false);
	const asked: string[] = [];
	await enrichArtists(
		undefined,
		async () => [],
		async (uri, name) => {
			asked.push(name);
			return { uri, name, genres: ["pop"], imageUrl: null, updatedAt: Date.now() };
		},
		{ gapMs: 0 },
	);
	assert.deepEqual(asked.sort(), ["Mix", "Offen"]);
	assert.deepEqual(await lookupCoverage(), { done: 2, total: 2 });
	assert.match(JSON.stringify(await buildJsonExport()), /Geheim/);
});

test("the newest plays are found behind a long private session", async () => {
	const night = Array.from({ length: 60 }, (_, i) =>
		entry(at(2024, 5, 1, 1) + i * 300_000, `Nacht${i}`, "Geheim", 180_000, secret),
	);
	await importFile(file("Streaming_History_Audio_2024.json", [...history, ...night]));
	setSetting("countPrivate", false);
	assert.deepEqual(
		(await localProvider.recent?.({ limit: 3 }))?.map((r) => r.name),
		["Beides", "Tag4", "Tag3"],
	);
});

/** The stored plays as versions before 12/2026 wrote them. */
async function forgetMarks() {
	const old = (await recentPlayEvents(1000)).map(({ id: _id, incognito: _incognito, ...e }) => e as PlayEvent);
	await clearPlayEvents();
	await bulkAddPlayEvents(old);
	assert.equal((await historyFacts()).privatePlays, 0);
}

test("plays imported before 12/2026 learn from the data trail that they were private, once", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", history));
	await forgetMarks();
	assert.equal(await markPrivatePlays(), 4);
	assert.equal((await historyFacts()).privatePlays, 4);
	assert.equal(await markPrivatePlays(), 0);
	setSetting("countPrivate", false);
	assert.equal((await localProvider.summary?.(all))?.plays, 6);
});

test("importing the same file again marks the plays that are already here", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", history));
	await forgetMarks();
	const r = await importFile(file("Streaming_History_Audio_2024.json", history));
	assert.equal(r.imported, 0);
	assert.equal(await markPrivatePlays(true), 4);
	assert.equal((await localProvider.summary?.(all))?.plays, 10);
	assert.equal((await historyFacts()).privatePlays, 4);
});

test("region: clock, week and English follow the browser, without a region nothing is guessed", () => {
	const clock = (tag: string) => clockOf(browserLocale(tag));
	assert.deepEqual([clock("en-US"), clock("en-GB"), clock("de-DE"), clock("en")], [false, true, true, undefined]);
	const week = (tag: string) => weekStartOf(browserLocale(tag));
	assert.deepEqual(
		[week("en-US"), week("en-GB"), week("de-AT"), week("en")],
		["sunday", "monday", "monday", undefined],
	);
	assert.equal(englishLocale(["de-DE", "en-gb", "en-US"]), "en-GB");
	assert.equal(englishLocale(["de-DE", "en"]), "en");
	assert.equal(englishLocale([]), "en");
});

test("every address belongs to the service it is counted for", () => {
	const own = "soundtrail.test";
	const of = (url: string) => serviceOf(url, own);
	assert.equal(of("https://soundtrail.test/assets/app.js"), null);
	assert.equal(of("blob:https://soundtrail.test/1"), null);
	assert.equal(of("https://open.spotify.com/oembed?url=x"), "spotify");
	assert.equal(of("https://i.scdn.co/image/1"), "pictures");
	assert.equal(of("https://musicbrainz.org/ws/2/artist"), "musicbrainz");
	assert.equal(of("https://coverartarchive.org/release-group/1"), "musicbrainz");
	assert.equal(of("https://coverartarchive.org/release/1/2-500.jpg"), "pictures");
	assert.equal(of("https://commons.wikimedia.org/w/api.php"), "wikimedia");
	assert.equal(of("https://api.stats.fm/api/v1/search"), "statsfm");
});
