/**
 * What a row counts as is decided once, so a sentence that names the threshold has to fit the rows.
 * Expected numbers are written down by hand from the made-up files.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { EVENTS, emit } from "../src/shared/constants/events";
import { applySettings, importFile, importFiles } from "../src/shared/io/import";
import { knownLimits, storedLimits } from "../src/shared/providers/local/stored-limits";
import { resetSetting, SETTINGS } from "../src/shared/settings/registry";
import { clearDataTrail } from "../src/shared/storage/data-trail";
import { allPlayEvents, clearPlayEvents, countPlaysAndSkips } from "../src/shared/storage/play-events";
import { importState, privateText, refuseImport, startImport } from "../src/web/ui/import-store";
import { limitText } from "../src/web/ui/play-limit";
import { at, entry, file } from "./helpers";

const DE = process.env.TEST_LANG === "de";
const DAY = 86_400_000;
const START = at(2024, 5, 1, 10);

/** A row as the desktop app records it, with the length of the song and an artist id. */
const recorded = (start: number, name: string, seconds: number, type: "play" | "skip" = "play") => {
	const e = entry(start, name, "A", seconds * 1000);
	return {
		trackUri: e.spotify_track_uri,
		trackName: name,
		artistName: "A",
		artistUri: `spotify:artist:${"a".repeat(22)}`,
		albumName: "Album",
		albumUri: `spotify:album:${"b".repeat(22)}`,
		durationMs: 200_000,
		playedMs: seconds * 1000,
		startedAt: start,
		endedAt: start + seconds * 1000,
		type,
	};
};
const backup = (events: object[], thresholdMs?: number) =>
	file("desktop.json", {
		format: "listening-stats",
		version: 3,
		events,
		settings: thresholdMs === undefined ? {} : { [SETTINGS.thresholdMs.key]: String(thresholdMs) },
	});
const outcomeOf = async (...files: ReturnType<typeof file>[]) => {
	await startImport(files as unknown as File[]);
	const { outcome } = importState();
	assert.ok(outcome);
	return outcome;
};
/** What the start page and Sources may name. */
const named = async () => limitText(await storedLimits());

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
	resetSetting("thresholdMs");
	resetSetting("thresholdMode");
	resetSetting("countPrivate");
});

/* ---------------- the threshold that is named ---------------- */

test("a Spotify export is counted from 30 s on, and says so", async () => {
	const o = await outcomeOf(
		file("a.json", [
			entry(START, "Long", "A", 30_000),
			entry(START + DAY, "Short", "A", 29_999),
			entry(START + 2 * DAY, "Short", "A", 4000),
		]),
	);
	assert.match(o.text, DE ? /2 Skips unter 30\u00a0s nicht gezählt/ : /2 skips under 30 s not counted/);
	assert.equal(await named(), "30");
});

test("a desktop backup counted from 5 s on: 30 s is named nowhere", async () => {
	const events = Array.from({ length: 10 }, (_, i) => recorded(START + i * DAY, `S${i}`, i < 4 ? 180 : 10));
	events.push(recorded(START + 20 * DAY, "S20", 3, "skip"));
	const o = await outcomeOf(backup(events, 5000));
	assert.equal(o.added, 10);
	assert.match(o.text, DE ? /1\u00a0Skip nicht gezählt/ : /1 skip not counted/);
	assert.doesNotMatch(o.text, /30/);
	assert.equal(await named(), null);
});

test("a desktop backup counted from 60 s on: its skips of 45 s are not called shorter than 30 s", async () => {
	const events = [recorded(START, "Long", 180), recorded(START + DAY, "Half", 45, "skip")];
	const o = await outcomeOf(backup(events, 60_000));
	assert.match(o.text, DE ? /1\u00a0Skip nicht gezählt/ : /1 skip not counted/);
	assert.equal(await named(), null);
	await clearPlayEvents();
	const only = await outcomeOf(backup(events.slice(1), 60_000));
	assert.equal(
		only.text,
		DE
			? "desktop.json enthält nur Skips, daher gibt es keine Plays zu zeigen."
			: "desktop.json only has skips, so there are no plays to show.",
	);
});

test("another threshold taken over from a backup doesn't change what is said about older plays", async () => {
	await importFile(file("a.json", [entry(START, "Long"), entry(START + DAY, "Mid", "A", 20_000)]));
	assert.equal(await named(), "30");
	const r = await importFile(backup([recorded(START + 9 * DAY, "New", 10)], 5000));
	applySettings(r.settingsLeft);
	assert.equal(await named(), null);
	// Only plays from that backup: now the new threshold is the one that was used.
	await clearPlayEvents();
	await importFile(backup([recorded(START, "New", 10), recorded(START + DAY, "Tap", 3, "skip")]));
	assert.equal(await named(), "5");
});

test("several files: the shortest play and the longest skip of all of them decide what is named", async () => {
	const files = {
		short: backup([recorded(START, "Short", 10), recorded(START + DAY, "Tap", 3, "skip")]),
		long: backup([recorded(START + 5 * DAY, "Long", 180), recorded(START + 6 * DAY, "Tap", 4, "skip")]),
		half: backup([recorded(START + 9 * DAY, "Far", 180), recorded(START + 10 * DAY, "Half", 45, "skip")]),
	};
	for (const [first, second] of [
		[files.short, files.long],
		[files.long, files.short],
		[files.half, files.long],
		[files.long, files.half],
	]) {
		await clearPlayEvents();
		assert.doesNotMatch((await outcomeOf(first, second)).text, /30/);
	}
	await clearPlayEvents();
	assert.match((await outcomeOf(files.long)).text, /30/);
});

test("limits read while an import writes are not kept", async () => {
	await importFile(file("a.json", [entry(START, "Long")]));
	const reading = storedLimits();
	emit(EVENTS.PLAY_RECORDED);
	await reading;
	assert.equal(knownLimits(), null);
	const again = await storedLimits();
	assert.equal(knownLimits(), again);
});

/* ---------------- plays that don't count ---------------- */

test("private plays that are left out are part of the result, skips are not", async () => {
	const secret = { incognito_mode: true };
	const a = [
		entry(START, "Open"),
		entry(START + DAY, "P1", "A", 200_000, secret),
		entry(START + 2 * DAY, "P2", "A", 200_000, secret),
		entry(START + 3 * DAY, "P3", "A", 5000, secret),
	];
	const o = await outcomeOf(file("a.json", a.slice(0, 2)), file("b.json", a.slice(2)));
	assert.equal(o.added, 3);
	assert.equal(
		privateText(o, false),
		DE
			? "2\u00a0der neuen Plays sind aus Private Sessions und zählen nicht mit."
			: "2 of the new plays are from private sessions and don't count.",
	);
	assert.equal(privateText(o, true), "");
	assert.equal(privateText(await outcomeOf(file("a.json", a)), false), "", "nothing new, nothing to say");
});

/* ---------------- two results, two answers ---------------- */

test("two imports that end with the same words are two results", async () => {
	const first = await outcomeOf(file("a.json", [entry(START, "One")]));
	const second = await outcomeOf(file("b.json", [entry(at(2022, 1, 1, 9), "Two")]));
	assert.equal(first.text, second.text);
	assert.notEqual(first.id, second.id);
});

test("a folder that can't be taken gets the same answer during an import as a file", async () => {
	const run = startImport([file("a.json", [entry(START, "One")])] as unknown as File[]);
	refuseImport("empty folder");
	assert.equal(importState().refused, true);
	await run;
	assert.equal(importState().outcome?.added, 1);
	assert.equal(importState().refused, false);
});

/* ---------------- where a recording begins ---------------- */

/** One 40 s song on repeat, 200 times. */
const loop = Array.from({ length: 200 }, (_, i) => START + i * 40_000);
const exported = file(
	"export.json",
	loop.map((t) => entry(t, "Loop", "A", 40_000)),
);
/** The desktop app notes a start up to 3 s later than Spotify. */
const taped = (from: number, to: number) =>
	backup(loop.slice(from, to).map((t, i) => recorded(t + (i % 4) * 1000, "Loop", 40)));

test("a song on repeat, recorded only in part: 200 plays in either order, and none twice", async () => {
	for (const [from, to] of [
		[100, 200],
		[0, 100],
		[50, 150],
	])
		for (const files of [
			[taped(from, to), exported],
			[exported, taped(from, to)],
		]) {
			await clearPlayEvents();
			for (const f of files) await importFile(f);
			assert.deepEqual(
				await countPlaysAndSkips(),
				{ plays: 200, skips: 0 },
				`${from} to ${to}, ${files[0].name} first`,
			);
			for (const f of files) assert.equal((await importFile(f)).imported, 0, "again");
			await clearPlayEvents();
			assert.equal((await importFiles(files)).imported, 200, "picked together");
		}
});

test("a play that was paused, or split in two by Spotify, still counts once", async () => {
	// Recorded with a pause of 60 s; Spotify only notes the end and the time heard.
	await importFile(backup([{ ...recorded(START, "Song", 40), endedAt: START + 100_000 }]));
	assert.equal((await importFile(file("a.json", [entry(START + 60_000, "Song", "A", 40_000)]))).duplicates, 1);
	// Two entries for one recorded play.
	const parts = [entry(START + 1000, "Song", "A", 45_000), entry(START + 50_000, "Song", "A", 45_000)];
	assert.equal((await importFile(file("b.json", parts))).duplicates, 2);
	assert.equal((await allPlayEvents()).length, 1);
	// A short entry in between ran at another time too, so it says nothing about the paused play.
	await clearPlayEvents();
	await importFile(backup([recorded(START, "Song", 40)]));
	const after = [entry(START + 45_000, "Song", "A", 5000), entry(START + 60_000, "Song", "A", 40_000)];
	assert.equal((await importFile(file("c.json", after))).duplicates, 2);
});
