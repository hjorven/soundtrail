/** The import's report names the right reason, and a backup or table brings back what it was made from. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { artStatus, resetArtMemory } from "../src/shared/enrichment/art";
import { enrichArtists } from "../src/shared/enrichment/artists";
import { withArt } from "../src/shared/enrichment/with-art";
import { buildCsvExport, buildJsonExport } from "../src/shared/io/export";
import { applySettings, importFile, importFiles, playThreshold } from "../src/shared/io/import";
import { HttpError } from "../src/shared/net/http";
import { connectErrorText } from "../src/shared/providers/connections";
import type { Provider } from "../src/shared/providers/types";
import { getSetting, resetSetting, SETTINGS, setSetting } from "../src/shared/settings/registry";
import { clearDataTrail } from "../src/shared/storage/data-trail";
import {
	allPlayEvents,
	bulkAddPlayEvents,
	clearPlayEvents,
	countPlaysAndSkips,
} from "../src/shared/storage/play-events";
import { importState, startImport } from "../src/web/ui/import-store";
import { at, entry, file, zip } from "./helpers";

const DE = process.env.TEST_LANG === "de";
const AUDIO = "Streaming_History_Audio_";
const json = JSON.stringify;
const outcomeOf = async (...files: ReturnType<typeof file>[]) => {
	await startImport(files as unknown as File[]);
	const { outcome } = importState();
	assert.ok(outcome);
	return outcome;
};
const CHOICES = ["soundtrail:motion", "soundtrail:sound", "soundtrail:compare-with"];
const forget = () => {
	for (const k of CHOICES) localStorage.removeItem(k);
	resetSetting("thresholdMs");
	resetSetting("thresholdMode");
};

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
	forget();
});

/* ---------------- what was left out, and why ---------------- */

test("music with 0 s, podcasts, audiobooks, videos and entries without a title are told apart", async () => {
	const day = (d: number) => at(2024, 1, d);
	const audio = [
		entry(day(1), "Song"),
		entry(day(2), "Silent", "A", 0),
		entry(day(3), "Silent", "A", 0),
		entry(day(4), null),
		entry(day(5), null, "", 0, { episode_name: "Pod" }),
		entry(day(6), null, "", 90_000, { audiobook_title: "Book", audiobook_uri: "spotify:show:1" }),
	];
	const video = [
		entry(day(7), "Clip"),
		entry(day(8), "Clip", "A", 0),
		entry(day(9), null, "", 9_000, { spotify_episode_uri: "x" }),
	];
	const r = await importFiles([file(`${AUDIO}2024.json`, audio), file("Streaming_History_Video_2024.json", video)]);
	assert.deepEqual([r.imported, r.ignored, r.errors], [1, 8, 0]);
	assert.deepEqual(r.files[0].leftOut, { silent: 2, untitled: 1, podcast: 1, audiobook: 1 });
	assert.deepEqual(r.files[1].leftOut, { video: 2, podcast: 1 });
});

test("a file with nothing to count says what is in it", async () => {
	const silent = [1, 2, 3].map((d) => entry(at(2024, 1, d), "Song", "A", 0));
	const a = await outcomeOf(file("a.json", silent));
	assert.equal(a.tone, "error");
	assert.doesNotMatch(a.text, /odcast/);
	assert.match(a.text, DE ? /3 Einträge mit 0\u00a0s/ : /3 entries with 0 s/);
	const b = await outcomeOf(file("a.json", [entry(at(2024, 1, 1), null, "", 9_000, { episode_name: "Pod" })]));
	assert.match(b.text, DE ? /nur Podcasts, Hörbücher oder Videos/ : /only podcasts, audiobooks or videos/);
});

/* ---------------- file names ---------------- */

test("a history file with another ending is read, and a video file stays a video file", async () => {
	const one = (y: number) => json([entry(at(y, 1, 1), "Song")]);
	const files = [
		file(`${AUDIO}2022_0.json.txt`, one(2022)),
		file("renamed", one(2023)),
		file("Streaming_History_Video_2021.json.txt", one(2021)),
	];
	const r = await importFiles(files);
	assert.deepEqual(
		r.files.map((f) => [f.status, f.imported]),
		[
			["read", 1],
			["read", 1],
			["read", 0],
		],
	);
	await clearPlayEvents();
	const packed = await importFile(
		file(
			"a.zip",
			zip([
				[`${AUDIO}2022_0.json.txt`, one(2022)],
				["Streaming_History_Video_2021.json.txt", one(2021)],
			]),
		),
	);
	assert.deepEqual([packed.imported, packed.ignored], [1, 1]);
	await clearPlayEvents();
	await importFile(file("a.json", one(2022)));
	const table = await buildCsvExport();
	await clearPlayEvents();
	assert.equal((await importFile(file("plays.csv.txt", table))).imported, 1);
	assert.equal((await importFile(file("plays", table))).duplicates, 1);
});

test("a file that can't be read is no full success, a PDF or a hidden file beside the history is", async () => {
	const good = file(`${AUDIO}2023.json`, [entry(at(2023, 1, 1), "Song")]);
	const part = await outcomeOf(good, file("2022.txt", "nothing in here"));
	assert.equal(part.tone, "part");
	assert.equal(part.result?.files[1].status, "failed");
	const whole = await outcomeOf(good, file("ReadMe.pdf", "%PDF"), file("._Streaming_History_Audio_2023.json", "\0"));
	assert.equal(whole.tone, "ok");
	assert.deepEqual(
		whole.result?.files.map((f) => f.status),
		["read", "skipped", "skipped"],
	);
});

/* ---------------- the same song again within 90 s ---------------- */

test("a song on repeat across two imports: both plays, and importing again changes nothing", async () => {
	const start = at(2024, 3, 3, 9);
	// 40 s each, back to back; Spotify's end times are whole seconds, so they can overlap by a part of one.
	const loop = [0, 39_400, 79_000, 118_500].map((ms) => entry(start + ms, "Short", "A", 40_000));
	const a = file("a.json", loop.slice(0, 2));
	const b = file("b.json", loop.slice(2));
	assert.equal((await importFile(a)).imported, 2);
	assert.deepEqual(await importFile(b).then((r) => [r.imported, r.duplicates]), [2, 0]);
	for (const again of [[a], [b], [a, b], [file("all.json", loop)]])
		assert.equal((await importFiles(again)).imported, 0);
	assert.deepEqual(await countPlaysAndSkips(), { plays: 4, skips: 0 });
});

test("importing again with another play threshold adds nothing", async () => {
	const start = at(2024, 3, 3, 9);
	const f = file("a.json", [entry(start, "Song", "A", 10_000), entry(start + 11_000, "Song", "A", 200_000)]);
	assert.deepEqual(await importFile(f).then((r) => [r.imported, r.skips]), [2, 1]);
	localStorage.setItem(SETTINGS.thresholdMs.key, "5000");
	assert.deepEqual(await importFile(f).then((r) => [r.imported, r.duplicates]), [0, 2]);
});

test("a play the desktop app recorded itself keeps the 90 second rule", async () => {
	const start = at(2024, 3, 3, 9);
	const e = entry(start + 60_000, "Song", "A", 40_000);
	await bulkAddPlayEvents([
		{
			trackUri: e.spotify_track_uri as string,
			trackName: "Song",
			artistName: "A",
			artistUri: "spotify:artist:1",
			albumName: "",
			albumUri: "",
			durationMs: 40_000,
			playedMs: 40_000,
			startedAt: start,
			endedAt: start + 40_000,
		},
	]);
	assert.deepEqual(await importFile(file("a.json", [e])).then((r) => [r.imported, r.duplicates]), [0, 1]);
});

test("backups of the desktop app picked together are one history in parts", async () => {
	const start = at(2024, 3, 3, 9);
	const part = (from: number) =>
		file("b.json", {
			format: "listening-stats",
			version: 3,
			events: [{ trackName: "Short", artistName: "A", durationMs: 40_000, playedMs: 40_000, startedAt: from }],
		});
	const r = await importFiles([part(start), part(start + 40_000), part(start)]);
	assert.deepEqual([r.imported, r.duplicates], [2, 1]);
});

/* ---------------- songs without an artist ---------------- */

test("a song without an artist gets a named one, and nobody looks that name up", async () => {
	const f = file("a.json", [entry(at(2024, 1, 1), "Demo tape", ""), entry(at(2024, 1, 2), "Demo tape", "  ")]);
	await importFile(f);
	const name = DE ? "Unbekannter Künstler" : "Unknown artist";
	assert.deepEqual(
		(await allPlayEvents()).map((e) => e.artistName),
		[name, name],
	);
	assert.equal((await importFile(f)).imported, 0);
	// Genres: only the other artist is asked about.
	await importFile(file("b.json", [entry(at(2024, 1, 3), "Song", "Nova")]));
	const asked: string[] = [];
	const ask = async (uri: string, who: string) => {
		asked.push(who);
		return { uri, name: who, genres: [], imageUrl: null, updatedAt: Date.now() };
	};
	setSetting("genresViaStatsFm", true);
	await enrichArtists(undefined, async () => [], ask, { gapMs: 0 });
	setSetting("genresViaStatsFm", false);
	assert.deepEqual(asked, ["Nova"]);
	// Pictures: the same.
	const real = globalThis.fetch;
	globalThis.fetch = () => new Promise(() => {});
	try {
		const shown = [{ name }, { name: "Nova" }];
		await withArt({ topArtists: async () => shown } as unknown as Provider).topArtists?.({} as never);
		assert.equal((await artStatus()).open, 1);
	} finally {
		resetArtMemory();
		globalThis.fetch = real;
	}
});

/* ---------------- zip files ---------------- */

const HISTORY: [string, string][] = [["My Data/Streaming_History_Audio_2024.json", json([entry(at(2024, 1, 1), "Z")])]];

test("a zip with a password says so", async () => {
	const locked = (bytes: Uint8Array) => {
		const b = Buffer.from(bytes);
		for (let p = b.indexOf("PK\x01\x02", 0, "latin1"); p >= 0; p = b.indexOf("PK\x01\x02", p + 4, "latin1"))
			b.writeUInt16LE(1, p + 8);
		return new Uint8Array(b);
	};
	await assert.rejects(importFile(file("a.zip", locked(zip(HISTORY)))), {
		message: DE
			? "Die Zip hat ein Passwort. Entpack sie und wähl die Dateien darin aus."
			: "The zip has a password. Unpack it and pick the files inside.",
	});
});

test("a zip with a Zip64 table of contents is read, a broken one is refused", async () => {
	const plain = Buffer.from(zip(HISTORY));
	const end = plain.length - 22;
	const start = plain.readUInt32LE(end + 16);
	const entry64 = Buffer.from(plain.subarray(start, end));
	// Sizes and place move to the extra field.
	const extra = Buffer.alloc(28);
	extra.writeUInt16LE(1, 0);
	extra.writeUInt16LE(24, 2);
	extra.writeBigUInt64LE(BigInt(entry64.readUInt32LE(24)), 4);
	extra.writeBigUInt64LE(BigInt(entry64.readUInt32LE(20)), 12);
	extra.writeBigUInt64LE(BigInt(entry64.readUInt32LE(42)), 20);
	entry64.writeUInt32LE(0xffffffff, 20);
	entry64.writeUInt32LE(0xffffffff, 24);
	entry64.writeUInt32LE(0xffffffff, 42);
	entry64.writeUInt16LE(28, 30);
	const record = Buffer.alloc(56);
	record.writeUInt32LE(0x06064b50, 0);
	record.writeBigUInt64LE(1n, 24);
	record.writeBigUInt64LE(1n, 32);
	record.writeBigUInt64LE(BigInt(entry64.length + 28), 40);
	record.writeBigUInt64LE(BigInt(start), 48);
	const locator = Buffer.alloc(20);
	locator.writeUInt32LE(0x07064b50, 0);
	locator.writeBigUInt64LE(BigInt(start + entry64.length + 28), 8);
	const tail = Buffer.from(plain.subarray(end));
	tail.writeUInt16LE(0xffff, 8);
	tail.writeUInt16LE(0xffff, 10);
	tail.writeUInt32LE(0xffffffff, 16);
	const build = () => new Uint8Array(Buffer.concat([plain.subarray(0, start), entry64, extra, record, locator, tail]));
	assert.equal((await importFile(file("a.zip", build()))).imported, 1);
	record.writeUInt32LE(0, 0);
	await assert.rejects(importFile(file("a.zip", build())), DE ? /beschädigt/ : /damaged/);
});

test("other files in the zip don't count against the limit, and folders with a backslash are folders", async () => {
	const many: [string, string][] = Array.from({ length: 208 }, (_, i) => [`photo ${i}.jpg`, "x"]);
	assert.equal((await importFile(file("a.zip", zip([...many, ...HISTORY])))).imported, 1);
	await clearPlayEvents();
	const windows = HISTORY.map(([n, t]): [string, string] => [n.replace("/", "\\"), t]);
	const r = await importFile(file("a.zip", zip(windows)));
	assert.deepEqual([r.imported, r.files[0].name], [1, "Streaming_History_Audio_2024.json"]);
});

/* ---------------- backups ---------------- */

const event = { trackName: "T", artistName: "A", startedAt: at(2024, 1, 1), playedMs: 60_000 };
const backupWith = (settings: Record<string, string>) =>
	file("b.json", { format: "listening-stats", version: 3, settings, events: [event] });

test("a backup with another play threshold asks first, and taking it over works", async () => {
	const { key } = SETTINGS.thresholdMs;
	const r = await importFile(backupWith({ [key]: "5000" }));
	assert.equal(playThreshold(), 30_000);
	assert.deepEqual(r.settingsLeft, [{ name: "thresholdMs", current: 30_000, saved: 5_000, sends: false }]);
	assert.equal(r.settings, 0);
	applySettings(r.settingsLeft);
	assert.equal(playThreshold(), 5_000);
	// The same value again is nothing to ask about.
	assert.deepEqual((await importFile(backupWith({ [key]: "5000" }))).settingsLeft, []);
	forget();
	// Percent of a song's length means 30 s here, which is what counts anyway.
	const p = await importFile(backupWith({ [key]: "5000", [SETTINGS.thresholdMode.key]: "percent" }));
	assert.deepEqual([p.settingsLeft, p.settings, getSetting("thresholdMode")], [[], 0, "seconds"]);
});

test("a backup brings back animations, sound and who you compare with", async () => {
	await importFile(file("a.json", [entry(at(2024, 1, 1), "Song")]));
	const mine = ["off", "on", "me:this-year~y2025"];
	CHOICES.forEach((k, i) => void localStorage.setItem(k, mine[i]));
	const backup = json(await buildJsonExport());
	const now = () => CHOICES.map((k) => localStorage.getItem(k));
	forget();
	const heard: string[] = [];
	for (const k of CHOICES) addEventListener(k, () => heard.push(k), { once: true });
	const r = await importFile(file("b.json", backup));
	assert.deepEqual(now(), mine);
	assert.deepEqual(r.settingsRestored, ["motion", "sound", "compareWith"]);
	assert.deepEqual(heard, CHOICES);
	// What was chosen here stays, and is asked about.
	const here = ["on", "off", "me:this-month~last-month"];
	CHOICES.forEach((k, i) => void localStorage.setItem(k, here[i]));
	const other = await importFile(file("b.json", backup));
	assert.deepEqual(now(), here);
	assert.deepEqual(
		other.settingsLeft.map((d) => d.name),
		["motion", "sound", "compareWith"],
	);
	applySettings(other.settingsLeft);
	assert.deepEqual(now(), mine);
});

test("a name that would be sent to ListenBrainz is only taken over after a yes, and nonsense never", async () => {
	const [motion, sound, partner] = CHOICES;
	const r = await importFile(backupWith({ [partner]: "lb:nova", [motion]: "sideways", [sound]: "" }));
	assert.deepEqual(r.settingsLeft, [{ name: "compareWith", current: "", saved: "lb:nova", sends: true }]);
	assert.deepEqual(
		CHOICES.map((k) => localStorage.getItem(k)),
		[null, null, null],
	);
	const bad = await importFile(backupWith({ [partner]: "<img src=x>" }));
	assert.deepEqual([bad.settingsLeft, bad.settings], [[], 0]);
});

test("a table (CSV) keeps private sessions, and without any it has the old columns", async () => {
	await importFile(file("a.json", [entry(at(2024, 1, 1), "Open")]));
	const old = await buildCsvExport();
	assert.match(old, /^Track,Artist,.*,Album URI,Album Art\n/);
	await importFile(file("b.json", [entry(at(2024, 1, 2), "Secret", "A", 60_000, { incognito_mode: true })]));
	const table = await buildCsvExport();
	const marks = async () => (await allPlayEvents()).map((e) => [e.trackName, e.incognito]);
	const want = [
		["Open", undefined],
		["Secret", true],
	];
	assert.deepEqual(await marks(), want);
	await clearPlayEvents();
	assert.equal((await importFile(file("t.csv", table))).errors, 0);
	assert.deepEqual(await marks(), want);
	await clearPlayEvents();
	assert.equal((await importFile(file("t.csv", old))).imported, 1);
});

/* ---------------- connecting ---------------- */

test("a private Last.fm profile isn't told to try again later", () => {
	const text = connectErrorText(new HttpError("private", "Turn that off."), "Last.fm");
	assert.match(text, /^Turn that off\. /);
	assert.doesNotMatch(text, /later|später|key/i);
});
