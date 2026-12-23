/**
 * Rules that no other test would miss: each of these fails when its rule is broken on purpose
 * (scripts/check-mutations.mjs does that). Expected values are written out by hand.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { buildJsonExport } from "../src/shared/io/export";
import { importFile, importFiles, MAX_FILE_BYTES } from "../src/shared/io/import";
import { ZIP_LIMITS } from "../src/shared/io/zip";
import { lfmCall } from "../src/shared/providers/lastfm/client";
import { lbGet } from "../src/shared/providers/listenbrainz/client";
import { addRows, emptyAggregate, ranked } from "../src/shared/providers/local/aggregate";
import { clearDataTrail, loadDataTrail } from "../src/shared/storage/data-trail";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import type { PlayEvent } from "../src/shared/types/play-event";
import { decodeTaste, encodeTaste } from "../src/web/ui/compare-core";
import { at, entry, file, zip } from "./helpers";

const DE = process.env.TEST_LANG === "de";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

/* ---------------- counting ---------------- */

const play = (startedAt: number, extra: Partial<PlayEvent> = {}): PlayEvent => ({
	trackUri: "spotify:track:1",
	trackName: "Song",
	artistName: "Nova",
	artistUri: "",
	albumName: "",
	albumUri: "",
	durationMs: 0,
	playedMs: 60_000,
	startedAt,
	endedAt: startedAt + 60_000,
	type: "play",
	...extra,
});

test("a play counts for its own weekday, Monday first, and its own hour", () => {
	const agg = emptyAggregate();
	// 1 January 2024 was a Monday, so the 6th was a Saturday and the 7th a Sunday.
	addRows(agg, [
		play(at(2024, 1, 1, 0, 0)),
		play(at(2024, 1, 1, 23, 59)),
		play(at(2024, 1, 6, 12)),
		play(at(2024, 1, 7, 12), { playedMs: 90_000 }),
	]);
	assert.deepEqual(agg.weekdayCounts, [2, 0, 0, 0, 0, 1, 1]);
	assert.deepEqual(agg.weekdayMs, [120_000, 0, 0, 0, 0, 60_000, 90_000]);
	assert.deepEqual(
		[0, 12, 23].map((h) => agg.hourCounts[h]),
		[1, 2, 1],
	);
});

test("an artist with and without a Spotify id is one artist, whichever comes first", () => {
	const known = play(at(2024, 1, 2), { artistUri: "spotify:artist:nova" });
	const unknown = play(at(2024, 1, 3));
	for (const rows of [
		[known, unknown, known, unknown],
		[unknown, known, known, unknown],
		[unknown, unknown, known, known],
	]) {
		const agg = emptyAggregate();
		addRows(agg, rows);
		assert.deepEqual(
			[...agg.artists.values()].map((a) => [a.name, a.count, a.ms]),
			[["Nova", 4, 240_000]],
		);
	}
	// Counted by name like the artist's own page, so one id under two names is two.
	const agg = emptyAggregate();
	addRows(agg, [{ ...known, artistName: "NOVA & Friends" }, unknown, known]);
	assert.deepEqual(
		[...agg.artists.values()].map((a) => [a.name, a.count]),
		[
			["NOVA & Friends", 1],
			["Nova", 2],
		],
	);
});

test("equal plays: the longer listening time comes first, then the name", () => {
	const row = (name: string, count: number, ms: number) => ({ name, count, ms });
	const list = [row("C", 5, 10), row("B", 5, 30), row("A", 5, 10), row("D", 9, 1)];
	assert.equal(
		ranked(list, "streams", 9)
			.map((r) => r.name)
			.join(""),
		"DBAC",
	);
	assert.equal(
		ranked(list, "minutes", 9)
			.map((r) => r.name)
			.join(""),
		"BACD",
	);
});

/* ---------------- the same play twice ---------------- */

test("a play less than 90 s from a stored one is the same play, from 90 s on it is another", async () => {
	// Wherever the stored play lies in its slot of 90 s, its twin may lie in the slot before or after.
	const slot = Math.ceil(at(2024, 3, 3, 9) / 90_000) * 90_000;
	for (const offset of [0, 45_000, 89_999])
		for (const [apart, same] of [
			[5_000, true],
			[60_000, true],
			[89_999, true],
			[90_000, false],
			[120_000, false],
		] as const)
			for (const sign of [1, -1]) {
				await clearPlayEvents();
				const stored = slot + offset;
				await importFile(file("a.json", [entry(stored, "Song")]));
				const r = await importFile(file("b.json", [entry(stored + sign * apart, "Song")]));
				assert.deepEqual(
					[r.imported, r.duplicates],
					same ? [0, 1] : [1, 0],
					`${sign * apart} ms apart, ${offset} ms into the slot`,
				);
			}
});

/* ---------------- limits ---------------- */

const usual = { ...ZIP_LIMITS };
afterEach(() => void Object.assign(ZIP_LIMITS, usual));

const HISTORY = "Streaming_History_Audio_";
const oneSong = (name: string) => JSON.stringify([entry(at(2024, 1, 1), name)]);

test("a file over 300 MB isn't even opened, one of exactly 300 MB is", async () => {
	assert.equal(MAX_FILE_BYTES, 300 * 1024 * 1024);
	const small = file("a.json", oneSong("Big"));
	let opened = 0;
	const sized = (size: number) => ({
		name: "a.json",
		size,
		arrayBuffer: () => {
			opened++;
			return small.arrayBuffer();
		},
	});
	await assert.rejects(importFile(sized(MAX_FILE_BYTES + 1)), DE ? /300 MB/ : /over 300 MB/);
	assert.equal(opened, 0);
	assert.equal((await importFile(sized(MAX_FILE_BYTES))).imported, 1);
});

test("a zip with more than 200 history files is refused, one with 200 is read", async () => {
	assert.equal(ZIP_LIMITS.maxEntries, 200);
	const files = (n: number): [string, string][] => [
		[`${HISTORY}0.json`, oneSong("First")],
		...Array.from({ length: n - 1 }, (_, i): [string, string] => [`${HISTORY}${i + 1}.json`, "[]"]),
	];
	await assert.rejects(importFile(file("a.zip", zip(files(201)))), /201/);
	assert.equal((await importFile(file("a.zip", zip(files(200))))).imported, 1);
});

test("a zip that lists more files than anyone would pack is refused", async () => {
	assert.equal(ZIP_LIMITS.maxListed, 20_000);
	ZIP_LIMITS.maxListed = 3;
	const files = (n: number): [string, string][] => [
		[`${HISTORY}0.json`, oneSong("First")],
		...Array.from({ length: n - 1 }, (_, i): [string, string] => [`note ${i}.txt`, "x"]),
	];
	await assert.rejects(importFile(file("a.zip", zip(files(4)))), /4/);
	assert.equal((await importFile(file("a.zip", zip(files(3))))).imported, 1);
});

for (const [how, method] of [
	["packed", 8],
	["stored", 0],
] as const)
	test(`a file in the zip over the limit is left out, the others are read, ${how}`, async () => {
		assert.equal(usual.maxEntryBytes, 200 * 1024 * 1024);
		const small = oneSong("Small");
		const large = JSON.stringify(Array.from({ length: 20 }, (_, i) => entry(at(2024, 2, 1 + i), `Large ${i}`)));
		const whole = zip(
			[
				[`${HISTORY}0.json`, large],
				[`${HISTORY}1.json`, small],
			],
			method,
		);
		ZIP_LIMITS.maxEntryBytes = large.length - 1;
		const r = await importFile(file("a.zip", whole));
		assert.deepEqual(
			r.files.map((f) => [f.status, f.imported]),
			[
				["failed", 0],
				["read", 1],
			],
		);
		ZIP_LIMITS.maxEntryBytes = large.length;
		assert.equal((await importFile(file("a.zip", whole))).imported, 20);
	});

test("a comparison link of more than 20,000 characters is not read", () => {
	const code = encodeTaste({ period: "all-time", artists: [["Nova", 3]], genres: [] });
	assert.ok(decodeTaste(code));
	// The same taste with a field nobody reads, below and above the limit.
	const padded = (n: number) => {
		const body = JSON.parse(Buffer.from(code, "base64url").toString());
		return Buffer.from(JSON.stringify({ ...body, z: "x".repeat(n) })).toString("base64url");
	};
	assert.ok(padded(14_000).length < 20_000 && padded(15_500).length > 20_000);
	assert.ok(decodeTaste(padded(14_000)));
	assert.equal(decodeTaste(padded(15_500)), null);
});

/* ---------------- requests at the same time ---------------- */

for (const [service, call] of [
	["Last.fm", (i: number) => lfmCall("user.gettoptracks", { page: i }, { apiKey: "a".repeat(32), username: "nova" })],
	["ListenBrainz", (i: number) => lbGet(`/stats/user/nova/artists`, { offset: i })],
] as const)
	test(`${service}: never more than 4 requests at a time, and all get their turn`, async () => {
		const realFetch = globalThis.fetch;
		let running = 0;
		let most = 0;
		let answered = 0;
		globalThis.fetch = (async () => {
			running++;
			most = Math.max(most, running);
			await new Promise((r) => setTimeout(r, 5));
			running--;
			answered++;
			return new Response("{}", { status: 200 });
		}) as typeof fetch;
		try {
			await Promise.all(Array.from({ length: 14 }, (_, i) => call(i)));
		} finally {
			globalThis.fetch = realFetch;
		}
		assert.deepEqual([most, answered], [4, 14]);
	});

/* ---------------- addresses in a backup ---------------- */

test("data trail: the backups of two browsers keep their addresses apart", async () => {
	/** What a browser of its own saves after importing one play from each of the addresses. */
	const backupOf = async (month: number, hosts: number[]) => {
		await clearPlayEvents();
		await clearDataTrail();
		const rows = hosts.map((h, i) =>
			entry(at(2024, month, 1 + i), `Song ${month} ${i}`, "A", 60_000, { ip_addr: `192.0.2.${h}` }),
		);
		await importFile(file(`${HISTORY}${month}.json`, rows));
		return file(`backup-${month}.json`, JSON.parse(JSON.stringify(await buildJsonExport())));
	};
	const backups = [await backupOf(1, [1, 2]), await backupOf(2, [3, 4, 5])];
	await clearPlayEvents();
	await clearDataTrail();
	await importFiles(backups);
	const trail = await loadDataTrail();
	// Two and three; whether one of them is the same address, only the export itself can tell.
	assert.deepEqual([trail?.entries, trail?.ips.distinct, trail?.ips.atMost], [5, 5, true]);
});
