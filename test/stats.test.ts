import assert from "node:assert/strict";
import { test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { addRows, emptyAggregate, ranked, streakFrom } from "../src/shared/providers/local/aggregate";
import { localProvider } from "../src/shared/providers/local/local-provider";
import {
	dateKey,
	PERIOD_IDS,
	periodWindow,
	weekdayIndex,
	windowDays,
	yearWindow,
} from "../src/shared/providers/periods";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import type { PlayEvent } from "../src/shared/types/play-event";
import { at, entry, file } from "./helpers";

test("periods start at midnight and join the period before, also when clocks change", () => {
	const days = [
		at(2026, 3, 29, 12),
		at(2026, 10, 25, 12),
		at(2026, 3, 8, 12),
		at(2026, 11, 1, 12),
		at(2026, 12, 31, 23, 59),
		at(2027, 1, 1),
		at(2028, 2, 29, 9),
		at(2026, 8, 31, 9),
	];
	for (const now of days)
		for (const weekStart of ["monday", "sunday"] as const)
			for (const id of PERIOD_IDS) {
				const w = periodWindow(id, now, weekStart);
				assert.ok(w.start < w.end, id);
				assert.ok(w.end <= now + 1, id);
				if (id === "all-time") continue;
				const start = new Date(w.start);
				assert.equal(start.getHours() + start.getMinutes(), 0, id);
				assert.ok(w.previous && w.previous.end <= w.start && w.previous.start < w.previous.end, id);
			}
});

test("periods: known limits", () => {
	const now = at(2026, 12, 22, 12);
	assert.equal(periodWindow("this-week", now).start, at(2026, 12, 21));
	assert.equal(periodWindow("this-week", now, "sunday").start, at(2026, 12, 20));
	const month = periodWindow("last-month", now);
	assert.deepEqual([month.start, month.end], [at(2026, 11, 1), at(2026, 12, 1)]);
	assert.equal(windowDays(periodWindow("last-4-weeks", now)), 28);
	assert.equal(yearWindow(2025, now).end, at(2026, 1, 1));
	assert.equal(windowDays(yearWindow(2024, now)), 366);
	assert.equal(weekdayIndex(at(2026, 12, 21, 5)), 0);
	assert.equal(dateKey(at(2026, 1, 2)), "2026-01-02");
});

test("totals: skips don't count, time comes from plays only, spellings of a name fall together", () => {
	const total = emptyAggregate();
	const row = (artistName: string, artistUri: string, playedMs: number, type: "play" | "skip"): PlayEvent => ({
		trackUri: "t",
		trackName: "T",
		artistName,
		artistUri,
		albumName: "Al",
		albumUri: "",
		durationMs: 0,
		playedMs,
		startedAt: at(2024, 1, 1, 7),
		endedAt: 0,
		type,
	});
	addRows(total, [
		row("Björk", "listening-stats:artist:1", 60_000, "play"),
		row("björk", "spotify:artist:9", 60_000, "play"),
		row("Björk", "", 9_000, "skip"),
	]);
	assert.deepEqual(
		[total.plays, total.skips, total.durationMs, total.artists.size, total.hourCounts[7]],
		[2, 1, 120_000, 1, 2],
	);
	assert.equal([...total.artists.values()][0].count, 2);
});

test("a tie is ranked by name", () => {
	const tie = [
		{ name: "b", count: 1, ms: 5 },
		{ name: "a", count: 1, ms: 5 },
	];
	assert.equal(ranked(tie, "streams", 5)[0].name, "a");
});

test("streak: a day still open counts from yesterday, also when clocks change", () => {
	const now = at(2026, 3, 30, 9);
	assert.equal(streakFrom(new Set(["2026-03-29", "2026-03-28", "2026-03-27"]), now), 3);
	assert.equal(streakFrom(new Set(["2026-03-28"]), now), 0);
});

test("imported plays: summary, artist page and days", async () => {
	await clearPlayEvents();
	const now = Date.now();
	const today = new Date(now);
	const noon = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12).getTime();
	await importFile(
		file("a.json", [entry(noon, "X", "Q"), entry(noon + 300_000, "Y", "Q"), entry(noon + 600_000, "Y", "Q", 3000)]),
	);
	const { summary, artistDetail, daily } = localProvider;
	assert.ok(summary && artistDetail && daily);
	const s = await summary({ window: periodWindow("all-time", now), rank: "streams", limit: 10 });
	assert.deepEqual([s.plays, s.uniqueTracks, s.uniqueArtists, s.streak, s.newArtists], [2, 2, 1, 1, undefined]);
	assert.equal((await artistDetail({ name: " q " }))?.plays, 2);
	const days = await daily({ days: 7 });
	assert.equal(days.length, 7);
	assert.equal(days[5].count, 2);
});
