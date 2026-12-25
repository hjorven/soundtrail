/** The moment an import lands: the numbers shown, the years that light up, and folders that are dropped. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importFile, importFiles } from "../src/shared/io/import";
import { firstPlayAt, importSummary } from "../src/shared/providers/local/import-summary";
import { setSetting } from "../src/shared/settings/registry";
import { clearDataTrail } from "../src/shared/storage/data-trail";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { filesIn, historyIn } from "../src/web/ui/drop-zone";
import { importState, refuseImport, startImport } from "../src/web/ui/import-store";
import { followYears, NO_YEARS, yearList, yearsOf } from "../src/web/ui/import-years";
import { at, entry, file } from "./helpers";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

test("the summary counts plays, artists and songs, and every year in between", async () => {
	const r = await importFiles([
		file("Streaming_History_Audio_2021_0.json", [
			entry(at(2021, 3, 14, 9), "One", "Ann"),
			entry(at(2021, 3, 14, 10), "One", "Ann"),
			// A skip: no play, and it doesn't move the first day.
			entry(at(2021, 1, 2), "Two", "Ann", 5000),
		]),
		// Local time decides: half an hour after midnight on New Year is the new year everywhere.
		file("Streaming_History_Audio_2023_1.json", [entry(at(2023, 1, 1, 0, 30), "One", "Bob")]),
	]);
	const s = await importSummary(r.imported);
	assert.deepEqual([s.plays, s.artists, s.songs], [3, 2, 2]);
	assert.equal(await firstPlayAt(), at(2021, 3, 14, 9));
	assert.deepEqual(s.years, [
		{ year: 2021, plays: 2, added: 2 },
		{ year: 2022, plays: 0, added: 0 },
		{ year: 2023, plays: 1, added: 1 },
	]);
});

test("after a later import only the years that got something count as new", async () => {
	const old = [entry(at(2021, 5, 1), "A1"), entry(at(2022, 5, 1), "A2")];
	await importFile(file("a.json", old));
	const r = await importFile(file("b.json", [...old, entry(at(2022, 6, 1), "A3")]));
	assert.deepEqual([r.imported, r.duplicates], [1, 2]);
	assert.deepEqual(
		(await importSummary(r.imported)).years.map((y) => [y.year, y.plays, y.added]),
		[
			[2021, 1, 0],
			[2022, 2, 1],
		],
	);
	assert.ok((await importSummary(0)).years.every((y) => y.added === 0));
});

test("an empty history has no years", async () => {
	assert.deepEqual(await importSummary(0), { plays: 0, artists: 0, songs: 0, years: [] });
	assert.equal(await firstPlayAt(), null);
});

test("years come from the names Spotify gives its files", () => {
	assert.deepEqual(yearsOf("Streaming_History_Audio_2016-2018_0.json"), [2016, 2017, 2018]);
	assert.deepEqual(yearsOf("Streaming_History_Audio_2023_12 (1).json"), [2023]);
	for (const name of ["Streaming_History_Video_2018-2025.json", "endsong_0.json", "Streaming_History_Audio_x_0.json"])
		assert.deepEqual(yearsOf(name), []);
	assert.deepEqual(yearsOf("Streaming_History_Audio_2020-1999_0.json"), []);
});

test("a year is read once the next file starts or its plays are being saved", () => {
	const a = "Streaming_History_Audio_2020_0.json";
	const b = "Streaming_History_Audio_2020-2021_1.json";
	let y = followYears(NO_YEARS, "reading", a);
	assert.deepEqual(yearList(y), [{ year: 2020, read: false }]);
	y = followYears(y, "reading", b);
	assert.deepEqual(yearList(y), [
		{ year: 2020, read: true },
		{ year: 2021, read: false },
	]);
	y = followYears(y, "saving", a);
	assert.ok(yearList(y).every((x) => x.read));
	assert.equal(yearList(y).length, 2);
});

test("a real import leaves every year of its files read", async () => {
	const names = ["Streaming_History_Audio_2021_0.json", "Streaming_History_Audio_2022-2023_1.json"];
	await startImport(names.map((n, i) => file(n, [entry(at(2021 + i, 5, 1), "A")]) as unknown as File));
	assert.deepEqual(
		yearList(importState().years).map((y) => [y.year, y.read]),
		[
			[2021, true],
			[2022, true],
			[2023, true],
		],
	);
	assert.equal(importState().outcome?.rest, "");
});

const named = (name: string) => ({ name }) as File;
const names = (files: File[]) => files.map((f) => f.name);

test("from a folder everything is taken that could be a history: a renamed .json, a zip or a CSV beside it too", () => {
	const audio = "Streaming_History_Audio_2021_0.json";
	assert.deepEqual(
		names(historyIn(["Userdata.json", "ReadMe.pdf", `._${audio}`, "endsong_1.json", audio].map(named))),
		["endsong_1.json", audio, "Userdata.json"],
	);
	assert.deepEqual(names(historyIn([audio, "my_spotify_data.zip", "history.csv", "cover.jpg"].map(named))), [
		"history.csv",
		"my_spotify_data.zip",
		audio,
	]);
	assert.deepEqual(names(historyIn(["backup.json", "photo.png", "a.zip"].map(named))), ["a.zip", "backup.json"]);
	assert.deepEqual(historyIn([named("photo.png")]), []);
	const saved = "Streaming_History_Audio_2022_1.json.txt";
	assert.deepEqual(names(historyIn([saved, audio, "ReadMe.txt"].map(named))), [audio, saved]);
});

test("a folder is read to the end, with the folders inside it", async () => {
	const leaf = (name: string) => ({ isDirectory: false, name, file: (done: (f: File) => void) => done(named(name)) });
	const dir = (name: string, entries: object[]) => ({
		isDirectory: true,
		name,
		createReader() {
			const left = [...entries];
			// Like Chrome: never everything at once.
			return { readEntries: (done: (e: object[]) => void) => done(left.splice(0, 100)) };
		},
	});
	const many = Array.from({ length: 250 }, (_, i) => leaf(`f${i}.json`));
	const top = dir("top", [...many, dir("inner", [leaf("deep.json")])]) as unknown as FileSystemDirectoryEntry;
	const found = names((await filesIn(top)) ?? []);
	assert.equal(found.length, 251);
	assert.ok(found.includes("deep.json"));
	// Half a history would look like a whole one.
	const disk = Array.from({ length: 60 }, (_, i) => dir(`d${i}`, many.slice(0, 100)));
	assert.equal(await filesIn(dir("disk", disk) as unknown as FileSystemDirectoryEntry), null);
	const full = Array.from({ length: 5000 }, (_, i) => leaf(`f${i}.json`));
	assert.equal((await filesIn(dir("full", full) as unknown as FileSystemDirectoryEntry))?.length, 5000);
});

test("the first day is one of a play that counts", async () => {
	await importFile(
		file("a.json", [
			entry(at(2015, 3, 4), "Private", "A", 200_000, { incognito_mode: true }),
			entry(at(2024, 7, 5), "One"),
		]),
	);
	assert.equal(await firstPlayAt(), at(2015, 3, 4));
	setSetting("countPrivate", false);
	try {
		assert.equal(await firstPlayAt(), at(2024, 7, 5));
	} finally {
		setSetting("countPrivate", true);
	}
});

test("new plays are found by their place, also between old ones and at the same second", async () => {
	const t = at(2021, 5, 1);
	await importFile(file("a.json", [entry(t, "A1"), entry(at(2023, 5, 1), "A2")]));
	const r = await importFile(
		file("b.json", [entry(t, "B1"), entry(at(2022, 5, 1), "B2"), entry(at(2023, 6, 1), "B3")]),
	);
	assert.equal(r.imported, 3);
	assert.deepEqual(
		(await importSummary(r.imported)).years.map((y) => [y.year, y.plays, y.added]),
		[
			[2021, 2, 1],
			[2022, 1, 1],
			[2023, 2, 1],
		],
	);
});

test("a folder with nothing in it says so, but never over a running import", async () => {
	const run = startImport([file("a.json", [entry(at(2021, 5, 1), "A")]) as unknown as File]);
	refuseImport("nothing");
	assert.equal(importState().outcome, null);
	await run;
	assert.equal(importState().outcome?.added, 1);
	refuseImport("nothing");
	assert.deepEqual([importState().outcome?.tone, importState().outcome?.text], ["error", "nothing"]);
});
