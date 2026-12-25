/** No file goes missing without a word: renamed ones are read, others are named with the reason. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { buildJsonExport } from "../src/shared/io/export";
import { MAX_ENTRIES } from "../src/shared/io/formats";
import { type FileResult, importFile, importFiles } from "../src/shared/io/import";
import { setDemo } from "../src/shared/providers/demo/demo-provider";
import { activeProviderId } from "../src/shared/providers/registry";
import { clearDataTrail, loadDataTrail } from "../src/shared/storage/data-trail";
import { clearPlayEvents, countPlayEvents } from "../src/shared/storage/play-events";
import { historyIn } from "../src/web/ui/drop-zone";
import { importState, startImport } from "../src/web/ui/import-store";
import { at, entry, file, zip } from "./helpers";

const DE = process.env.TEST_LANG === "de";
const AUDIO = "Streaming_History_Audio_";
const UNKNOWN = DE ? "Soundtrail erkennt diese Datei nicht." : "Soundtrail doesn't recognise this file.";
/** `n` plays in one year. */
const plays = (year: number, n: number) =>
	JSON.stringify(Array.from({ length: n }, (_, i) => entry(at(year, 1, i + 1, 12), `Song ${year} ${i}`)));
const podcasts = JSON.stringify(
	[1, 2, 3].map((d) => entry(at(2024, 5, d, 9), null, "", 600_000, { episode_name: "Pod", episode_show_name: "Show" })),
);
const short = JSON.stringify([{ endTime: "2024-01-01 10:00", artistName: "A", trackName: "B", msPlayed: 1000 }]);
const profile = JSON.stringify({ username: "someone", country: "DE" });

const pack = (files: [string, string][]) => importFile(file("my_spotify_data.zip", zip(files)));
const rows = (files: FileResult[]) => files.map((f) => [f.name, f.status, f.imported]);

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

test("a zip with a renamed history file: every play is there", async () => {
	const r = await pack([
		[`Export/Kopie von ${AUDIO}2022_0.json`, plays(2022, 7)],
		[`Export/${AUDIO}2023_1.json`, plays(2023, 5)],
		["Export/2021.json", plays(2021, 3)],
		[`__MACOSX/Export/._${AUDIO}2023_1.json`, "\0\0"],
	]);
	assert.equal(r.imported, 15);
	assert.deepEqual(new Set(r.files.map((f) => f.imported)), new Set([7, 5, 3]));
	assert.equal(r.errors, 0);
});

test("a zip in which every name was changed is read by what is in the files", async () => {
	const r = await pack([
		["2021.json", plays(2021, 3)],
		["2022.json", plays(2022, 4)],
	]);
	assert.equal(r.imported, 7);
	await clearPlayEvents();
	assert.equal((await pack([[`Copy of endsong_0.json`, plays(2020, 2)]])).imported, 2);
});

test("a renamed video file still holds no plays", async () => {
	const r = await pack([
		[`${AUDIO}2023.json`, plays(2023, 2)],
		["Kopie von Streaming_History_Video_2023.json", plays(2022, 4)],
	]);
	assert.deepEqual([r.imported, r.ignored], [2, 4]);
});

test("a .json that is no history is in the report with the reason, and is no error", async () => {
	const r = await pack([
		["Userdata.json", profile],
		["Playlist1.json", "[]"],
		[`${AUDIO}2023.json`, plays(2023, 2)],
		["notes.txt", "hello"],
	]);
	assert.equal(r.errors, 0);
	assert.deepEqual(
		rows(r.files).sort(),
		[
			["Playlist1.json", "skipped", 0],
			[`${AUDIO}2023.json`, "read", 2],
			["Userdata.json", "skipped", 0],
		].sort(),
	);
	assert.equal(r.files.find((f) => f.name === "Userdata.json")?.reason, UNKNOWN);
});

test("what could have been listening and wasn't read counts as an error", async () => {
	const r = await pack([
		[`${AUDIO}2023.json`, plays(2023, 2)],
		["2022.json", '[{"ts":'],
		["StreamingHistory_music_0.json", short],
		["soundtrail-backup.json", JSON.stringify({ format: "listening-stats", version: 3, events: [] })],
	]);
	assert.equal(r.imported, 2);
	const failed = r.files.filter((f) => f.status === "failed");
	assert.deepEqual(failed.map((f) => f.name).sort(), [
		"2022.json",
		"StreamingHistory_music_0.json",
		"soundtrail-backup.json",
	]);
	assert.ok(failed.every((f) => f.reason));
	assert.match(failed.find((f) => f.name.startsWith("sound"))?.reason ?? "", DE ? /Backup/ : /backup/);
});

test("a zip without any history still says what to do", async () => {
	const nothing = DE ? /Kein Streamingverlauf in der Zip/ : /No streaming history found in the zip/;
	await assert.rejects(pack([["Userdata.json", profile]]), nothing);
	await assert.rejects(pack([["ReadMe.pdf", "%PDF"]]), nothing);
	await assert.rejects(pack([["StreamingHistory0.json", short]]), /Account data|Kontodaten/);
	await assert.rejects(pack([["2022.json", "[{"]]), /^ImportFormatError: 2022\.json: |^Error: 2022\.json: /);
});

test("more .json files than are ever opened: all are named, and the history is read", async () => {
	const many = Array.from({ length: 250 }, (_, i): [string, string] => [`other${i}.json`, "{}"]);
	const r = await pack([...many, [`Copy of ${AUDIO}2023.json`, plays(2023, 2)]]);
	assert.equal(r.imported, 2);
	assert.equal(r.files.filter((f) => f.status === "skipped").length, 250);
});

test("a folder gives its other files along, so none is left out in silence", async () => {
	const renamed = `Kopie von ${AUDIO}2022_0.json`;
	const names = ["2021.json", "ReadMe.pdf", `._${AUDIO}2023.json`, renamed, `${AUDIO}2023.json`, "old.zip"];
	const found = historyIn(names.map((name) => ({ name }) as File)).map((f) => f.name);
	assert.deepEqual(found.sort(), ["2021.json", renamed, `${AUDIO}2023.json`, "old.zip"].sort());

	const r = await importFiles([
		file("2021.json", plays(2021, 3)),
		file("Userdata.json", profile),
		file(`${AUDIO}2023.json`, plays(2023, 2)),
	]);
	assert.deepEqual(rows(r.files), [
		["2021.json", "read", 3],
		["Userdata.json", "skipped", 0],
		[`${AUDIO}2023.json`, "read", 2],
	]);
	assert.deepEqual([r.files[1].reason, r.errors], [UNKNOWN, 0]);
	// Alone it is what was picked, so it has to be said out loud.
	await assert.rejects(importFile(file("Userdata.json", profile)), (e: Error) => e.message === UNKNOWN);
});

test("a zip and a CSV beside the history are read, what they repeat counts once, and foreign ones are named", async () => {
	const csv = [
		"Track,Artist,Album,Duration (ms),Played (ms),Started At,Ended At",
		...[1, 2, 3, 4].map((d) => `Song,A,Album,200000,200000,2020-01-0${d}T10:00:00Z,2020-01-0${d}T10:03:20Z`),
	].join("\n");
	const r = await importFiles([
		file("budget.csv", "Month,Rent\nMay,900"),
		file("holiday.zip", zip([["beach.jpg", "no history"]])),
		file("own.csv", csv),
		file(
			"spotify.zip",
			zip([
				[`${AUDIO}2022.json`, plays(2022, 3)],
				[`${AUDIO}2023.json`, plays(2023, 2)],
			]),
		),
		file(`${AUDIO}2023.json`, plays(2023, 2)),
	]);
	assert.deepEqual(
		r.files.map((f) => [f.name, f.status, f.imported, f.duplicates]),
		[
			["budget.csv", "failed", 0, 0],
			["holiday.zip", "failed", 0, 0],
			["own.csv", "read", 4, 0],
			[`${AUDIO}2022.json`, "read", 3, 0],
			[`${AUDIO}2023.json`, "read", 2, 0],
			[`${AUDIO}2023.json`, "read", 0, 2],
		],
	);
	assert.ok(r.files[0].reason && r.files[1].reason);
});

test("7z and rar are told apart from a broken file", async () => {
	const sevenZip = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4, 1, 2, 3]);
	const rar = new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 1, 0, 1, 2, 3]);
	const unpack = DE ? /Entpack es und wähl die Dateien darin aus\./ : /Unpack it and pick the files inside\./;
	for (const [name, bytes] of [
		["my_spotify_data.7z", sevenZip],
		["my_spotify_data.rar", rar],
		["my_spotify_data.zip", rar],
	] as const)
		await assert.rejects(importFile(file(name, bytes)), unpack, name);
});

test("a backup that only holds a data trail says that the trail is there", async () => {
	await importFile(file(`${AUDIO}2024.json`, podcasts));
	const backup = JSON.stringify(await buildJsonExport());
	await clearDataTrail();
	await startImport([file("backup.json", backup) as unknown as File]);
	assert.equal((await loadDataTrail())?.entries, 3);
	assert.equal(await countPlayEvents(), 0);
	const { outcome } = importState();
	assert.equal(outcome?.tone, "ok");
	assert.match(outcome?.text ?? "", DE ? /Datenspur/ : /data trail/);
});

test("the sample data opens where the browser stores nothing, and closes again", () => {
	const real = globalThis.sessionStorage;
	Object.defineProperty(globalThis, "sessionStorage", {
		configurable: true,
		get() {
			throw new DOMException("The operation is insecure.", "SecurityError");
		},
	});
	try {
		assert.notEqual(activeProviderId(), "demo");
		setDemo(true);
		assert.equal(activeProviderId(), "demo");
		setDemo(false);
		assert.notEqual(activeProviderId(), "demo");
	} finally {
		Object.defineProperty(globalThis, "sessionStorage", { value: real, configurable: true, writable: true });
	}
});

test("a foreign list in the zip with more entries than are read costs only itself", async () => {
	const r = await pack([
		["endless.json", `[${"0,".repeat(MAX_ENTRIES)}0]`],
		[`${AUDIO}2024.json`, plays(2024, 2)],
	]);
	assert.deepEqual(rows(r.files), [
		[`${AUDIO}2024.json`, "read", 2],
		["endless.json", "failed", 0],
	]);
	assert.match(r.files[1].reason ?? "", DE ? /2\D*Millionen/ : /2 million/);
});
