/** Import: broken files, music videos, backups with settings, limits and progress. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { buildJsonExport } from "../src/shared/io/export";
import { applySettings, type ImportProgress, importFile, importFiles } from "../src/shared/io/import";
import { parseJson, TooManyEntriesError } from "../src/shared/io/json-slices";
import { pacer } from "../src/shared/io/pause";
import { uriMaker } from "../src/shared/io/synthetic-uris";
import { getSetting, SETTINGS, type SettingName, setSetting } from "../src/shared/settings/registry";
import { clearDataTrail, loadDataTrail } from "../src/shared/storage/data-trail";
import { allPlayEvents, clearPlayEvents } from "../src/shared/storage/play-events";
import { at, entry, file, zip } from "./helpers";

const DE = process.env.TEST_LANG === "de";
const AUDIO = "Spotify Extended Streaming History/Streaming_History_Audio_";
const VIDEO = "Spotify Extended Streaming History/Streaming_History_Video_";
const plays = (y: number, n: number, extra: object = {}) =>
	Array.from({ length: n }, (_, i) => entry(at(y, 1, 1 + i, 10), `Song${i}`, "A", 200_000, extra));
const json = JSON.stringify;
const forget = (...names: SettingName[]) => {
	for (const n of names) localStorage.removeItem(SETTINGS[n].key);
};

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

test("zip with one broken file: the others are imported and the broken one is named", async () => {
	const r = await importFile(
		file(
			"my.zip",
			zip([
				[`${AUDIO}2022_0.json`, json(plays(2022, 3))],
				[`${AUDIO}2023_1.json`, json(plays(2023, 4)).slice(0, -30)],
				[`${AUDIO}2024_2.json`, json(plays(2024, 5))],
			]),
		),
	);
	assert.deepEqual([r.imported, r.errors, r.trail], [8, 1, true]);
	assert.deepEqual(
		r.files.map((f) => [f.name, f.status, f.imported]),
		[
			["Streaming_History_Audio_2022_0.json", "read", 3],
			["Streaming_History_Audio_2023_1.json", "failed", 0],
			["Streaming_History_Audio_2024_2.json", "read", 5],
		],
	);
	assert.match(r.files[1].reason ?? "", DE ? /kein gültiges JSON/ : /isn't valid JSON/);
	assert.equal((await loadDataTrail())?.entries, 8);
});

test("zip with damaged compressed data in one file, and with nothing readable", async () => {
	const good = json(plays(2022, 3));
	const bytes = zip([
		[`${AUDIO}a.json`, good],
		[`${AUDIO}b.json`, good],
	]);
	// The first file's data starts after its 30 byte header and its name; 0xff is no valid deflate block.
	bytes.fill(0xff, 30 + `${AUDIO}a.json`.length, 30 + `${AUDIO}a.json`.length + 20);
	const r = await importFile(file("my.zip", bytes));
	assert.deepEqual(
		r.files.map((f) => f.status),
		["failed", "read"],
	);
	assert.equal(r.imported, 3);
	await assert.rejects(importFile(file("my.zip", zip([[`${AUDIO}2023_1.json`, "[{"]]))), /Audio_2023_1\.json: /);
});

test("files picked together are compared like one file: where a file ends changes no count", async () => {
	// Two entries that ran at the same time for a while, as from two devices: in one file both count.
	const pair = [entry(at(2024, 3, 1, 10), "Twice"), entry(at(2024, 3, 1, 10) + 65_000, "Twice")];
	assert.equal((await importFile(file("whole.json", pair))).imported, 2);
	await clearPlayEvents();
	assert.equal((await importFiles([file("a.json", pair.slice(0, 1)), file("b.json", pair.slice(1))])).imported, 2);
});

test("each file gets its own numbers", async () => {
	await importFile(file("old.json", plays(2022, 2)));
	const r = await importFiles([
		file("a.json", plays(2022, 3)),
		file("ReadMeFirst.pdf", "%PDF"),
		file("b.json", [null, ...plays(2023, 2), entry(at(2023, 6, 1), "Short", "A", 5_000)]),
		file("c.json", "{"),
	]);
	assert.deepEqual(
		r.files.map((f) => [f.name, f.status, f.imported, f.skips, f.duplicates, f.errors]),
		[
			["a.json", "read", 1, 0, 2, 0],
			["ReadMeFirst.pdf", "skipped", 0, 0, 0, 0],
			["b.json", "read", 3, 1, 0, 1],
			["c.json", "failed", 0, 0, 0, 0],
		],
	);
});

test("music videos are no plays, in the zip and on their own, but count in the data trail", async () => {
	const audio = json(plays(2023, 4));
	const video = json(plays(2024, 3));
	const inZip = await importFile(
		file(
			"my.zip",
			zip([
				[`${AUDIO}2023.json`, audio],
				[`${VIDEO}2024.json`, video],
			]),
		),
	);
	const trail = (await loadDataTrail())?.entries;
	await clearPlayEvents();
	await clearDataTrail();
	const loose = await importFiles([
		file("Streaming_History_Audio_2023.json", audio),
		file("Streaming_History_Video_2024.json", video),
	]);
	assert.deepEqual([inZip.imported, inZip.ignored, trail], [4, 3, 7]);
	assert.deepEqual([loose.imported, loose.ignored, (await loadDataTrail())?.entries], [4, 3, 7]);
	await clearPlayEvents();
	for (const f of [
		file("Streaming_History_Video_2024.json", video),
		file("v.zip", zip([[`${VIDEO}2024.json`, video]])),
	]) {
		const only = await importFile(f);
		assert.deepEqual([only.imported, only.ignored], [0, 3]);
	}
});

test("local files keep their plays, whatever signs their id has", async () => {
	const ids = [
		"spotify:local:Band:Album:Don't+Stop+(Live)!:210",
		`spotify:local:${"%C3%BC".repeat(80)}:A:B:3`,
		"spotify:local:Bänd:<Album>:x:1",
	];
	const r = await importFile(
		file(
			"a.json",
			ids.map((spotify_track_uri, i) => entry(at(2024, 1, 1 + i), `L${i}`, "A", 60_000, { spotify_track_uri })),
		),
	);
	assert.deepEqual([r.imported, r.errors], [3, 0]);
	const uris = (await allPlayEvents()).map((e) => e.trackUri);
	assert.deepEqual(uris.slice(0, 2), ids.slice(0, 2));
	assert.match(uris[2], /^listening-stats:track:[0-9a-f]{12}$/);
});

test("stand-in ids are the ones v2 made", async () => {
	const uris = uriMaker();
	// First 12 hex digits of sha256("songaalbum"), sha256("a") and sha256("aalbum"), from sha256sum.
	assert.equal(await uris.track("Song", "A", "Album"), "listening-stats:track:7150e457e1bc");
	assert.equal(await uris.artist("A"), "listening-stats:artist:ca978112ca1b");
	assert.equal(await uris.artist("A"), "listening-stats:artist:ca978112ca1b");
	assert.equal(await uris.album("A", "Album"), "listening-stats:album:9bb0db334d56");
});

test("private sessions are marked on the play and survive a backup", async () => {
	await importFile(
		file("a.json", [
			entry(at(2024, 1, 1), "Open", "A", 60_000, { incognito_mode: false }),
			entry(at(2024, 1, 2), "Secret", "A", 60_000, { incognito_mode: true }),
		]),
	);
	const marks = async () => (await allPlayEvents()).map((e) => ["incognito" in e, e.incognito]);
	const want = [
		[false, undefined],
		[true, true],
	];
	assert.deepEqual(await marks(), want);
	const backup = json(await buildJsonExport());
	await clearPlayEvents();
	await importFile(file("b.json", backup));
	assert.deepEqual(await marks(), want);
});

test("a backup never changes what is sent, and reports what differs", async () => {
	const names: SettingName[] = ["coverLookup", "genresViaStatsFm", "autoCrashReports", "weekStart", "itemsPerList"];
	forget(...names);
	try {
		setSetting("coverLookup", false);
		setSetting("weekStart", "monday");
		const settings = {
			[SETTINGS.coverLookup.key]: "true",
			[SETTINGS.genresViaStatsFm.key]: "true",
			[SETTINGS.autoCrashReports.key]: "true",
			[SETTINGS.weekStart.key]: '"sunday"',
			[SETTINGS.itemsPerList.key]: "20",
			[SETTINGS.activeProvider.key]: "lastfm",
		};
		const event = { trackName: "T", artistName: "A", startedAt: at(2024, 1, 1), playedMs: 60_000 };
		const r = await importFile(file("b.json", { format: "listening-stats", version: 3, settings, events: [event] }));
		assert.equal(r.imported, 1);
		assert.deepEqual(
			names.map((n) => getSetting(n)),
			[false, false, false, "monday", 20],
		);
		assert.equal(getSetting("activeProvider"), "local");
		assert.equal(r.settings, 1);
		const left = r.settingsLeft.map((d) => [d.name, d.current, d.saved, d.sends]);
		assert.deepEqual(left.sort(), [
			["autoCrashReports", false, true, true],
			["coverLookup", false, true, true],
			["genresViaStatsFm", false, true, true],
			["weekStart", "monday", "sunday", false],
		]);
		applySettings(r.settingsLeft.filter((d) => d.name === "weekStart"));
		assert.deepEqual([getSetting("weekStart"), getSetting("coverLookup")], ["sunday", false]);
	} finally {
		forget(...names);
	}
});

test("messages name the cause", async () => {
	const whole = zip([[`${AUDIO}x.json`, json(plays(2024, 5))]]);
	const short = json([{ endTime: "2025-01-01 10:00", msPlayed: 1, artistName: "A", trackName: "T" }]);
	const cases: [string, unknown, RegExp][] = [
		["cut.zip", whole.slice(0, whole.length - 60), DE ? /unvollständig/ : /incomplete/],
		["text.zip", "just some text, long enough to be looked at", DE ? /keine Zip/ : /isn't a zip/],
		[
			"account.zip",
			zip([["Spotify Account Data/StreamingHistory_music_0.json", short]]),
			DE ? /Kontodaten/ : /Account data/,
		],
		["account.json", short, DE ? /Kontodaten/ : /Account data/],
		["empty.json", new Uint8Array(0), DE ? /leer/ : /empty/],
		["outer.zip", zip([["my_spotify_data.zip", "PK"]]), DE ? /noch eine Zip/ : /another zip/],
	];
	for (const [name, body, message] of cases) await assert.rejects(importFile(file(name, body)), message, name);
	assert.equal((await importFile(file("zip-as.json", whole))).imported, 5);
});

test("a broken first entry doesn't hide the rest", async () => {
	const r = await importFile(file("a.json", [null, ...plays(2024, 4)]));
	assert.deepEqual([r.imported, r.errors], [4, 1]);
});

test("a zip with millions of tiny entries is refused before anything is stored", async () => {
	const one = '{"ts":"2024-01-01T00:00:00Z","ms_played":1},';
	const text = `[${one.repeat(1_100_000).slice(0, -1)}]`;
	await assert.rejects(
		importFile(
			file(
				"bomb.zip",
				zip([
					[`${AUDIO}0.json`, text],
					[`${AUDIO}1.json`, text],
				]),
			),
		),
		DE ? /2 Millionen/ : /2 million/,
	);
	assert.equal((await allPlayEvents()).length, 0);
	assert.equal(await loadDataTrail(), null);
});

test("progress only grows and names the files in the zip", async () => {
	const steps: ImportProgress[] = [];
	const files = [
		file(
			"my.zip",
			zip([
				[`${AUDIO}2022.json`, json(plays(2022, 20))],
				[`${AUDIO}2023.json`, json(plays(2023, 20))],
			]),
		),
		file("last.json", plays(2024, 5)),
	];
	await importFiles(files, { onProgress: (p) => steps.push(p) });
	const shares = steps.map((p) => p.share);
	assert.deepEqual(
		shares,
		[...shares].sort((a, b) => a - b),
	);
	assert.ok(shares.every((s) => s >= 0 && s <= 1));
	for (const name of ["Streaming_History_Audio_2022.json", "Streaming_History_Audio_2023.json", "last.json"])
		assert.ok(
			steps.some((p) => p.file === name),
			name,
		);
});

test("JSON read in slices is what JSON.parse gives", async () => {
	const read = (s: string, max = 1e6) => parseJson(s, max, pacer());
	const nasty = ['a "b" [c] {d}, e', "\\", 'x\\"', "ü🎵\n", "]", ""];
	// Long enough for several slices.
	const list = Array.from({ length: 30_000 }, (_, i) => ({
		i,
		n: nasty[i % nasty.length],
		l: [i, { k: [null, true] }],
	}));
	const texts = [
		json(list),
		json(list, null, 2),
		json([]),
		" [ ] ",
		"[1, 2 ]",
		"3",
		'"events"',
		'{"a":{"events":[1]}}',
	];
	texts.push(
		json({ format: "x", events: list, settings: { events: "[" } }),
		'{"events":{}}',
		'{"n":"events","events" : [1]}',
	);
	for (const s of texts) assert.deepEqual(await read(s), JSON.parse(s), s.slice(0, 40));
	const long = json(list);
	const bad = [
		long.slice(0, -1),
		`${long}]`,
		long.replace("},{", "}{"),
		`${long.slice(0, -1)},]`,
		`${long.slice(0, -1)}}`,
	];
	for (const s of [...bad, "[", "[1,]", "[,1]", "[,]", '["a', "{", '{"events":[1}', '{"events":[1]', ""]) {
		assert.throws(() => JSON.parse(s), s.slice(-20));
		await assert.rejects(read(s), SyntaxError, s.slice(-20));
	}
	await assert.rejects(read(long, 29_999), TooManyEntriesError);
	assert.equal(((await read(long, 30_000)) as unknown[]).length, 30_000);
});
