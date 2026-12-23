/**
 * The first quarter of a genre's line, and the month that still runs. The history is made so that the
 * numbers can be said by hand: from October 2019, 100 plays at noon spread over every month.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { genreDetailOf, readMonths } from "../src/shared/providers/local/genre-detail";
import type { ArtistRecord, PlayEvent } from "../src/shared/types/play-event";
import { trailOf } from "../src/web/ui/artist-core";
import { openEnd } from "../src/web/ui/artist-trail";
import { allPlaysOf } from "../src/web/ui/genre-core";

const PER_MONTH = 100;
const NOW = new Date(2026, 11, 22, 18).getTime();

const play = (artistName: string, startedAt: number): PlayEvent => ({
	trackUri: `spotify:track:${artistName}`,
	trackName: "Song",
	artistName,
	artistUri: `listening-stats:artist:${artistName}`,
	albumName: "",
	albumUri: "",
	durationMs: 200_000,
	playedMs: 200_000,
	startedAt,
	endedAt: startedAt + 200_000,
	type: "play",
});

/** "New" has 60 of the plays in its first month and 20 in every later one; the rest is by "Old". */
function history(year: number, month: number, until = NOW): PlayEvent[] {
	const rows: PlayEvent[] = [];
	for (let m = new Date(2019, 9, 1); m.getTime() < until; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
		const age = (m.getFullYear() - year) * 12 + m.getMonth() - month;
		const theirs = age < 0 ? 0 : age === 0 ? 60 : 20;
		for (let k = 0; k < PER_MONTH; k++) {
			const at = new Date(m.getFullYear(), m.getMonth(), 1 + (k % 20), 12, k).getTime();
			if (at < until) rows.push(play(k < theirs ? "New" : "Old", at));
		}
	}
	return rows;
}
const records = new Map([["listening-stats:artist:New", { genres: ["shoegaze"] } as ArtistRecord]]);
const detail = async (rows: PlayEvent[], now = NOW) => {
	const all = await readMonths(async (_from, _to, onChunk) => onChunk(rows));
	const d = genreDetailOf(all, records, "shoegaze", now);
	assert.ok(d);
	return d;
};

for (const [name, month, theirs] of [
	["first", 3, 60 + 20 + 20],
	["second", 4, 60 + 20],
	["third", 5, 60],
] as const) {
	test(`a genre that begins in the ${name} month of a quarter is compared with the whole quarter`, async () => {
		const d = await detail(history(2020, month));
		const trail = trailOf(d, NOW);
		assert.equal(trail.size, 3);
		assert.equal(trail.counts[0], theirs);
		assert.equal(allPlaysOf(d)[0], 3 * PER_MONTH);
		// The quarters after it, and the table by months, stay what they were.
		assert.equal(allPlaysOf(d)[1], 3 * PER_MONTH);
		assert.deepEqual([d.months[0].count, d.months[0].of], [60, PER_MONTH]);
		assert.equal(d.months[0].key, `2020-0${month + 1}`);
	});
}

test("a line by months begins with the plays of its first month alone", async () => {
	const d = await detail(history(2025, 5));
	assert.equal(trailOf(d, NOW).size, 1);
	assert.equal(allPlaysOf(d)[0], PER_MONTH);
});

test("a history that begins inside the quarter has nothing before it", async () => {
	const d = await detail(history(2019, 9).filter((e) => e.startedAt >= new Date(2019, 10, 1).getTime()));
	assert.equal(d.before, 0);
});

test("only a month that still runs and has plays says so far", async () => {
	const now = Date.now();
	const month = (back: number) => new Date(new Date(now).getFullYear(), new Date(now).getMonth() - back, 1);
	const key = (back: number) => `${month(back).getFullYear()}-${String(month(back).getMonth() + 1).padStart(2, "0")}`;
	const months = (...counts: number[]) => counts.map((count, i) => ({ key: key(counts.length - 1 - i), count, of: 9 }));
	const end = (d: { months: { key: string; count: number; of: number }[]; dataUntil?: number }) =>
		openEnd(d, trailOf(d));
	// On the last day of a month nothing says so far, as on a song's page.
	const tomorrow = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate() + 1);
	const last = tomorrow.getDate() === 1 ? -1 : 2;
	assert.deepEqual(end({ months: months(3, 4, 5) }), { step: last, month: last });
	assert.deepEqual(end({ months: months(3, 4, 0) }), { step: -1, month: -1 });
	// An export that ended: the month is incomplete, but doesn't grow.
	assert.deepEqual(end({ months: months(3, 4, 5), dataUntil: month(0).getTime() }), { step: -1, month: -1 });
	assert.deepEqual(end({ months: months(3, 4, 5).slice(0, 2) }), { step: -1, month: -1 });
});
