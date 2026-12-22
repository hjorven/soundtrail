import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { enrichArtists, lookupCoverage, lookupState, stopLookup } from "../src/shared/enrichment/artists";
import { HttpError } from "../src/shared/net/http";
import { setSetting } from "../src/shared/settings/registry";
import { allArtistRecords } from "../src/shared/storage/artists";
import { bulkAddPlayEvents, clearPlayEvents } from "../src/shared/storage/play-events";
import { ARTISTS, getV2Db } from "../src/shared/storage/v2-db";
import type { ArtistRecord, PlayEvent } from "../src/shared/types/play-event";
import { at } from "./helpers";

const uriOf = (artist: string) => `listening-stats:artist:${artist}`;
const play = (artist: string, startedAt: number, type: "play" | "skip" = "play"): PlayEvent => ({
	trackUri: `spotify:track:${artist}`,
	trackName: "Song",
	artistName: artist,
	artistUri: uriOf(artist),
	albumName: "Album",
	albumUri: "",
	durationMs: 200_000,
	playedMs: 200_000,
	startedAt,
	endedAt: startedAt + 200_000,
	type,
});
/** `n` plays of one artist, a minute apart. */
const plays = (artist: string, n: number, from = at(2024, 5, 1)) =>
	Array.from({ length: n }, (_, i) => play(artist, from + i * 60_000));

const answer = (uri: string, name: string, genres = ["pop"]): ArtistRecord => ({
	uri,
	name,
	genres,
	imageUrl: null,
	updatedAt: Date.now(),
});
type Ask = (uri: string, name: string, signal?: AbortSignal) => Promise<ArtistRecord>;
const noSpotify = async () => [];
const run = (ask: Ask, opts: Parameters<typeof enrichArtists>[3] = {}) =>
	enrichArtists(undefined, noSpotify, ask, { gapMs: 0, ...opts });

beforeEach(async () => {
	await clearPlayEvents();
	const tx = (await getV2Db()).transaction(ARTISTS, "readwrite");
	tx.objectStore(ARTISTS).clear();
	await new Promise((done) => {
		tx.oncomplete = done;
	});
	setSetting("genresViaStatsFm", true);
});

test("genre lookup: all 200 artists, most played first, whatever their age", async () => {
	// Artist 0 is the oldest with 1 play, artist 199 the newest with 200.
	const names = Array.from({ length: 200 }, (_, i) => `a${i}`);
	await bulkAddPlayEvents(names.flatMap((n, i) => plays(n, i + 1, at(2020, 1, 1) + i * 86_400_000)));
	const asked: string[] = [];
	const found = await run(async (uri, name) => {
		asked.push(name);
		return answer(uri, name);
	});
	assert.deepEqual(asked, [...names].reverse());
	assert.equal(found, 200);
	assert.deepEqual(await lookupCoverage(), { done: 200, total: 200 });
	const { running, done, total, outcome } = lookupState();
	assert.deepEqual({ running, done, total, outcome }, { running: false, done: 200, total: 200, outcome: "done" });
});

test("genre lookup: the chosen period goes first, skipped artists are not sent", async () => {
	await bulkAddPlayEvents([
		...plays("old favourite", 9, at(2022, 1, 1)),
		...plays("new", 2, at(2024, 5, 1)),
		...plays("newer", 3, at(2024, 5, 2)),
		play("only skipped", at(2024, 5, 3), "skip"),
	]);
	const asked: string[] = [];
	await run(
		async (uri, name) => {
			asked.push(name);
			return answer(uri, name);
		},
		{ period: { start: at(2024, 5, 1), end: at(2024, 6, 1) } },
	);
	assert.deepEqual(asked, ["newer", "new", "old favourite"]);
});

test("genre lookup: only artists with genres count as found, all count as looked up", async () => {
	await bulkAddPlayEvents(["a", "b", "c"].flatMap((n) => plays(n, 1)));
	assert.equal(await run(async (uri, name) => answer(uri, name, name === "a" ? ["pop"] : [])), 1);
	assert.deepEqual(await lookupCoverage(), { done: 3, total: 3 });
	let again = 0;
	await run(async (uri, name) => {
		again++;
		return answer(uri, name);
	});
	assert.equal(again, 0);
});

test("genre lookup: no name leaves after the setting is turned off", async () => {
	await bulkAddPlayEvents(Array.from({ length: 40 }, (_, i) => plays(`a${i}`, 1)).flat());
	const asked: string[] = [];
	let cancelled = 0;
	await run(async (uri, name, signal) => {
		asked.push(name);
		if (asked.length === 12) setSetting("genresViaStatsFm", false);
		await new Promise((r) => setTimeout(r, 1));
		if (signal?.aborted) cancelled++;
		return answer(uri, name);
	});
	assert.equal(asked.length, 12);
	assert.equal(cancelled, 6);
	assert.equal(lookupState().outcome, "stopped");
	assert.deepEqual(await lookupCoverage(), { done: 6, total: 40 });
});

test("genre lookup: on, off, on asks for every artist once more at most, never two runs at a time", async () => {
	await bulkAddPlayEvents(Array.from({ length: 40 }, (_, i) => plays(`a${i}`, 1)).flat());
	let open = 0;
	let most = 0;
	const saved: string[] = [];
	const ask: Ask = async (uri, name) => {
		most = Math.max(most, ++open);
		await new Promise((r) => setTimeout(r, 2));
		open--;
		saved.push(name);
		return answer(uri, name);
	};
	const first = run(ask);
	const joined = run(ask);
	await new Promise((r) => setTimeout(r, 10));
	setSetting("genresViaStatsFm", false);
	setSetting("genresViaStatsFm", true);
	await Promise.all([first, joined, run(ask)]);
	assert.ok(most <= 6, `${most} requests at once`);
	// At most the one packet that was cancelled is asked again.
	assert.ok(saved.length <= 46, `${saved.length} requests`);
	assert.deepEqual(await lookupCoverage(), { done: 40, total: 40 });
});

test("genre lookup: an import during a run is picked up by it", async () => {
	await bulkAddPlayEvents(plays("a", 1));
	const asked: string[] = [];
	let second: Promise<number> | undefined;
	const ask: Ask = async (uri, name) => {
		asked.push(name);
		if (name === "a") {
			await bulkAddPlayEvents(plays("b", 1));
			second = run(ask);
		}
		return answer(uri, name);
	};
	await run(ask);
	await second;
	assert.deepEqual(asked, ["a", "b"]);
});

test("genre lookup: stops when stats.fm can't be reached, and says why", async () => {
	await bulkAddPlayEvents(Array.from({ length: 40 }, (_, i) => plays(`a${i}`, 1)).flat());
	let asked = 0;
	const offline: Ask = async () => {
		asked++;
		throw new HttpError("offline", "no");
	};
	await assert.rejects(run(offline, { failLoudly: true }), { kind: "offline" });
	assert.equal(asked, 6);
	assert.equal(lookupState().outcome, "failed");
	assert.equal((lookupState().error as HttpError).kind, "offline");
	assert.equal(await run(offline), 0);
});

test("genre lookup: one failing artist doesn't end it and isn't counted as looked up", async () => {
	await bulkAddPlayEvents(Array.from({ length: 13 }, (_, i) => plays(`a${i}`, 20 - i)).flat());
	await run(async (uri, name) => {
		// The last one is alone in its packet.
		if (name === "a2" || name === "a12") throw new HttpError("server", "no", 500);
		return answer(uri, name);
	});
	assert.equal(lookupState().outcome, "done");
	assert.deepEqual(await lookupCoverage(), { done: 11, total: 13 });
});

test("genre lookup: waits out a rate limit, but not a long one", async () => {
	await bulkAddPlayEvents(Array.from({ length: 8 }, (_, i) => plays(`a${i}`, 1)).flat());
	let asked = 0;
	await run(async (uri, name) => {
		if (++asked === 3) throw new HttpError("rate-limited", "slow", 429, 1);
		return answer(uri, name);
	});
	assert.equal(asked, 9);
	assert.deepEqual(await lookupCoverage(), { done: 8, total: 8 });

	await bulkAddPlayEvents(plays("late", 1));
	// Down before the run got anything: say so right away.
	await run(async () => {
		throw new HttpError("circuit-open", "paused");
	});
	assert.equal(lookupState().outcome, "failed");
	await run(async () => {
		throw new HttpError("rate-limited", "slow", 429, 3_600_000);
	});
	assert.equal(lookupState().outcome, "failed");
});

test("genre lookup: Stop ends a wait at once", async () => {
	await bulkAddPlayEvents(plays("a", 1));
	const going = run(async () => {
		setTimeout(stopLookup, 5);
		throw new HttpError("rate-limited", "slow", 429, 60_000);
	});
	await going;
	assert.equal(lookupState().outcome, "stopped");
	assert.ok((await allArtistRecords()).size === 0);
});

test("genre lookup: plays written in the same millisecond as the last read are seen", async (ctx) => {
	const now = Date.now();
	ctx.mock.method(Date, "now", () => now);
	await bulkAddPlayEvents(plays("a", 1));
	assert.equal((await lookupCoverage()).total, 1);
	await bulkAddPlayEvents(plays("b", 1));
	assert.equal((await lookupCoverage()).total, 2);
	await clearPlayEvents();
	assert.equal((await lookupCoverage()).total, 0);
});
