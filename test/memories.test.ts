import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { demoStore, restartDemo } from "../src/shared/providers/demo/demo-store";
import { localProvider, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import {
	dayInYear,
	daysLikeToday,
	MemoryLog,
	mostPlayed,
	pickDays,
	sameDate,
} from "../src/shared/providers/local/memories";
import { yearWindow } from "../src/shared/providers/periods";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import type { PlayEvent } from "../src/shared/types/play-event";
import { justBegun, lastMonth, trailAt, trailMonth, trailPoint } from "../src/web/ui/year-core";
import { at, entry, file } from "./helpers";

const play = (startedAt: number, artistName: string, playedMs = 200_000, trackName = "Song") =>
	({ startedAt, artistName, trackName, playedMs, trackUri: "spotify:track:x", albumName: "" }) as PlayEvent;
const log = (rows: PlayEvent[]) => {
	const l = new MemoryLog();
	for (const e of rows.sort((a, b) => a.startedAt - b.startedAt)) l.add(e);
	return l;
};
/** `n` plays, one a minute. */
const many = (start: number, n: number, artist: string, ms?: number) =>
	Array.from({ length: n }, (_, i) => play(start + i * 60_000, artist, ms));

test("on this day: at most three years, the newest, the oldest and the fullest between", () => {
	const d = (year: number, count: number) => ({ year, count });
	assert.deepEqual(pickDays([d(2025, 1), d(2021, 9)]), [d(2025, 1), d(2021, 9)]);
	assert.deepEqual(pickDays([d(2025, 9), d(2024, 2), d(2022, 5), d(2020, 1)]), [d(2025, 9), d(2022, 5), d(2020, 1)]);
});

test("on this day: 29 February is the 28th in other years", () => {
	assert.equal(sameDate(at(2028, 2, 29, 15), 2027), at(2027, 2, 28));
	assert.equal(sameDate(at(2028, 2, 29, 15), 2024), at(2024, 2, 29));
});

test("on this day: on 28 February the 29th of a leap year is not lost", () => {
	const daily = new Map([
		["2020-02-28", { count: 4 }],
		["2020-02-29", { count: 9 }],
		["2024-02-29", { count: 3 }],
		["2025-02-28", { count: 2 }],
	]);
	const first = at(2020, 1, 1);
	assert.deepEqual(daysLikeToday(daily, first, at(2027, 2, 28, 12)), [
		{ year: 2025, count: 2 },
		{ year: 2024, count: 3, leapDay: true },
		{ year: 2020, count: 4 },
	]);
	// A leap year has the 29th itself, and the day after February is another date.
	assert.deepEqual(
		daysLikeToday(daily, first, at(2028, 2, 28, 12)).map((d) => d.year),
		[2025, 2020],
	);
	assert.deepEqual(daysLikeToday(daily, first, at(2027, 3, 1, 12)), []);
	const { start, end } = dayInYear(2024, at(2027, 2, 28, 12), true);
	assert.deepEqual([start, end], [at(2024, 2, 29), at(2024, 3, 1)]);
});

test("on this day: who most of the day was, by plays or by time", () => {
	const a = (name: string, count: number, minutes?: number) => ({
		rank: 1,
		uri: name,
		name,
		count,
		durationMs: minutes === undefined ? undefined : minutes * 60_000,
	});
	// One set of 55 minutes and four short songs: each order names its own.
	const [set, short] = [a("Marathon", 1, 55), a("Sprinter", 4, 4)];
	assert.equal(mostPlayed([set, short], "minutes"), "Marathon");
	assert.equal(mostPlayed([short, set], "streams"), "Sprinter");
	assert.equal(mostPlayed([a("A", 3, 9.5), a("B", 3, 9)], "minutes"), undefined);
	assert.equal(mostPlayed([a("A", 3), a("B", 3)], "streams"), undefined);
	// A single play is no majority, and a source without times goes by plays.
	assert.equal(mostPlayed([a("A", 1, 60)], "minutes"), undefined);
	assert.equal(mostPlayed([a("A", 1, 60)], "streams"), undefined);
	assert.equal(mostPlayed([a("A", 2), a("B", 1)], "minutes"), "A");
	assert.equal(mostPlayed([], "minutes"), undefined);
});

test("sample data: a milestone at every hour, all year round", async () => {
	const demo = makeHistoryProvider(demoStore, "demo", "Sample");
	mock.timers.enable({ apis: ["Date"] });
	try {
		// Steps of 17 days: every weekday, both clock changes, and 29 February 2028.
		for (let day = 0; day < 440; day += 17)
			for (const [h, min] of [
				[0, 1],
				[23, 59],
			]) {
				mock.timers.setTime(new Date(2026, 11, 24 + day, h, min).getTime());
				// As after a reload: the sample history stays as it is while the page is open.
				restartDemo();
				const m = (await demo.memories?.({}))?.milestone;
				const when = new Date().toString();
				assert.ok(m, when);
				assert.ok(m.play.playedAt < Date.now(), when);
				// The same number on the artist's own page.
				if (m.kind !== "hours") continue;
				const ms = (await demo.artistDetail?.({ name: m.play.artistName }))?.durationMs ?? 0;
				assert.ok(ms >= m.n * 3_600_000 && ms < (m.n + 8) * 3_600_000, `${when}: ${ms / 3_600_000} h`);
			}
	} finally {
		mock.timers.reset();
		restartDemo();
	}
});

test("milestones: an anniversary needs 50 plays and 90 days of data before it", () => {
	const old = play(at(2023, 1, 1, 12), "Start");
	const now = at(2026, 12, 22, 12);
	const first = at(2023, 12, 22, 20);
	const m = log([old, ...many(first, 50, "Justice")]).milestone(now);
	assert.deepEqual([m?.kind, m?.n, m?.today, m?.play.playedAt], ["anniversary", 3, true, first]);
	assert.equal(log([old, ...many(first, 49, "Justice")]).milestone(now), undefined);
	// First heard 89 days after the data begins: maybe known for years.
	assert.equal(log([play(at(2023, 9, 24, 12), "Start"), ...many(first, 50, "Justice")]).milestone(now), undefined);
	// Not a year yet, eight days ago, and still ahead.
	assert.equal(log([old, ...many(at(2026, 12, 20), 50, "Justice")]).milestone(now), undefined);
	assert.equal(log([old, ...many(at(2023, 12, 14, 20), 50, "Justice")]).milestone(now), undefined);
	assert.equal(log([old, ...many(at(2023, 12, 23), 50, "Justice")]).milestone(now), undefined);
	const week = log([old, ...many(at(2023, 12, 15, 20), 50, "Justice")]).milestone(now);
	assert.deepEqual([week?.n, week?.today], [3, false]);
	// 30 December, seen on 3 January: two years, not three.
	const turn = log([old, ...many(at(2023, 12, 30, 20), 50, "Justice")]).milestone(at(2026, 1, 3, 9));
	assert.deepEqual([turn?.n, turn?.today], [2, false]);
});

test("milestones: today's anniversary goes before an earlier one, then the artist with more plays", () => {
	const old = play(at(2020, 1, 1, 12), "Start");
	const got = log([
		old,
		...many(at(2023, 12, 20, 8), 500, "Earlier"),
		...many(at(2022, 12, 22, 8), 60, "Few"),
		...many(at(2021, 12, 22, 8), 90, "Many"),
	]).milestone(at(2026, 12, 22, 12));
	assert.deepEqual([got?.play.artistName, got?.n, got?.today], ["Many", 5, true]);
});

test("milestones: round plays and 100 hours, for seven days", () => {
	const start = at(2026, 12, 15, 0);
	const rows = many(start, 1000, "Genesis", 60_000);
	const thousandth = start + 999 * 60_000;
	const m = log(rows).milestone(at(2026, 12, 22, 23));
	assert.deepEqual([m?.kind, m?.n, m?.play.playedAt], ["play", 1000, thousandth]);
	assert.equal(log(rows).milestone(at(2026, 12, 23, 1)), undefined);
	assert.equal(log(rows.slice(0, 999)).milestone(at(2026, 12, 22, 23)), undefined);
	// 100 hours of 5 minutes each: the 1200th play fills them, whatever the case of the name.
	const long = many(start, 1300, "Low", 300_000).map((e, i) => (i % 2 ? { ...e, artistName: "LOW" } : e));
	const h = log([...many(at(2026, 1, 1), 300, "Other"), ...long]).milestone(at(2026, 12, 16, 12));
	// The 1000th play (the 700th of these) is news too, and rarer.
	assert.equal(h?.kind, "play");
	const only = log([...many(at(2026, 1, 1), 1000, "Other"), ...long]).milestone(at(2026, 12, 16, 12));
	assert.deepEqual([only?.kind, only?.n, only?.play.playedAt], ["hours", 100, start + 1199 * 60_000]);
});

test("your year: the first play and the discovery of the year, from an import", async () => {
	await clearPlayEvents();
	const y = new Date().getFullYear() - 1;
	const rows = [
		entry(at(y - 2, 11, 1, 12), "Old", "Known"),
		entry(at(y, 1, 1, 0, 30), "Skipped", "Known", 5_000),
		entry(at(y, 1, 1, 9), "Morning", "Known"),
		...[3, 4, 5].map((d) => entry(at(y, 3, d, 12), `B${d}`, "Found")),
		...[1, 2].map((d) => entry(at(y, 2, d, 12), `C${d}`, "Lesser")),
		...[1, 2, 3, 4].map((d) => entry(at(y, 6, d, 12), `K${d}`, "Known")),
	];
	await importFile(file("Streaming_History_Audio_0.json", rows) as unknown as File);
	const news = await localProvider.yearNews?.({ window: yearWindow(y) });
	assert.equal(news?.firstPlay?.name, "Morning");
	assert.deepEqual(news?.discovery, { name: "Found", count: 3, firstPlayAt: at(y, 3, 3, 12) });
	// Nothing before the first year: nobody can tell who was new.
	assert.equal((await localProvider.yearNews?.({ window: yearWindow(y - 2) }))?.discovery, undefined);
	await clearPlayEvents();
});

test("on this day: every year with plays on the date is found, not only 1, 2 and 5 back", async () => {
	await clearPlayEvents();
	const now = new Date();
	const back = [3, 4, 7];
	const rows = back.flatMap((n) => {
		const day = sameDate(now.getTime(), now.getFullYear() - n);
		return Array.from({ length: n }, (_, i) => entry(day + (i + 1) * 3_600_000, `S${n}${i}`));
	});
	// Just before midnight of the day before is another day.
	rows.push(entry(sameDate(now.getTime(), now.getFullYear() - 2) - 60_000, "Eve"));
	await importFile(file("Streaming_History_Audio_0.json", rows) as unknown as File);
	const got = await localProvider.memories?.({});
	assert.deepEqual(
		got?.days,
		back.map((n) => ({ year: now.getFullYear() - n, count: n })),
	);
	await clearPlayEvents();
	assert.deepEqual(await localProvider.memories?.({}), { days: [] });
});

test("your year: the trail's months lie where the drawing has them", () => {
	assert.deepEqual(trailPoint(trailAt(0)), { x: 40, y: 60 });
	assert.deepEqual(trailPoint(trailAt(5)), { x: 360, y: 60 });
	assert.deepEqual(trailPoint(trailAt(6)), { x: 360, y: 180 });
	const end = trailPoint(trailAt(11));
	assert.deepEqual([Math.round(end.x), end.y], [40, 180]);
	const turn = trailPoint((trailAt(5) + trailAt(6)) / 2);
	assert.ok(Math.abs(turn.x - 420) < 1e-9 && Math.abs(turn.y - 120) < 1e-9);
	assert.equal(trailMonth(170, 70).month, 2);
	assert.equal(trailMonth(170, 170).month, 9);
	assert.ok(trailMonth(200, 120).distance > 40);
});

test("your year: which month is the last one, and when a year has only begun", () => {
	const now = new Date(2026, 11, 22);
	assert.equal(lastMonth(2026, undefined, now), 11);
	assert.equal(lastMonth(2025, undefined, now), 11);
	assert.equal(lastMonth(2026, at(2026, 9, 4), now), 8);
	assert.equal(lastMonth(2026, undefined, new Date(2026, 6, 1)), 6);
	assert.equal(justBegun(2027, 3, new Date(2027, 0, 2)), true);
	assert.equal(justBegun(2027, 50, new Date(2027, 0, 20)), false);
	assert.equal(justBegun(2027, 0, new Date(2027, 0, 2)), false);
	assert.equal(justBegun(2026, 3, new Date(2027, 0, 2)), false);
	// Someone who plays little all year still gets the year.
	assert.equal(justBegun(2026, 45, new Date(2026, 5, 1)), false);
});
