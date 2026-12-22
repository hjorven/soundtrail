/**
 * "Every play a dot" on Home. The histories are built from round numbers, so every expected
 * count follows from the construction and not from the app's code.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { dateColumns, playsPerDot, shareOut } from "../src/shared/providers/local/plays";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { nearestDot, stackDots, stageHeight, stepColumn, stepDot } from "../src/web/ui/dots-core";
import { at } from "./helpers";

const NOW = at(2026, 12, 22, 23, 50);

const play = (startedAt: number, artistName: string, trackName: string, type: "play" | "skip" = "play"): PlayEvent => ({
	trackUri: `spotify:track:${artistName}:${trackName}`,
	trackName,
	artistName,
	artistUri: `listening-stats:artist:${artistName}`,
	albumName: "Album",
	albumUri: "",
	durationMs: 0,
	playedMs: 180_000,
	startedAt,
	endedAt: startedAt + 180_000,
	type,
});

function ask(rows: PlayEvent[], id: PeriodId, limit: number) {
	const sorted = [...rows].sort((a, b) => a.startedAt - b.startedAt);
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (start, end, onChunk) => {
			await onChunk(sorted.filter((r) => r.startedAt >= start && r.startedAt < end));
		},
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const p = makeHistoryProvider(store, "local", "Local");
	assert.ok(p.playDots);
	return p.playDots({ window: periodWindow(id, NOW), rank: "streams", limit });
}

const sum = (v: number[]) => v.reduce((a, n) => a + n, 0);
/** How many dots each column holds. */
const held = (columns: number[], n: number) =>
	Array.from({ length: n }, (_, c) => columns.filter((x) => x === c).length);

test("up to the limit every play is one dot, in its own day, hour and artist", async () => {
	// Every day of December so far: 3 plays of Ann at 8, 2 of Bob at 20, one skip.
	const rows = Array.from({ length: 22 }, (_, i) => i + 1).flatMap((d) => [
		...[0, 5, 10].map((m) => play(at(2026, 12, d, 8, m), "Ann", `Song ${m}`)),
		...[0, 5].map((m) => play(at(2026, 12, d, 20, m), "Bob", `Tune ${m}`)),
		play(at(2026, 12, d, 21), "Cy", "Skipped", "skip"),
	]);
	const d = await ask(rows, "this-month", 2000);
	assert.equal(d.plays, 110);
	assert.equal(d.each, 1);
	assert.equal(d.unit, "day");
	assert.deepEqual(d.counts.date, Array(22).fill(5));
	assert.equal(d.counts.hour[8], 66);
	assert.equal(d.counts.hour[20], 44);
	assert.deepEqual(d.artists, ["Ann", "Bob"]);
	assert.deepEqual(d.counts.artist, [66, 44]);
	assert.deepEqual(held(d.columns.date, 22), d.counts.date);
	assert.equal(d.single?.length, 110);
	d.single?.forEach((p, i) => {
		const when = new Date(p.at);
		assert.equal(d.columns.date[i], when.getDate() - 1);
		assert.equal(d.columns.hour[i], when.getHours());
		assert.equal(d.artists[d.columns.artist[i]], p.artist);
	});
	assert.deepEqual(d.single?.[0], { at: at(2026, 12, 1, 8), song: "Song 0", artist: "Ann" });
});

test("20,000 plays become 2,000 dots of 10, and every column keeps its share", async () => {
	// 100 plays on each of the last 200 days: 50 of A0 at 9, 30 of A1 at 14, 20 of eight others at 22.
	const rows = Array.from({ length: 200 }, (_, ago) => ago).flatMap((ago) =>
		Array.from({ length: 100 }, (_, i) => {
			const [hour, artist] = i < 50 ? [9, "A0"] : i < 80 ? [14, "A1"] : [22, `B${i % 8}`];
			return play(at(2026, 12, 22 - ago, hour, i % 50), artist, `Song ${i}`);
		}),
	);
	const d = await ask(rows, "all-time", 2000);
	assert.equal(d.plays, 20_000);
	assert.equal(d.each, 10);
	assert.equal(d.single, undefined);
	assert.equal(d.columns.date.length, 2000);
	assert.equal(d.unit, "week");
	assert.equal(sum(d.counts.date), 20_000);
	const hours = held(d.columns.hour, 24);
	assert.deepEqual([hours[9], hours[14], hours[22]], [1000, 600, 400]);
	// Six artists with a column, the other four together.
	assert.equal(d.artists.length, 6);
	assert.deepEqual(d.counts.artist.slice(0, 2), [10_000, 6000]);
	assert.equal(d.counts.artist.length, 7);
	assert.equal(sum(d.counts.artist), 20_000);
	const byArtist = held(d.columns.artist, 7);
	assert.deepEqual(byArtist.slice(0, 2), [1000, 600]);
	assert.equal(sum(byArtist), 2000);
	d.counts.date.forEach((n, c) => {
		assert.ok(Math.abs(held(d.columns.date, d.dates.length)[c] - n / 10) < 1);
	});
});

test("an older export ends where its data ends, and an empty period has no dots", async () => {
	const rows = Array.from({ length: 30 }, (_, i) => play(at(2026, 11, 1 + i, 12), "Ann", "Song"));
	const d = await ask(rows, "this-year", 2000);
	assert.equal(d.plays, 30);
	assert.equal(d.dates.length, 11);
	const none = await ask(rows, "today", 2000);
	assert.equal(none.plays, 0);
	assert.deepEqual(none.columns.date, []);
});

test("how many plays a dot stands for", () => {
	assert.deepEqual(
		[0, 1, 2000, 2001, 4000, 4001, 10_000, 20_000, 20_001, 174_000].map((n) => playsPerDot(n, 2000)),
		[1, 1, 1, 2, 2, 5, 5, 10, 20, 100],
	);
	assert.deepEqual(shareOut([5, 3, 2], 5), [3, 1, 1]);
	assert.deepEqual(shareOut([0, 0], 0), [0, 0]);
});

test("date columns follow the calendar, also over clock changes", () => {
	const days = dateColumns(at(2026, 10, 24), at(2026, 10, 27), "day", "monday");
	assert.deepEqual(days, [at(2026, 10, 24), at(2026, 10, 25), at(2026, 10, 26)]);
	// 1 July 2026 is a Wednesday.
	const weeks = dateColumns(at(2026, 7, 1), at(2026, 7, 15), "week", "monday");
	assert.deepEqual(weeks, [at(2026, 7, 1), at(2026, 7, 6), at(2026, 7, 13)]);
	assert.deepEqual(dateColumns(at(2026, 7, 1), at(2026, 7, 8), "week", "sunday"), [at(2026, 7, 1), at(2026, 7, 5)]);
	const months = dateColumns(at(2025, 11, 20), at(2026, 2, 1) + 1, "month", "monday");
	assert.deepEqual(months, [at(2025, 11, 20), at(2025, 12, 1), at(2026, 1, 1), at(2026, 2, 1)]);
});

test("dots stay inside the picture, never on top of each other, the followed artist at the foot", () => {
	for (const [width, columns, dots] of [
		[1300, 28, 2000],
		[280, 48, 1200],
		[300, 24, 1200],
		[340, 7, 1200],
		[900, 24, 3],
	]) {
		const column = Array.from({ length: dots }, (_, i) => (i * i) % columns);
		const on = (i: number) => i % 3 === 0;
		const l = stackDots(column, columns, on, width, 280);
		const spots = new Set<string>();
		for (let i = 0; i < dots; i++) {
			const [x, y] = [l.at[i * 2], l.at[i * 2 + 1]];
			assert.ok(x > 0 && x < width && y > 0 && y < 280, `${width}/${columns}: ${x},${y}`);
			assert.equal(Math.floor(x / l.slot), column[i]);
			spots.add(`${x.toFixed(2)},${y.toFixed(2)}`);
		}
		assert.equal(spots.size, dots);
		for (const s of l.stacks)
			assert.deepEqual(
				[...s].sort((a, b) => Number(on(b)) - Number(on(a)) || a - b),
				s,
			);
	}
});

test("pointing finds the nearest dot, arrow keys walk the columns and skip empty ones", () => {
	const l = stackDots([0, 0, 2], 3, () => false, 300, 100);
	assert.equal(nearestDot(l.at, l.at[2] + 1, l.at[3], 10), 1);
	assert.equal(nearestDot(l.at, 150, 10, 10), -1);
	assert.equal(stepDot("ArrowUp", l.stacks, 0), 1);
	assert.equal(stepDot("ArrowUp", l.stacks, 1), 1);
	assert.equal(stepDot("ArrowRight", l.stacks, 1), 2);
	assert.equal(stepDot("ArrowRight", l.stacks, 2), 2);
	assert.equal(stepDot("Home", l.stacks, 2), 0);
	assert.equal(stepDot("Enter", l.stacks, 0), null);
});

test("the stage is as tall as its fullest column needs, one height for every order", () => {
	const even = (dots: number, columns: number) => ({
		column: Array.from({ length: dots }, (_, i) => i % columns),
		columns,
	});
	// 10 columns of 88 px, 5 dots side by side: 60 dots are two rows, 28 px of 14.
	assert.equal(stageHeight([even(60, 10)], 880), 120);
	// 28 columns of 40 px, 2 side by side: 700 dots are 13 rows of 14 px.
	assert.equal(stageHeight([even(700, 28)], 1120), 182);
	assert.equal(stageHeight([even(700, 28), even(700, 7)], 1120), 182);
	assert.equal(stageHeight([even(2000, 28)], 1120), 280);
	// Few dots stay low, also when an hour has them all.
	assert.equal(stageHeight([even(60, 10), even(60, 1)], 100), 120);
	assert.equal(stageHeight([{ column: [], columns: 1 }], 300), 120);
	// They grow to fill it, and still fit.
	const few = even(60, 10);
	const l = stackDots(few.column, 10, () => false, 320, 120);
	assert.ok(l.pitch > 14 && Math.min(...l.at.filter((_, i) => i % 2)) - l.pitch / 2 >= 0);
});

test("where a dot is several plays, the arrow keys go through every column", () => {
	assert.equal(stepColumn("ArrowRight", 24, 22), 23);
	assert.equal(stepColumn("ArrowRight", 24, 23), 23);
	assert.equal(stepColumn("ArrowDown", 24, 0), 0);
	assert.equal(stepColumn("Home", 24, 9), 0);
	assert.equal(stepColumn("End", 24, 9), 23);
	assert.equal(stepColumn("Enter", 24, 9), null);
});
