import assert from "node:assert/strict";
import { test } from "node:test";
import { artistDetailOf, readArtist } from "../src/shared/providers/local/artist-detail";
import { periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import {
	habitHour,
	heightAt,
	inOrder,
	isBy,
	lastMonthRuns,
	outsideData,
	pieceOf,
	placeOf,
	playsIn,
	stretchOf,
	trailOf,
} from "../src/web/ui/artist-core";
import allExpected from "./expected-artist.json";
import { at } from "./helpers";

const DAY = 86_400_000;
const play = (startedAt: number, artistName: string, ms: number, more: Partial<PlayEvent> = {}): PlayEvent => ({
	trackUri: "",
	trackName: `Song ${startedAt % 7}`,
	artistName,
	artistUri: "",
	albumName: "Album",
	albumUri: "",
	durationMs: ms,
	playedMs: ms,
	startedAt,
	endedAt: startedAt + ms,
	type: "play",
	...more,
});
const detailOf = async (rows: PlayEvent[], name: string, now: number) =>
	artistDetailOf(await readArtist(async (_from, _to, onChunk) => onChunk(rows), name), now);

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const expected = Object.entries(allExpected).find(
	([z]) => z === zone || (z === "Asia/Kolkata" && zone === "Asia/Calcutta"),
)?.[1];

test("ten years with one artist: every month, milestones and periods as counted by hand", async () => {
	assert.ok(expected, zone);
	const now = Date.UTC(2026, 11, 22, 18);
	const rows: PlayEvent[] = [];
	for (let i = 0, t = Date.UTC(2016, 2, 1); t <= now; i++, t += (9 * 60 + 41) * 60_000) {
		const theirs = i % 5 === 0 || (new Date(t).getUTCFullYear() === 2019 && i % 2 === 0);
		rows.push(play(t, theirs ? "Old Flame" : "Other", theirs ? 200_000 : 100_000, { type: i % 11 ? "play" : "skip" }));
	}
	const d = await detailOf(rows, "old flame ", now);
	assert.ok(d?.days && d.firstPlayAt !== undefined);
	assert.equal(d.plays, expected.plays);
	assert.ok(Math.abs((d.timeShare ?? 0) - expected.share) < 1e-9);
	assert.deepEqual(
		d.months.map((m) => [m.key, m.count]),
		expected.months,
	);
	assert.deepEqual(
		d.milestones?.map((m) => [m.n, m.at]),
		[
			[100, expected.hundredth],
			[1000, expected.thousandth],
		],
	);
	for (const [id, count] of [
		["this-year", expected.thisYear],
		["last-month", expected.november],
		["today", expected.today],
		["all-time", expected.plays],
	] as const)
		assert.equal(playsIn(d.days, periodWindow(id, now)).count, count, id);
	const trail = trailOf(d, now);
	assert.equal(trail.size, 3);
	assert.deepEqual(trail.counts, expected.quarters);
	assert.equal(trail.running, true);
});

test("a first play right where the data begins may not be the first", async () => {
	const now = at(2026, 6, 15, 12);
	const rows = [
		play(at(2025, 1, 1), "Early", 60_000),
		play(at(2025, 1, 25), "Soon", 60_000),
		play(at(2025, 3, 1), "Later", 60_000),
		play(now - 60_000, "Early", 60_000),
	];
	const starts = async (name: string) => (await detailOf(rows, name, now))?.startsWithData;
	assert.deepEqual([await starts("Early"), await starts("Soon"), await starts("Later")], [true, true, false]);
	assert.equal(await detailOf(rows, "Nobody", now), null);
});

test("an older export: the trail ends where the data ends, a skip counts as data", async () => {
	const rows = [
		play(at(2025, 1, 5), "A", 60_000),
		play(at(2025, 3, 5), "A", 60_000),
		play(at(2025, 5, 31, 12), "B", 3000, { type: "skip" }),
	];
	const d = await detailOf(rows, "A", at(2026, 6, 15));
	assert.ok(d);
	assert.equal(d.dataUntil, at(2025, 5, 31, 12));
	assert.deepEqual(
		d.months.map((m) => m.count),
		[1, 0, 1, 0, 0],
	);
	assert.equal(trailOf(d).running, false, "May was over with the data");
	const fresh = await detailOf(rows, "A", at(2025, 5, 31, 20));
	assert.equal(fresh?.dataUntil, undefined);
});

test("a time before the data begins or after it ends is unknown, not quiet", async () => {
	const rows = [
		play(at(2025, 3, 5, 9), "B", 3000, { type: "skip" }),
		play(at(2025, 4, 1), "A", 60_000),
		play(at(2025, 5, 31, 12), "B", 60_000),
	];
	const d = await detailOf(rows, "A", at(2026, 6, 15));
	assert.ok(d);
	assert.equal(d.dataFrom, at(2025, 3, 5, 9), "a skip counts as data");
	const of = (start: number, end: number) => outsideData(d, { start, end });
	assert.equal(of(at(2025, 1, 1), at(2025, 3, 1)), "before");
	assert.equal(of(at(2025, 1, 1), at(2025, 3, 6)), null, "the first day is known");
	assert.equal(of(at(2025, 4, 10), at(2025, 5, 1)), null);
	assert.equal(of(at(2025, 5, 31), at(2025, 7, 1)), null, "the last day is known");
	assert.equal(of(at(2025, 6, 1), at(2025, 7, 1)), "after");
});

test("the moments on the trail go by date, also around the strongest month", async () => {
	const names = async (rows: PlayEvent[], now: number, peak: number) => {
		const d = await detailOf(rows, "A", now);
		assert.ok(d?.firstPlayAt !== undefined && d.lastPlayAt !== undefined);
		const trail = trailOf(d, now);
		const placed = inOrder(
			trail,
			{ at: d.firstPlayAt, name: "first" },
			[{ at: 0, place: peak, name: "peak" }, ...(d.milestones ?? []).map((m) => ({ at: m.at, name: String(m.n) }))],
			{ at: d.lastPlayAt, name: "last" },
		);
		const places = placed.map((m) => m.place);
		assert.deepEqual(
			places,
			[...places].sort((a, b) => a - b),
			"the marks stand in the order of the list",
		);
		return placed.map((m) => m.name);
	};
	const burst = (from: number, n: number) => Array.from({ length: n }, (_, i) => play(from + i * 3_600_000, "A", 1000));
	// Found on 25 March, the strongest month at once.
	const late = [...burst(at(2024, 3, 25), 20), play(at(2024, 5, 2), "A", 1000)];
	assert.deepEqual(await names(late, at(2024, 6, 20), 0), ["first", "peak", "last"]);
	// The strongest month is the last one, and it is young.
	const young = [play(at(2024, 8, 20), "A", 1000), ...burst(at(2024, 11, 1), 120)];
	assert.deepEqual(await names(young, at(2024, 11, 10), 3), ["first", "100", "peak", "last"]);
});

test("whether the last month still runs, also inside a quarter", () => {
	const months = (n: number) =>
		Array.from({ length: n }, (_, i) => {
			const d = new Date(2026, 10 - (n - 1) + i, 1);
			return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, count: 1 };
		});
	assert.equal(lastMonthRuns({ months: months(3) }, at(2026, 11, 29, 12)), true);
	assert.equal(lastMonthRuns({ months: months(3) }, at(2026, 11, 30, 12)), false, "its last day");
	const long = { months: months(70) };
	assert.equal(lastMonthRuns(long, at(2026, 11, 30, 12)), false);
	assert.equal(trailOf(long, at(2026, 11, 30, 12)).running, true, "the quarter goes on in December");
	assert.equal(lastMonthRuns({ months: months(3), dataUntil: at(2026, 11, 13) }, at(2027, 5, 1)), true);
});

test("an hour is a habit from 20 plays on, 5 of them in it", () => {
	const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);
	assert.equal(habitHour(hours({ 19: 2, 3: 1, 8: 1, 12: 1 })), -1, "2 of 5");
	assert.equal(habitHour(hours({ 19: 10, 3: 9 })), -1, "19 plays");
	assert.equal(habitHour(hours({ 19: 11, 3: 9 })), 19);
	assert.equal(habitHour(hours({ 19: 4, 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 })), -1, "4 in the hour");
	assert.equal(habitHour(hours({ 19: 10, 3: 10 })), -1, "two alike");
});

test("names with spaces around them are the same artist", async () => {
	const rows = [play(at(2026, 1, 1), "Duo ", 1), play(at(2026, 1, 2), " DUO", 1), play(at(2026, 1, 3), "Duos", 1)];
	assert.equal((await detailOf(rows, "Duo", at(2026, 1, 4)))?.plays, 2);
});

test("songs and albums are counted by name, most played first", async () => {
	const row = (trackName: string, albumName: string, n: number) =>
		Array.from({ length: n }, (_, i) => play(at(2026, 1, 1, i), "A", 1000, { trackName, albumName }));
	const d = await detailOf(
		[...row("X", "One", 2), ...row("Y", "Two", 3), ...row("x", "ONE", 2), ...row("Z", "", 1)],
		"A",
		at(2026, 1, 2),
	);
	assert.deepEqual(
		d?.tracks.map((x) => [x.name, x.count]),
		[
			["X", 4],
			["Y", 3],
			["Z", 1],
		],
	);
	assert.deepEqual(
		d?.albums?.map((x) => [x.name, x.count]),
		[
			["One", 4],
			["Two", 3],
		],
	);
});

test("the period on the trail: whole, partly, at its end, or not there", () => {
	const now = at(2026, 12, 22, 12);
	const months = Array.from({ length: 12 }, (_, i) => ({ key: `2026-${String(i + 1).padStart(2, "0")}`, count: i }));
	const trail = trailOf({ months }, now);
	const first = at(2026, 1, 10);
	const of = (id: Parameters<typeof periodWindow>[0], from = first) =>
		stretchOf(trail, periodWindow(id, now), from, now);
	assert.deepEqual(of("all-time")?.map(Math.round), [0, 11]);
	assert.deepEqual(of("last-month"), [9.5, 10.5]);
	assert.deepEqual(of("today"), [11, 11]);
	// Half a year, 23 June to now: late in the sixth month.
	const half = of("last-6-months");
	assert.ok(half && half[0] > 5 && half[0] < 5.5 && half[1] === 11);
	assert.equal(of("last-month", at(2026, 12, 3)), null, "found only this month");
	assert.equal(of("this-year", at(2026, 1, 28))?.[0], 0, "from the first point, not from the day");
	assert.equal(stretchOf(trail, periodWindow("today", now), first, now - 3 * DAY), null, "after the data");
	assert.equal(placeOf(trail, at(2026, 7, 1)), 5.5);
	assert.equal(heightAt([0, 10, 4], 1.5), 7);
	assert.deepEqual(pieceOf([0, 10, 4], 0.5, 2), [
		[0.5, 5],
		[1, 10],
		[2, 4],
	]);
	assert.deepEqual(pieceOf([3], 0, 0), []);
});

test("songs with guests belong to everyone credited", () => {
	const by = (artistName: string, name: string) => isBy({ artistName }, { name });
	assert.ok(by("Alpha feat. Beta", "Alpha"));
	assert.ok(by("Alpha feat. Beta", "beta"));
	assert.ok(by("Alpha (ft. Beta, Gamma & Delta)", "Delta"));
	assert.ok(by("Alpha ft. Florence & The Machine", "Florence & The Machine"));
	assert.ok(!by("Alpha feat. Beta", "Bet"));
	assert.ok(!by("Simon & Garfunkel", "Simon"));
	assert.ok(isBy({ artistName: "Alpha & Beta", artistUris: ["a", "b"] }, { name: "Beta", uri: "b" }));
	assert.ok(!isBy({ artistName: "Alpha & Beta", artistUris: [] }, { name: "Gamma", uri: undefined }));
});
