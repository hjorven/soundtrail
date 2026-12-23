/** The fast copy of the history: the same rows as the database, and never an old one. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { storedHistory } from "../src/shared/providers/local/stored-history";
import { periodWindow } from "../src/shared/providers/periods";
import { setSetting } from "../src/shared/settings/registry";
import {
	addPlayEvent,
	bulkAddPlayEvents,
	clearPlayEvents,
	forEachPlayEventChunk,
	lastWriteAt,
	recentPlayEvents,
	updatePlaytime,
} from "../src/shared/storage/play-events";
import { v3Get, v3Put } from "../src/shared/storage/v3-db";
import { clearImported } from "../src/shared/storage/wipe";
import type { PlayEvent } from "../src/shared/types/play-event";
import { at, entry, file } from "./helpers";

type Read = typeof forEachPlayEventChunk;
async function read(from: Read, start = 0, end = Number.MAX_SAFE_INTEGER) {
	const out: Omit<PlayEvent, "id">[] = [];
	await from(start, end, (rows) => {
		out.push(...rows.map(({ id: _id, ...row }) => row));
	});
	return out;
}
const same = async (start?: number, end?: number) => {
	const rows = await read(forEachPlayEventChunk, start, end);
	assert.deepEqual(await read(storedHistory.forEachPlayEventChunk, start, end), rows);
	return rows.length;
};
const saved = () => v3Get<{ stamp: string; start: Float64Array }>("meta", "fast-history");
/** The copy is written behind the answer's back. */
async function settled() {
	for (let i = 0; i < 100 && !(await saved()); i++) await new Promise((r) => setTimeout(r, 5));
	const copy = await saved();
	assert.ok(copy, "the copy was saved");
	return copy;
}

const row = (i: number, extra: Partial<PlayEvent> = {}): PlayEvent => ({
	trackUri: `spotify:track:${i % 7}`,
	trackName: `Song ${i % 7}`,
	artistName: `Artist ${i % 3}`,
	artistUri: `listening-stats:artist:${i % 3}`,
	albumName: "",
	albumUri: "",
	durationMs: 0,
	playedMs: 100_000 + i,
	startedAt: at(2024, 1, 1) + Math.floor(i / 2) * 60_000,
	endedAt: at(2024, 1, 1) + i * 61_000,
	type: i % 5 ? "play" : "skip",
	...extra,
});

beforeEach(async () => {
	await clearImported();
	setSetting("countPrivate", true);
	setSetting("thresholdMs", 30_000);
});

test("fast history: every row and field, in the same order, for any span", async () => {
	const odd = [row(6000, { incognito: true }), row(6001, { type: undefined, albumArt: "https://i.scdn.co/image/a" })];
	await bulkAddPlayEvents([...Array.from({ length: 5001 }, (_, i) => row(i)), ...odd]);
	assert.equal(await same(), 5003);
	const t = at(2024, 1, 1);
	assert.equal(await same(t + 60_000, t + 120_000), 2);
	assert.equal(await same(t + 1, t + 1), 0);
	assert.equal(await same(t + 9e9, t + 9.1e9), 0);
	const plain = (rows: PlayEvent[]) => rows.map(({ id: _id, ...r }) => r);
	assert.deepEqual(plain(await storedHistory.recentPlayEvents(9)), plain(await recentPlayEvents(9)));
	assert.equal((await storedHistory.recentPlayEvents(9999)).length, 5003);
	assert.equal(await storedHistory.newestStart(), row(6001).startedAt);
});

test("fast history: import, single writes and deletes are seen at once", async () => {
	assert.equal(await same(), 0);
	await importFile(file("a.json", [entry(at(2024, 3, 1), "Eins"), entry(at(2024, 3, 2), "Zwei")]));
	assert.equal(await same(), 2);
	await importFile(file("b.json", [entry(at(2024, 3, 3), "Drei")]));
	assert.equal(await same(), 3);
	const id = await addPlayEvent(row(1));
	assert.equal(await same(), 4);
	await updatePlaytime(id as number, 7, 8);
	assert.equal(await same(), 4);
	await clearPlayEvents();
	assert.equal(await same(), 0);
});

test("fast history: another play threshold gives new imports other skips, stored rows keep theirs", async () => {
	const short = (d: number) => entry(at(2024, 3, d), `Kurz${d}`, "A", 20_000);
	await importFile(file("a.json", [short(1)]));
	await same();
	setSetting("thresholdMs", 10_000);
	assert.equal(await same(), 1);
	await importFile(file("b.json", [short(2)]));
	assert.deepEqual(
		(await read(storedHistory.forEachPlayEventChunk)).map((e) => e.type),
		["skip", "play"],
	);
});

test("fast history: a saved copy is only used for exactly the stored rows", async () => {
	await bulkAddPlayEvents([row(1), row(2)]);
	await same();
	const copy = await settled();
	assert.equal(copy.start.length, 2);
	// Another state, another shape, or a row that came in without a trace: made again from the rows.
	const { shared } = copy as typeof copy & { shared: unknown[] };
	for (const wrong of [
		{ stamp: "1|" },
		{ version: 0 },
		{},
		{ shared, start: copy.start.slice(0, 1) },
		{ shared, start: copy.start.slice().reverse() },
	]) {
		await clearPlayEvents();
		await bulkAddPlayEvents([row(1), row(2)]);
		await v3Put("meta", { ...copy, stamp: `${lastWriteAt()}|`, shared: [], ...wrong }, "fast-history");
		assert.equal(await same(), 2);
	}
});

test("fast history: deleting the import deletes the copy, also one that is just being made", async () => {
	await bulkAddPlayEvents([row(1), row(2)]);
	await same();
	await settled();
	await clearImported();
	assert.equal(await saved(), undefined);
	// The page reads again right after: an empty history leaves no copy either.
	await same();
	await new Promise((r) => setTimeout(r, 50));
	assert.equal(await saved(), undefined);
	await bulkAddPlayEvents(Array.from({ length: 3000 }, (_, i) => row(i)));
	const reading = read(storedHistory.forEachPlayEventChunk);
	await clearImported();
	await reading.catch(() => {});
	await new Promise((r) => setTimeout(r, 50));
	assert.equal(await saved(), undefined);
});

test("fast history: an entry added later is in a window that was already asked for", async () => {
	const window = periodWindow("all-time", Date.now());
	const plays = async () => (await localProvider.summary?.({ window, rank: "streams", limit: 1 }))?.plays;
	await bulkAddPlayEvents([row(1)]);
	assert.equal(await plays(), 1);
	await bulkAddPlayEvents([row(9999)]);
	assert.equal(await plays(), 2);
});
