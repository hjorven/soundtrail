/** A play with a long pause, recorded by the desktop app and named in Spotify's export: once, in any order. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { clockOffsets } from "../src/shared/io/clock-offset";
import { importFile, importFiles } from "../src/shared/io/import";
import { allPlayEvents, clearPlayEvents, countPlaysAndSkips } from "../src/shared/storage/play-events";
import { at, entry, file } from "./helpers";

const START = at(2024, 3, 3, 9);
const MIN = 60_000;
const DAY = 86_400_000;

/** As the desktop app records it: the real start, the real end, and the time heard without the pause. */
const recorded = (start: number, name: string, heard: number, pause = 0) => ({
	trackUri: entry(start, name).spotify_track_uri,
	trackName: name,
	artistName: "A",
	artistUri: `spotify:artist:${"a".repeat(22)}`,
	albumName: "Album",
	albumUri: `spotify:album:${"b".repeat(22)}`,
	durationMs: heard,
	playedMs: heard,
	startedAt: start,
	endedAt: start + heard + pause,
	type: heard < 30_000 ? "skip" : "play",
});
const backup = (events: object[]) => file("desktop.json", { format: "listening-stats", version: 3, events });
/** The same play in Spotify's export: `entry` works out the end from start and time heard, so the pause goes first. */
const exported = (start: number, name: string, heard: number, pause = 0) => entry(start + pause, name, "A", heard);

type File = ReturnType<typeof file>;
/** Backup first, export first, both at once; then everything again, which must add nothing. */
async function everyWay(files: [File, File], check: (way: string) => Promise<void>): Promise<void> {
	const [a, b] = files;
	for (const [way, steps] of Object.entries({
		"backup first": [[a], [b]],
		"export first": [[b], [a]],
		both: [[a, b]],
	})) {
		await clearPlayEvents();
		for (const step of steps) await importFiles(step);
		await check(way);
		for (const f of files) assert.equal((await importFile(f)).imported, 0, `${way}: again`);
	}
}
const heardMs = async () => (await allPlayEvents()).reduce((sum, e) => sum + e.playedMs, 0);

beforeEach(clearPlayEvents);

test("a play with a pause counts once, however long the pause was", async () => {
	for (const seconds of [0, 89, 91, 5 * 60, 30 * 60, 60 * 60 * 60]) {
		const pause = seconds * 1000;
		// Spotify's clock is up to a few seconds off.
		for (const off of [-2000, 0, 2000])
			await everyWay(
				[
					backup([recorded(START, "Song", 200_000, pause)]),
					file("a.json", [exported(START + off, "Song", 200_000, pause)]),
				],
				async (way) => {
					const label = `${seconds} s, ${off} ms off, ${way}`;
					assert.deepEqual(await countPlaysAndSkips(), { plays: 1, skips: 0 }, label);
					assert.equal(await heardMs(), 200_000, label);
				},
			);
	}
});

test("an evening with long pauses: every play once, with the time that was heard", async () => {
	// 60 plays of 6 songs, 3 minutes each; every tenth was paused for 20 minutes.
	const evening: [number, string, number, number][] = [];
	for (let i = 0, t = START; i < 60; i++) {
		const pause = i % 10 === 4 ? 20 * MIN : 0;
		evening.push([t, `Song ${i % 6}`, 3 * MIN, pause]);
		t += 3 * MIN + pause;
	}
	await everyWay(
		[
			backup(evening.map((x) => recorded(...x))),
			file(
				"a.json",
				evening.map((x) => exported(...x)),
			),
		],
		async (way) => {
			assert.deepEqual(await countPlaysAndSkips(), { plays: 60, skips: 0 }, way);
			assert.equal(await heardMs(), 180 * MIN, way);
		},
	);
});

test("the paused play at the edge: the export begins or ends in the pause", async () => {
	const early = recorded(START, "Song", 200_000, 5 * DAY);
	// Older plays of the same song that have nothing to do with it.
	const before = [recorded(START - DAY, "Song", 200_000), recorded(START - 2 * DAY, "Song", 200_000)];
	const e = exported(START, "Song", 200_000, 5 * DAY);
	await everyWay([backup([...before, early]), file("a.json", [e])], async (way) => {
		assert.deepEqual(await countPlaysAndSkips(), { plays: 3, skips: 0 }, way);
	});
});

/** 100 plays of 7 songs, 3 minutes each; every tenth was paused for 5 minutes. `ahead`: the computer's clock. */
function longEvening(ahead: (i: number) => number, from = START) {
	const own: object[] = [];
	const spotify: object[] = [];
	for (let i = 0, t = from; i < 100; i++) {
		const pause = i % 10 === 4 ? 5 * MIN : 0;
		// Both note the end a little differently every time.
		own.push(recorded(t + ahead(i) + (i % 3) * 400, `Song ${i % 7}`, 3 * MIN, pause));
		spotify.push(exported(t, `Song ${i % 7}`, 3 * MIN, pause));
		t += 3 * MIN + pause;
	}
	return { own, spotify };
}

test("the computer's clock is wrong: paused plays still count once", async () => {
	for (const seconds of [-60, -30, -7, 0, 4, 7, 30, 60]) {
		const { own, spotify } = longEvening(() => seconds * 1000);
		await everyWay([backup(own), file("a.json", spotify)], async (way) => {
			assert.deepEqual(await countPlaysAndSkips(), { plays: 100, skips: 0 }, `${seconds} s, ${way}`);
			assert.equal(await heardMs(), 300 * MIN, `${seconds} s, ${way}`);
		});
	}
});

test("a clock that was wrong for a while, and plays from the phone that only the export knows", async () => {
	const parts = [0, 40_000, -20_000].map((ahead, i) => longEvening(() => ahead, START + i * 10 * DAY));
	const phone = parts.flatMap((_, i) =>
		Array.from({ length: 30 }, (_, k) => exported(START + (i * 10 + 5) * DAY + k * 3 * MIN, `Song ${k % 7}`, 3 * MIN)),
	);
	await everyWay(
		[backup(parts.flatMap((p) => p.own)), file("a.json", [...parts.flatMap((p) => p.spotify), ...phone])],
		async (way) => assert.equal((await countPlaysAndSkips()).plays, 390, way),
	);
});

test("a short try right before each play says nothing about the clock", async () => {
	const own: object[] = [];
	const spotify: object[] = [];
	for (let i = 0; i < 10; i++) {
		const t = START + i * 20 * MIN;
		const pause = i % 5 === 2 ? 5 * MIN : 0;
		own.push(recorded(t, `Song ${i}`, 10_000), recorded(t + 15_000, `Song ${i}`, 200_000, pause));
		// The file with the tries is missing.
		spotify.push(exported(t + 15_000, `Song ${i}`, 200_000, pause));
	}
	await everyWay([backup(own), file("a.json", spotify)], async (way) =>
		assert.deepEqual(await countPlaysAndSkips(), { plays: 10, skips: 10 }, way),
	);
});

test("the clocks are only set apart where several plays agree", () => {
	const pairs = (n: number, ahead: number, from = 0) =>
		Array.from({ length: n }, (_, i) => ({ at: from + i * 1000, ahead: ahead + (i % 3) * 100 }));
	assert.equal(clockOffsets(pairs(4, 30_000), 5000), undefined);
	assert.equal(clockOffsets(pairs(5, 30_000), 5000)?.(0), 30_100);
	const both = clockOffsets([...pairs(20, 0), ...pairs(20, 30_000, 100_000)], 5000);
	assert.deepEqual([both?.(2000), both?.(500_000)], [100, 30_100]);
	const scattered = Array.from({ length: 12 }, (_, i) => ({ at: i, ahead: i * 7000 }));
	assert.equal(clockOffsets(scattered, 5000)?.(6), 0);
});

test("the same song later, or another one at that moment, is a play of its own", async () => {
	await importFile(backup([recorded(START, "Song", 200_000, 10 * MIN)]));
	const end = START + 200_000 + 10 * MIN;
	const r = await importFile(
		file("a.json", [
			entry(end - 200_000, "Song"),
			// The next round begins as the paused one ends.
			entry(end, "Song"),
			entry(end - 100_000, "Other", "A", 100_000),
		]),
	);
	assert.deepEqual([r.imported, r.duplicates], [2, 1]);
});

test("two short tries in a row stay two, also when one backup has more than the other", async () => {
	const tries = [recorded(START, "Song", 3000), recorded(START + 3100, "Song", 1500)];
	await importFile(backup(tries.slice(0, 1)));
	assert.equal((await importFile(backup(tries))).imported, 1);
	assert.equal(
		(
			await importFile(
				file(
					"a.json",
					tries.map((x) => entry(x.startedAt, "Song", "A", x.playedMs)),
				),
			)
		).imported,
		0,
	);
});

test("a short song on repeat across the end of the export: nothing is missing at the seam", async () => {
	// The two clocks differ, and there can be a moment of silence between two rounds.
	for (const seconds of [35, 40, 75])
		for (const seam of [1, 100, 199])
			for (const [off, gap] of [
				[0, 0],
				[1500, 0],
				[-1500, 0],
				[0, 1000],
			]) {
				const ms = seconds * 1000;
				const loop = Array.from({ length: 200 }, (_, i) => START + i * (ms + gap));
				await everyWay(
					[
						backup(loop.slice(seam).map((t) => recorded(t + off, "Loop", ms))),
						file(
							"a.json",
							loop.slice(0, seam).map((t) => exported(t, "Loop", ms)),
						),
					],
					async (way) =>
						assert.equal((await countPlaysAndSkips()).plays, 200, `${seconds} s, seam ${seam}, ${off}, ${gap}, ${way}`),
				);
			}
});
