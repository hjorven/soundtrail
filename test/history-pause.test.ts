/** The history only names silences there were. All expected values are worked out by hand from the times below. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { setSetting } from "../src/shared/settings/registry";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { trailDays } from "../src/web/ui/history-core";
import { at, entry, file } from "./helpers";

const MIN = 60_000;
const NINE = at(2026, 12, 22, 9);

beforeEach(clearPlayEvents);
afterEach(async () => {
	setSetting("countPrivate", true);
	await clearPlayEvents();
});

/** [starts, minutes after nine; minutes long; its name; more of the entry] */
type Row = [start: number, length: number, name: string, extra?: object];
const SKIP = { reason_end: "fwdbtn", skipped: true };

/** Oldest first: the name, and the minutes of the pause before it. */
async function trail(rows: Row[], limit = 50) {
	const entries = rows.map(([start, length, name, extra]) =>
		entry(NINE + start * MIN, name, "A", length * MIN, { spotify_track_uri: `spotify:track:${name}`, ...extra }),
	);
	await importFile(file("Streaming_History_Audio_0.json", entries) as unknown as File);
	const plays = trailDays((await localProvider.recent?.({ limit })) ?? []).flatMap((d) => d.plays);
	return plays.map((p) => [p.play.name, p.pause === undefined ? undefined : p.pause / MIN, p.down]).reverse();
}

test("three mixes without a break are one line, and 25 minutes after them are no pause yet", async () => {
	assert.deepEqual(
		await trail([
			[0, 62, "Mix one"],
			[62, 74, "Mix two"],
			[136, 58, "Mix three"],
			[219, 6, "Song"],
		]),
		[
			["Mix one", undefined, undefined],
			["Mix two", undefined, "line"],
			["Mix three", undefined, "line"],
			["Song", undefined, "line"],
		],
	);
});

test("a pause begins where the song ended, and counts from 30 minutes", async () => {
	assert.deepEqual(
		await trail([
			[0, 3, "First"],
			[48, 3, "After 45"],
			[80.9, 3, "After 29.9"],
			[113.9, 3, "After 30"],
		]),
		[
			["First", undefined, undefined],
			["After 45", 45, "dots"],
			["After 29.9", undefined, "line"],
			["After 30", 30, "dots"],
		],
	);
});

test("skips between two plays are no silence; the longest one between them is named", async () => {
	const skips = Array.from({ length: 20 }, (_, i): Row => [4 + i * 2, 0.2, `Skip ${i}`, SKIP]);
	assert.deepEqual(await trail([[0, 3, "Before"], ...skips, [44, 3, "After"]]), [
		["Before", undefined, undefined],
		["After", undefined, "line"],
	]);
	await clearPlayEvents();
	// Quiet from 3 to 40 and from 40.2 to 110: 69.8 minutes, not 107.
	assert.deepEqual(
		(
			await trail([
				[0, 3, "Before"],
				[40, 0.2, "Skip", SKIP],
				[110, 3, "After"],
			])
		)[1],
		["After", 69.8, "dots"],
	);
});

test("a private session that is left out was no silence", async () => {
	setSetting("countPrivate", false);
	const secret = Array.from({ length: 10 }, (_, i): Row => [3 + i * 4, 4, `Secret ${i}`, { incognito_mode: true }]);
	assert.deepEqual(await trail([[0, 3, "Before"], ...secret, [43, 3, "After"]]), [
		["Before", undefined, undefined],
		["After", undefined, "line"],
	]);
});

test("two devices at once: the pause begins when the last of them stopped", async () => {
	assert.deepEqual(
		await trail([
			[0, 90, "Long mix"],
			[10, 3, "On the phone"],
			[60, 3, "Again"],
			[130, 3, "After"],
		]),
		[
			["Long mix", undefined, undefined],
			["On the phone", undefined, "line"],
			["Again", undefined, "line"],
			["After", 40, "dots"],
		],
	);
});

test("a short list names the same pauses as a long one", async () => {
	const rows = Array.from({ length: 12 }, (_, i): Row => [i * 50, 5, `Song ${i}`]);
	const all = await trail(rows);
	assert.deepEqual(
		all.map((x) => x[1]),
		[undefined, ...Array(11).fill(45)],
	);
	const oldest = (await localProvider.recent?.({ limit: 50 }))?.at(-1);
	assert.deepEqual([oldest?.name, oldest?.silence], ["Song 0", undefined]);
	const short = trailDays((await localProvider.recent?.({ limit: 4 })) ?? []).flatMap((d) => d.plays);
	assert.deepEqual(
		short.map((p) => p.pause),
		[45 * MIN, 45 * MIN, 45 * MIN, undefined],
	);
});

test("where nobody knows when a play ended, the time between the starts is kept and marked as such", () => {
	const play = (minute: number) => ({ uri: "", name: "S", artistName: "A", playedAt: NINE + minute * MIN });
	const [newer] = trailDays([play(74), play(0)]).flatMap((d) => d.plays);
	assert.deepEqual([newer.pause, newer.play.silence], [74 * MIN, undefined]);
});
