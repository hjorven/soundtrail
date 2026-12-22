import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { csvField, splitCsvRow } from "../src/shared/io/csv";
import { cutIp, parsePlatform } from "../src/shared/io/data-trail";
import { buildCsvExport, buildJsonExport } from "../src/shared/io/export";
import { parseImport } from "../src/shared/io/formats";
import { importFile, importFiles } from "../src/shared/io/import";
import { cleanEvent } from "../src/shared/io/validate";
import { getSetting, setSetting } from "../src/shared/settings/registry";
import { clearDataTrail } from "../src/shared/storage/data-trail";
import {
	allPlayEvents,
	bulkAddPlayEvents,
	clearPlayEvents,
	countPlaysAndSkips,
	forEachPlayEventChunk,
} from "../src/shared/storage/play-events";
import { wipeEverything } from "../src/shared/storage/wipe";
import type { PlayEvent } from "../src/shared/types/play-event";
import { at, entry, file, zip } from "./helpers";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

test("CSV: quotes, commas and formula signs survive a round trip", () => {
	const row = ['a "b", c', "ä,ö", "", "x"];
	assert.deepEqual(splitCsvRow(row.map(csvField).join(",")), row);
	assert.equal(csvField("=1+1"), '"\'=1+1"');
});

test("rows that aren't plays are rejected", () => {
	const ok = { trackName: "T", artistName: "A", startedAt: at(2024, 1, 1), playedMs: 1000 };
	assert.equal(typeof cleanEvent(ok), "object");
	const bad = [
		null,
		1,
		{},
		{ ...ok, trackName: "" },
		{ ...ok, startedAt: 0 },
		{ ...ok, playedMs: -1 },
		{ ...ok, trackUri: "javascript:1" },
	];
	for (const x of bad) assert.equal(typeof cleanEvent(x), "string");
});

test("zip: plays, skips and podcasts; the second import only finds duplicates", async () => {
	const start = at(2024, 5, 1, 10);
	const entries = [
		entry(start, "One"),
		entry(start + 400_000, "One"),
		entry(start + 800_000, "Two", "B", 5_000),
		entry(start + 900_000, null, "", 900_000, { episode_name: "Pod" }),
	];
	const export_ = zip([
		["Spotify Extended Streaming History/Streaming_History_Audio_2024_0.json", JSON.stringify(entries)],
		["ReadMe.pdf", "x"],
	]);
	const a = await importFile(file("my.zip", export_));
	assert.deepEqual([a.imported, a.skips, a.ignored, a.duplicates, a.errors, a.trail], [3, 1, 1, 0, 0, true]);
	const b = await importFile(file("my.zip", export_));
	assert.deepEqual([b.imported, b.duplicates], [0, 3]);
	assert.deepEqual(await countPlaysAndSkips(), { plays: 2, skips: 1 });
});

test("zip: stored without compression, and a broken file", async () => {
	const text = JSON.stringify([entry(at(2023, 1, 1), "Stored")]);
	const stored = file("a.zip", zip([["Streaming_History_Audio_x.json", text]], 0));
	assert.equal((await parseImport("a.zip", await stored.arrayBuffer(), 30_000)).rows.length, 1);
	const broken = file("a.zip", "not a zip, just some text that goes on");
	await assert.rejects(parseImport("a.zip", await broken.arrayBuffer(), 30_000));
});

test("several files, one of them broken: the others are imported", async () => {
	const r = await importFiles([
		file("a.json", [entry(at(2024, 1, 1), "X")]),
		file("b.json", "{broken"),
		file("c.json", [entry(at(2024, 2, 1), "Y")]),
	]);
	assert.deepEqual([r.imported, r.errors, r.trail], [2, 1, true]);
});

test("a short track on repeat counts every time", async () => {
	const start = at(2024, 3, 3, 9);
	const r = await importFile(
		file(
			"a.json",
			[0, 1, 2, 3].map((i) => entry(start + i * 40_000, "Short", "A", 40_000)),
		),
	);
	assert.equal(r.imported, 4);
});

test("a repeat across two files picked together counts too, exact copies don't", async () => {
	const start = at(2024, 3, 3, 9);
	const a = file("a.json", [entry(start, "Short", "A", 40_000)]);
	const b = file("b.json", [entry(start + 40_000, "Short", "A", 40_000)]);
	const first = await importFiles([a, b, a]);
	assert.deepEqual([first.imported, first.duplicates], [2, 1]);
	const again = await importFiles([a, b]);
	assert.deepEqual([again.imported, again.duplicates], [0, 2]);
});

test("a play stored earlier a few seconds apart is still a duplicate with several files", async () => {
	const start = at(2024, 3, 3, 9);
	await importFile(file("live.json", [entry(start, "Song")]));
	const r = await importFiles([
		file("a.json", [entry(start + 5_000, "Song")]),
		file("b.json", [entry(start + 600_000, "Song")]),
	]);
	assert.deepEqual([r.imported, r.duplicates], [1, 1]);
});

test("files of different formats picked together keep the 90 second rule", async () => {
	const start = at(2024, 3, 3, 9);
	const event = { trackName: "Song", artistName: "A", startedAt: start + 5_000, playedMs: 200_000 };
	const spotify = entry(start, "Song");
	const r = await importFiles([
		file("a.json", [spotify]),
		file("b.json", [{ ...event, trackUri: spotify.spotify_track_uri }]),
	]);
	assert.deepEqual([r.imported, r.duplicates], [1, 1]);
});

test("a threshold of 0 s counts everything as a play", async () => {
	setSetting("thresholdMs", 0);
	try {
		assert.equal((await importFile(file("a.json", [entry(at(2024, 1, 1), "X", "A", 1000)]))).skips, 0);
	} finally {
		setSetting("thresholdMs", 30_000);
	}
});

test("files that can't be imported say why", async () => {
	const bad: [string, unknown][] = [
		["a.json", "x"],
		["a.csv", "Rank,x\n1,2"],
		["a.json", { a: 1 }],
		["a.json", [{ endTime: "x", msPlayed: 1 }]],
	];
	for (const [name, body] of bad)
		await assert.rejects(
			importFile(file(name, body)),
			(e: Error) => e.message.length > 10 && !/undefined|\{/.test(e.message),
		);
});

test("export and import again give the same plays (JSON and CSV)", async () => {
	const plain = (list: PlayEvent[]) => list.map(({ id: _id, albumArt: _art, ...e }) => e);
	for (const kind of ["json", "csv"]) {
		await clearPlayEvents();
		await importFile(
			file("a.json", [
				entry(at(2024, 5, 1), 'Comma, "quote"', "=Formula"),
				entry(at(2024, 5, 2), "Ünïcode 🎵", "B", 4000),
			]),
		);
		const before = plain(await allPlayEvents());
		assert.equal(before.length, 2);
		const body = kind === "json" ? JSON.stringify(await buildJsonExport()) : await buildCsvExport();
		await clearPlayEvents();
		assert.equal((await importFile(file(`b.${kind}`, body))).errors, 0);
		assert.deepEqual(plain(await allPlayEvents()), before, kind);
	}
});

test("a backup holds no credentials", async () => {
	localStorage.setItem("listening-stats:lastfm-api-key", "SECRET");
	localStorage.setItem("listening-stats:lastfmConfig", "SECRET");
	assert.ok(!JSON.stringify(await buildJsonExport()).includes("SECRET"));
});

test("reading in chunks: plays with the same time stamp come once each", async () => {
	const start = at(2024, 1, 1);
	const play = (i: number, startedAt: number): PlayEvent => ({
		trackUri: `spotify:track:${i}`,
		trackName: `t${i}`,
		artistName: "a",
		artistUri: "",
		albumName: "",
		albumUri: "",
		durationMs: 0,
		playedMs: 40_000,
		startedAt,
		endedAt: startedAt,
		type: "play",
	});
	await bulkAddPlayEvents(Array.from({ length: 25 }, (_, i) => play(i, i < 18 ? start : start + i)));
	const seen: (number | undefined)[] = [];
	await forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => void seen.push(...rows.map((r) => r.id)), 5);
	assert.equal(seen.length, 25);
	assert.equal(new Set(seen).size, 25);
});

test("data trail: addresses are cut, devices recognised", () => {
	assert.equal(cutIp("192.0.2.7")?.prefix, "192.0");
	assert.equal(cutIp("::ffff:192.0.2.7")?.prefix, "192.0");
	assert.equal(cutIp("2001:0db8:ab::1")?.prefix, "2001:db8");
	assert.equal(cutIp("999.1.1.1"), null);
	assert.equal(cutIp("hello"), null);
	const devices = [
		["ios", "ios"],
		["Android OS 13 API 33 (Google, Pixel 7)", "android"],
		["Windows 11 (10.0.22631; x64)", "windows"],
		["web_player windows 11;chrome 120.0;desktop", "web"],
		["Partner sonos_ppc Sonos;One", "speaker"],
		["OS X 14.1 [arm 2]", "mac"],
		["Partner sony_tv Sony;PS4", "playstation"],
	];
	for (const [platform, family] of devices) assert.equal(parsePlatform(platform).family, family, platform);
});

test("data trail: no full address reaches the database", async () => {
	await importFile(file("a.json", [entry(at(2024, 1, 1), "X"), entry(at(2024, 1, 2), "Y")]));
	const stored: unknown[] = [];
	const done = <T>(request: IDBRequest<T>) =>
		new Promise<T>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	for (const { name } of await indexedDB.databases()) {
		if (!name) continue;
		const db = await done(indexedDB.open(name));
		for (const store of db.objectStoreNames) stored.push(await done(db.transaction(store).objectStore(store).getAll()));
		db.close();
	}
	const text = JSON.stringify(stored);
	assert.ok(text.includes("192.0"));
	assert.ok(!text.includes("192.0.2"));
});

test("reset deletes everything of ours and nothing else", async () => {
	localStorage.setItem("soundtrail:x", "1");
	localStorage.setItem("other", "1");
	await importFile(file("a.json", [entry(at(2024, 1, 1), "X")]));
	await wipeEverything();
	assert.deepEqual([localStorage.getItem("soundtrail:x"), localStorage.getItem("other")], [null, "1"]);
	assert.equal(getSetting("thresholdMs"), 30_000);
	assert.equal((await allPlayEvents()).length, 0);
});
