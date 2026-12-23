/** The sample data stands still while a page is open, however long, and begins anew when it is switched on again. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { demoProvider, setDemo } from "../src/shared/providers/demo/demo-provider";
import { demoStore, restartDemo } from "../src/shared/providers/demo/demo-store";
import { demoDataTrail } from "../src/shared/providers/demo/demo-trail";
import { periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { at } from "./helpers";

const NOON = at(2026, 12, 23, 12);

beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOON });
	restartDemo();
});
afterEach(() => {
	setDemo(false);
	mock.timers.reset();
	restartDemo();
});

const rows = async () => {
	const all: PlayEvent[] = [];
	await demoStore.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (r) => void all.push(...r));
	return all;
};
const plays = async (id: "today" | "all-time") =>
	(await demoProvider.summary?.({ window: periodWindow(id, Date.now()), rank: "streams", limit: 10 }))?.plays ?? -1;

/** What each page says about the same plays. */
async function pages() {
	const song = { name: "Slow Bloom", artist: "Mara Okafor" };
	return {
		home: await plays("all-time"),
		newest: (await demoProvider.recent?.({ limit: 1 }))?.[0].playedAt,
		artist: (await demoProvider.artistDetail?.({ name: song.artist }))?.plays,
		song: (await demoProvider.trackDetail?.(song))?.plays,
		album: (await demoProvider.albumDetail?.(song))?.plays,
		genre: (await demoProvider.genreDetail?.({ name: "electronic" }))?.months.reduce((n, m) => n + m.count, 0),
		trail: (await demoDataTrail())?.entries,
		ruler: (await demoProvider.timeline?.({}))?.firstPlayAt,
	};
}

test("the same plays at noon, in the evening and on the next days, on every page", async () => {
	const all = await rows();
	const real = all.filter((e) => e.type !== "skip");
	const noon = await pages();
	// Counted from the raw rows, not by the pages' own code.
	assert.equal(noon.home, real.length);
	assert.equal(noon.newest, real.at(-1)?.startedAt);
	assert.equal(noon.artist, real.filter((e) => e.artistName === "Mara Okafor").length);
	assert.equal(noon.song, real.filter((e) => e.trackName === "Slow Bloom").length);
	assert.equal(noon.trail, all.length);
	assert.ok((all.at(-1)?.startedAt ?? 0) <= NOON);
	for (const later of [at(2026, 12, 23, 18, 10), at(2026, 12, 24, 0, 5), at(2026, 12, 24, 8), at(2026, 12, 27, 9)]) {
		mock.timers.setTime(later);
		assert.deepEqual(await pages(), noon, new Date(later).toString());
		assert.equal((await rows()).length, all.length);
	}
	assert.equal(await plays("today"), 0);
});

test("switched on again it begins anew, with plays today", async () => {
	setDemo(true);
	const noon = await pages();
	mock.timers.setTime(at(2026, 12, 24, 20));
	// Already on: a click on the same switch changes nothing under an open page.
	setDemo(true);
	assert.deepEqual(await pages(), noon);
	setDemo(false);
	mock.timers.tick(60_000);
	setDemo(true);
	assert.ok((await plays("today")) > 0);
	const { newest = 0 } = await pages();
	assert.ok(newest > at(2026, 12, 24) && newest <= Date.now());
});

test("off and on within a minute it stays the same: answers of that minute are still on the pages", async () => {
	setDemo(true);
	const noon = await pages();
	mock.timers.setTime(at(2026, 12, 23, 21));
	setDemo(false);
	mock.timers.tick(59_000);
	setDemo(true);
	assert.deepEqual(await pages(), noon);
});
