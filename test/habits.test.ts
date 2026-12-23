/**
 * The listening style and the sentences on Home. The histories here are built from round
 * numbers (artists per day, songs per week), so every expected value follows from the
 * construction and not from the app's code.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { Habits, StyleNumbers } from "../src/shared/providers/local/habits";
import { comebackOf, halfOf, startsOf } from "../src/shared/providers/local/habits";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { type PeriodId, type PeriodWindow, periodWindow } from "../src/shared/providers/periods";
import type { Summary } from "../src/shared/providers/types";
import type { RankMode } from "../src/shared/settings/registry";
import type { PlayEvent } from "../src/shared/types/play-event";
import { dayPart, listenerPersona, type StyleInput, statement, tooLittle } from "../src/web/ui/insights";
import { at } from "./helpers";

const NOW = at(2026, 12, 22, 23, 50);
const DAY = 86_400_000;
/** What a number 1 is compared with; which days are named is in habits-window.test.ts. */
const SPAN = { start: at(2026, 11, 1), end: at(2026, 12, 1) };
/** Local midnight `n` days before today. */
const day = (n: number) => new Date(2026, 11, 22 - n).getTime();

const play = (startedAt: number, artistName: string, trackName: string): PlayEvent => ({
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
	type: "play",
});

/** `perDay` for every day from `from` days ago to `to` days ago; its hour is a local clock hour. */
function history(from: number, to: number, perDay: (ago: number) => [hour: number, artist: string, song: string][]) {
	const rows: PlayEvent[] = [];
	for (let ago = from; ago >= to; ago--)
		perDay(ago).forEach(([hour, artist, song], i) => {
			const d = new Date(day(ago));
			rows.push(play(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, i % 60).getTime(), artist, song));
		});
	return rows.sort((a, b) => a.startedAt - b.startedAt);
}

function providerOf(rows: PlayEvent[]) {
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (start, end, onChunk) => {
			await onChunk(rows.filter((r) => r.startedAt >= start && r.startedAt < end));
		},
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	return makeHistoryProvider(store, "local", "Local");
}

async function ask(rows: PlayEvent[], id: PeriodId | PeriodWindow, now = NOW, rank: RankMode = "streams") {
	const p = providerOf(rows);
	const args = { window: typeof id === "string" ? periodWindow(id, now) : id, rank, limit: 10 };
	const [summary, habits, top, hourly] = await Promise.all([
		p.summary?.(args),
		p.habits?.(args),
		p.topArtists?.(args),
		p.hourly?.(args),
	]);
	const input: StyleInput = { summary, habits, hourly, top: top?.[0], genreCount: 0 };
	return { habits, input, style: listenerPersona(input, true) };
}

const near = (a: number | undefined, b: number) =>
	assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${a} instead of ${b}`);

/* ---------------- the same person, whatever the period ---------------- */

const LONG: PeriodId[] = ["last-4-weeks", "last-month", "last-6-months", "this-year", "all-time"];

test("the same listening gives the same style for four weeks, six months, a year and all time", async () => {
	// Every day 20 plays: a new song each time, the next 28 days bring the same 140 songs
	// again. In any 28 days that is 560 plays of 140 songs, 4 per song. 40 artists, no favourite.
	const rows = history(900, 0, (ago) =>
		Array.from({ length: 20 }, (_, i) => {
			const n = ((ago * 20 + i) % 140) + 1;
			return [10 + (i % 10), `Artist ${n % 40}`, `Song ${n}`];
		}),
	);
	const names = new Set<string | undefined>();
	for (const id of LONG) {
		const { habits, style } = await ask(rows, id);
		near(habits?.style?.perSong, 4);
		near(habits?.style?.newShare, 0);
		names.add(style?.name);
	}
	assert.deepEqual([...names], [LANG === "de" ? "Dauerschleife" : "The Repeater"]);
});

test("a style takes 20 plays: 19 on 19 days have none, 20 on 20 days have one", async () => {
	const daily = (days: number) => history(days - 1, 0, () => [[12, "Artist", "Song"]]);
	assert.equal((await ask(daily(19), "last-4-weeks")).habits?.style, undefined);
	assert.ok((await ask(daily(20), "last-4-weeks")).habits?.style);
});

test("a short period borrows four weeks for repeats and new artists, and says which", async () => {
	// Tuesday, 22 December: the month has 22 days so far, the week two.
	const rows = history(500, 0, (ago) =>
		Array.from({ length: 10 }, (_, i) => [12, `Artist ${i}`, `Song ${(ago * 10 + i) % 40}`]),
	);
	const month = await ask(rows, "this-month");
	assert.deepEqual(month.habits?.style?.measured, { start: day(27), end: NOW + 1 });
	near(month.habits?.style?.perSong, 7); // 280 plays, 40 songs
	assert.match(
		month.style?.why ?? "",
		/ Measured from November\s25 to December\s22,\s2026\.$| Gemessen vom 25\.\sNovember bis 22\.\sDezember\s2026\.$/,
	);
	assert.match(month.style?.proof ?? "", /\(.*2026\)/);
	const weeks = await ask(rows, "last-4-weeks");
	assert.equal(weeks.habits?.style?.measured, undefined);
	assert.doesNotMatch(`${weeks.style?.why} ${weeks.style?.proof}`, /2026/);
	assert.equal(weeks.style?.name, month.style?.name);
	const week = await ask(rows, "this-week");
	assert.equal(week.habits?.style, undefined);
	assert.equal(week.style, null);
	assert.equal(tooLittle(week.input), "days");
});

test("today with five plays has no style and no sentence, only the note that data is missing", async () => {
	const before = history(400, 1, () => [
		[20, "Evening", "Song"],
		[21, "Other", "Song 2"],
	]);
	const today = history(0, 0, () => [0, 1, 3, 5, 7].map((h) => [h, "Evening", `Song ${h}`]));
	const { input, habits, style } = await ask([...before, ...today], "today", at(2026, 12, 22, 8));
	assert.equal(input.summary?.plays, 5);
	assert.equal(style, null);
	assert.equal(tooLittle(input), "days");
	assert.equal(statement(habits, { before: 3, other: "Other", complete: true, span: SPAN }, 5), null);
});

test("an export that ended weeks ago is measured up to its end", async () => {
	const rows = history(400, 40, (ago) =>
		Array.from({ length: 10 }, (_, i) => [12, `Artist ${i}`, `Song ${(ago * 10 + i) % 40}`]),
	);
	const { habits } = await ask(rows, "last-6-months");
	near(habits?.style?.perSong, 7);
});

test("new artists count per four weeks, and only with enough history before", async () => {
	// Ten artists a day over seven days: seven known ones every day, three new ones every week.
	const rows = history(500, 0, (ago) => [
		...Array.from({ length: 7 }, (_, i): [number, string, string] => [12, `Known ${i}`, `Song ${ago}`]),
		...Array.from({ length: 3 }, (_, i): [number, string, string] => [13, `New ${Math.floor(ago / 7)}-${i}`, `${ago}`]),
	]);
	// 28 days end today: four weeks with three new artists each, next to seven known: 12 of 19.
	for (const id of ["last-4-weeks", "last-6-months", "all-time"] as const)
		near((await ask(rows, id)).habits?.style?.newShare, 12 / 19);
	const recent = rows.filter((r) => r.startedAt >= day(60));
	assert.equal((await ask(recent, "last-4-weeks")).habits?.style?.newShare, undefined);
});

test("artist, share, days and hours are those of the chosen period, not of the four weeks around it", async () => {
	// Bruno every evening until 30 November, Anna every night since: 10 December, "this month".
	const rows = history(400, 0, (ago) => {
		const anna = day(ago) >= new Date(2026, 11, 1).getTime();
		return [
			...Array.from({ length: 6 }, (_, i): [number, string, string] => [9, `Band ${i}`, `Song ${(ago * 6 + i) % 90}`]),
			...Array.from({ length: anna ? 4 : 20 }, (_, i): [number, string, string] =>
				anna ? [1, "Anna", `A${i}`] : [18, "Bruno", `B${i}`],
			),
		];
	}).filter((r) => r.startedAt < at(2026, 12, 11));
	const { habits, input, style } = await ask(rows, "this-month", at(2026, 12, 10, 23, 50));
	assert.deepEqual(habits?.style?.top, { name: "Anna", share: 0.4, days: 10, musicDays: 10 });
	assert.equal(input.top?.name, "Anna");
	assert.deepEqual(habits?.style?.hours, input.hourly?.counts);
	assert.doesNotMatch(JSON.stringify(style), /Bruno/);
	// The four weeks end with the period, also when that was years ago.
	const past = await ask(rows, "2025-12-15..2025-12-24");
	assert.deepEqual(past.habits?.style?.measured, {
		start: new Date(2025, 10, 27).getTime(),
		end: new Date(2025, 11, 25).getTime(),
	});
	assert.deepEqual(past.habits?.style?.top, { name: "Bruno", share: 20 / 26, days: 10, musicDays: 10 });
	assert.match(
		past.style?.measured ?? past.style?.why ?? "",
		/from November\s27 to December\s24,\s2025|vom 27\.\sNovember bis 24\.\sDezember\s2025/,
	);
	assert.doesNotMatch(JSON.stringify(past.style), /last 4 weeks|letzten 4 Wochen/);
});

test("ranked by time, the style names the same number 1 as the list, still with its share of the plays", async () => {
	const rows = history(60, 0, () => [
		[14, "Long", "One"],
		...Array.from({ length: 3 }, (_, i): [number, string, string] => [17, "Short", `S${i}`]),
	]).map((r) => (r.artistName === "Long" ? { ...r, playedMs: 900_000 } : { ...r, playedMs: 60_000 }));
	const { habits, input } = await ask(rows, "last-4-weeks", NOW, "minutes");
	assert.equal(input.top?.name, "Long");
	assert.deepEqual(habits?.style?.top, { name: "Long", share: 0.25, days: 28, musicDays: 28 });
	assert.equal((await ask(rows, "last-4-weeks")).habits?.style?.top?.name, "Short");
});

/* ---------------- each rule: true, false, and right at the mark ---------------- */

const summary = (more: Partial<Summary> = {}): Summary => ({ plays: 1000, windowDays: 28, ...more });
const EVENING = Array.from({ length: 24 }, (_, h) => (h >= 17 && h < 23 ? 10 : 0));
const numbers = (more: Partial<StyleNumbers>): StyleNumbers => ({ hours: EVENING, ...more });
const styleOf = (more: Partial<StyleNumbers>, h24 = true) =>
	listenerPersona(
		{ summary: summary(), habits: { style: numbers(more) }, top: undefined, hourly: undefined, genreCount: undefined },
		h24,
	);
const NAMES =
	LANG === "de"
		? { loyal: "Treue Seele", repeat: "Dauerschleife", collect: "Sammelleidenschaft", explore: "Entdeckergeist" }
		: { loyal: "The Loyalist", repeat: "The Repeater", collect: "The Collector", explore: "The Explorer" };

test("each type begins exactly at the number its text names", () => {
	const top = (share: number) => styleOf({ top: { name: "X", share } })?.name;
	assert.notEqual(top(0.19), NAMES.loyal);
	assert.equal(top(0.2), NAMES.loyal);
	assert.equal(top(0.21), NAMES.loyal);
	assert.match(styleOf({ top: { name: "X", share: 0.2 } })?.why ?? "", /at least 20%|mindestens 20\u00a0%/);

	const songs = (perSong: number) => styleOf({ perSong })?.name;
	assert.equal(songs(4), NAMES.repeat);
	assert.notEqual(songs(3.9), NAMES.repeat);
	assert.equal(songs(100 / 70), NAMES.collect);
	assert.equal(songs(1), NAMES.collect);
	assert.notEqual(songs(100 / 69), NAMES.collect);

	const fresh = (newShare: number) => styleOf({ newShare })?.name;
	assert.equal(fresh(0.3), NAMES.explore);
	assert.equal(fresh(0.31), NAMES.explore);
	assert.notEqual(fresh(0.29), NAMES.explore);
});

test("a rule and the number on screen never disagree", () => {
	const axis = (n: Partial<StyleNumbers>, id: string) => styleOf(n)?.axes.find((a) => a.id === id)?.value ?? "";
	// 3.97 is shown as 4, so "at least 4" holds; 3.94 is shown as 3.9.
	assert.match(axis({ perSong: 3.97 }, "songs"), /^4\s/);
	assert.equal(styleOf({ perSong: 3.97 })?.name, NAMES.repeat);
	assert.match(axis({ perSong: 3.94 }, "songs"), /^3[.,]9\s/);
	assert.notEqual(styleOf({ perSong: 3.94 })?.name, NAMES.repeat);
	assert.equal(styleOf({ top: { name: "X", share: 0.196 } })?.name, NAMES.loyal);
	assert.notEqual(styleOf({ top: { name: "X", share: 0.194 } })?.name, NAMES.loyal);
	assert.equal(styleOf({ newShare: 0.296 })?.name, NAMES.explore);
	assert.match(axis({ perSong: 1.04 }, "songs"), /^1 play per song|^1\u00a0Play pro Song/);
	assert.match(axis({ perSong: 1.2 }, "songs"), /plays per song|Plays pro Song/);
});

test("the time axis stands in the part of the day it names", () => {
	const time = (...n: number[]) => styleOf({ hours: parts(...n) })?.axes.find((a) => a.id === "time");
	// A night owl who also listens at noon: the average hour would be the evening.
	const owl = time(10, 45, 0, 46);
	assert.equal(owl?.at, 0.875);
	assert.match(
		owl?.value ?? "",
		/^46% of plays between 23:00 and 05:00$|^46\u00a0% der Plays zwischen 23:00 und 05:00/,
	);
	assert.equal(time(45, 10, 5, 40)?.at, 0.125);
	assert.equal(time(40, 10, 10, 40)?.at, 0.5);
	assert.match(time(40, 10, 10, 40)?.value ?? "", /^(No time of day|Keine Tageszeit)/);
});

test("the axis that makes the type is the only one marked, and lies in an outer quarter", () => {
	for (const n of [
		{ top: { name: "X", share: 0.3 } },
		{ perSong: 6 },
		{ perSong: 1.2 },
		{ newShare: 0.5 },
		{ top: { name: "X", share: 0.21 }, perSong: 9, newShare: 0.31 },
	]) {
		const marked = styleOf(n)?.axes.filter((a) => a.decides) ?? [];
		assert.equal(marked.length, 1);
		assert.ok(marked[0].at <= 0.25 || marked[0].at >= 0.75, `${marked[0].at}`);
	}
	assert.equal(styleOf({ top: { name: "X", share: 0.21 }, perSong: 9 })?.name, NAMES.repeat);
	for (const a of styleOf({ top: { name: "X", share: 1 }, perSong: 900, newShare: 1 })?.axes ?? [])
		assert.ok(a.at >= 0 && a.at <= 1);
});

/** Plays in the four parts of the day: from 5, 11, 17 and 23 o'clock. */
const parts = (...n: number[]) => {
	const hours = Array(24).fill(0);
	[7, 13, 19, 1].forEach((h, i) => {
		hours[h] = n[i];
	});
	return hours;
};

test("'most' is only said of more than half", () => {
	const line = (...n: number[]) => styleOf({ hours: parts(...n) })?.line ?? "";
	const most =
		LANG === "de"
			? /^Die meisten deiner Plays starten zwischen 23:00 und 05:00 Uhr/
			: /^Most of your plays start between 23:00 and 05:00/;
	assert.match(line(9, 20, 20, 51), most);
	assert.doesNotMatch(line(10, 20, 20, 50), most);
	// 37% at night, the finding from the first test wave: a night owl, but not "most".
	assert.doesNotMatch(line(13, 25, 25, 37), most);
	assert.match(line(13, 25, 25, 37), LANG === "de" ? /mehr als zu jeder anderen/ : /more than in any other/);
});

test("a part of the day leads from 35% on, and never in a tie", () => {
	assert.equal(dayPart(parts(20, 23, 23, 34)), null);
	assert.deepEqual(dayPart(parts(20, 22, 23, 35)), { part: 3, share: 0.35 });
	assert.deepEqual(dayPart(parts(36, 21, 21, 22)), { part: 0, share: 0.36 });
	assert.equal(dayPart(parts(40, 40, 10, 10)), null);
	assert.equal(dayPart(Array(24).fill(0)), null);
	// Three parts level and not one play at night: nothing is said about the night.
	assert.match(styleOf({ hours: parts(33, 33, 33, 0) })?.line ?? "", /^(No time of day|Keine Tageszeit)/);
});

test("times follow the clock setting; German always has 24 hours", () => {
	const line = (h24: boolean) => styleOf({ hours: parts(0, 0, 0, 9) }, h24)?.line ?? "";
	assert.match(line(false), LANG === "de" ? /zwischen 23:00 und 05:00 Uhr/ : /between 11 pm and 5 am/);
	assert.match(line(true), LANG === "de" ? /zwischen 23:00 und 05:00 Uhr/ : /between 23:00 and 05:00/);
});

test("7 days and 20 plays are the least for a style", () => {
	const early = (plays: number, windowDays: number, allTime?: boolean) =>
		tooLittle(
			{
				summary: summary({ plays, windowDays }),
				top: undefined,
				hourly: undefined,
				genreCount: 0,
				habits: undefined,
			},
			allTime,
		);
	assert.equal(early(20, 7), null);
	assert.equal(early(19, 7), "plays");
	assert.equal(early(20, 6), "days");
	assert.equal(early(20, 6, true), "data", "all there is: a longer period would not help");
	assert.equal(early(0, 1), null, "an empty period has its own text");
});

test("sources with totals only: repeats need about four weeks, partial or shifted hours say nothing", () => {
	const from = (s: Partial<Summary>, partial?: boolean, approx?: boolean) =>
		listenerPersona({
			summary: summary(s),
			top: undefined,
			hourly: { counts: EVENING, durationMs: [], partial, approx },
			genreCount: undefined,
			habits: undefined,
		});
	assert.equal(from({ uniqueTracks: 200, windowDays: 28 })?.name, NAMES.repeat);
	assert.notEqual(from({ uniqueTracks: 200, windowDays: 183 })?.name, NAMES.repeat);
	assert.ok(from({}));
	assert.equal(from({}, true), null);
	assert.equal(from({}, false, true), null);
	assert.ok(!from({ uniqueTracks: 200 }, true)?.facts.some(([, v]) => v === "17:00"));
});

/* ---------------- sentences ---------------- */

const artists = (...counts: number[]) => ({
	plays: counts.reduce((a, b) => a + b, 0),
	artists: new Map(counts.map((count, i) => [`${i}`, { key: `${i}`, uri: "", name: `A${i}`, count, ms: 0 }])),
});

test("half of the plays: the fewest artists, exactly half counts", () => {
	const few = Array(16).fill(5);
	assert.equal(halfOf(artists(40, 40, ...few))?.artists.length, 2); // 80 of 160
	assert.equal(halfOf(artists(40, 39, ...few))?.artists.length, 3); // 79 of 159
	assert.equal(halfOf(artists(90, ...few)), undefined, "one artist alone is in the hero");
	assert.equal(halfOf(artists(40, 40, 27, 27, 26)), undefined, "3 of 5 artists are not a few");
	assert.equal(halfOf(artists(10, 10, ...Array(19).fill(1))), undefined, "39 plays");
	assert.equal(halfOf(artists(...Array(60).fill(5))), undefined, "30 of 60 artists");
});

test("half is only said of about half", () => {
	const text = (...counts: number[]) => statement({ half: halfOf(artists(...counts)) }, undefined, 100)?.text ?? "";
	assert.match(text(27, 27, ...Array(46).fill(1)), /^Half|^Die Hälfte/); // 54 of 100
	assert.match(text(28, 27, ...Array(45).fill(1)), /^55% of your plays|^55\u00a0% deiner Plays/);
	assert.match(text(48, 47, ...Array(5).fill(1), 0), /^95%|^95\u00a0%/);
});

test("weekends: an hour apart, with enough days of both", () => {
	const days = (week: number, weekend: number, n = 8, m = 4) => [
		...Array(n).fill({ minute: week, weekend: false }),
		...Array(m).fill({ minute: weekend, weekend: true }),
	];
	assert.deepEqual(startsOf(days(480, 660)), { week: 480, weekend: 660 });
	assert.deepEqual(startsOf(days(480, 540)), { week: 480, weekend: 540 });
	assert.equal(startsOf(days(480, 539)), undefined);
	assert.ok(startsOf(days(600, 480)), "earlier counts too");
	const mixed = (later: number) => [
		...days(480, 660, 8, later),
		...Array(8 - later).fill({ minute: 470, weekend: true }),
	];
	assert.ok(startsOf(mixed(6)), "6 of 8 weekend days are later");
	assert.equal(startsOf(mixed(5)), undefined, "5 of 8");
	assert.equal(startsOf(days(480, 660, 7)), undefined);
	assert.equal(startsOf(days(480, 660, 8, 3)), undefined);
});

test("weekend starts come from the plays, music after midnight belongs to the evening before", async () => {
	const rows = history(200, 0, (ago) => {
		const wd = new Date(day(ago)).getDay();
		const first = wd === 0 || wd === 6 ? 11 : 8;
		return [
			[1, "Late", "Night"],
			[first, "Early", "Morning"],
			[20, "Late", "Evening"],
		];
	});
	const { habits } = await ask(rows, "last-4-weeks");
	// Minute 1 and not 0: the second play of a day starts a minute past the hour here.
	assert.deepEqual(habits?.starts, { week: 8 * 60 + 1, weekend: 11 * 60 + 1 });
	const said = statement(habits, undefined, 84, true);
	assert.match(said?.text ?? "", /about 3 hours later|etwa 3 Stunden später/);
	assert.deepEqual(
		said?.rows.map((r) => r.value),
		["08:01", "11:01"],
	);
});

test("a song of one day: from 8 plays and 60% on one day", async () => {
	const base = (ago: number): [number, string, string][] =>
		Array.from({ length: 12 }, (_, i) => [12, `Artist ${i}`, `Song ${ago}-${i}`]);
	const withSong = (onDay: number, other: number) =>
		history(60, 0, (ago) => [
			...base(ago),
			...Array.from({ length: ago === 19 ? onDay : 0 }, (): [number, string, string] => [15, "Mara", "Afterglow"]),
			...(ago < other ? ([[16, "Mara", "Afterglow"]] as [number, string, string][]) : []),
		]);
	const song = async (onDay: number, other: number) => (await ask(withSong(onDay, other), "last-4-weeks")).habits?.song;
	assert.deepEqual(await song(11, 3), {
		name: "Afterglow",
		artistName: "Mara",
		count: 14,
		onDay: 11,
		day: "2026-12-03",
	});
	assert.equal((await song(6, 4))?.onDay, 6);
	assert.equal(await song(5, 4), undefined); // 56%
	assert.equal(await song(7, 0), undefined);
	assert.equal((await song(8, 0))?.count, 8);
	const { habits } = await ask(withSong(11, 3), "last-4-weeks");
	assert.match(
		statement(habits, undefined, 300)?.text ?? "",
		/Afterglow (played 14 times, 11|lief 14\u00a0Mal, davon 11\u00a0Mal)/,
	);
});

test("a date has its year unless it can only be this one", async () => {
	const text = (h: Partial<Habits>, on: string) =>
		statement({ song: { name: "S", artistName: "A", count: 9, onDay: 9, day: on }, ...h }, undefined, 9, true, NOW)
			?.text ?? "";
	assert.doesNotMatch(text({}, "2026-12-02"), /2026/);
	assert.match(text({}, "2024-12-02"), /2024/);
	assert.match(text({ years: true }, "2026-12-02"), /2026/);
	const rows = history(400, 0, () => [[12, "A", "S"]]);
	assert.equal((await ask(rows, "all-time")).habits?.years, true);
	assert.equal((await ask(rows, "this-year")).habits?.years, undefined);
});

test("back after a pause: 90 days, 10 plays before and after, and music in between", async () => {
	const rows = (from: number, back: number, plays: number, silent = false) =>
		history(400, 0, (ago) => [
			...(silent && ago < from && ago > back ? [] : ([[12, "Always", "Song"]] as [number, string, string][])),
			...(ago >= from ? ([[13, "Night Ferry", "Low Tide"]] as [number, string, string][]) : []),
			...(ago <= back && ago > back - plays ? ([[13, "Night Ferry", "Low Tide"]] as [number, string, string][]) : []),
		]);
	const of = async (...a: Parameters<typeof rows>) => (await ask(rows(...a), "last-4-weeks")).habits?.comeback;
	const back = await of(170, 15, 12);
	assert.equal(back?.name, "Night Ferry");
	assert.equal(back?.plays, 12);
	assert.equal(Math.round(((back?.to ?? 0) - (back?.from ?? 0)) / DAY), 155);
	assert.ok(await of(106, 15, 10));
	assert.equal(await of(104, 15, 10), undefined, "89 days");
	assert.equal(await of(170, 15, 9), undefined, "9 plays");
	assert.equal(await of(170, 15, 12, true), undefined, "a file is missing");
	assert.ok(await of(391, 15, 10), "10 plays before");
	assert.equal(await of(392, 15, 10), undefined, "9 plays before");
	const daily = (n: number) =>
		new Map(Array.from({ length: n }, (_, i) => [`2026-03-${String(i + 1).padStart(2, "0")}`, 1]));
	const gap = [{ name: "X", from: at(2026, 2, 1), to: at(2026, 9, 1), plays: 10 }];
	assert.ok(comebackOf(gap, daily(30)));
	assert.equal(comebackOf(gap, daily(29)), undefined);
});

test("the number 1: again, new, or from nowhere", () => {
	const said = (before: number | undefined, complete = true, plays = 20) =>
		statement(undefined, { before, other: "The Lantern Club", complete, span: SPAN }, plays)?.text;
	assert.match(said(1) ?? "", /again|Wieder/);
	assert.match(said(2) ?? "", /The Lantern Club/);
	assert.match(said(undefined) ?? "", /without a single play|ohne einen einzigen Play/);
	assert.match(said(undefined, false) ?? "", /The Lantern Club/);
	assert.equal(said(1, true, 19), undefined);
});

test("the most striking sentence is said, and none names a number of a tile", () => {
	const h: Habits = {
		half: { artists: [10, 9, 8, 7, 6, 5].map((count, i) => ({ name: `A${i}`, count })), plays: 90, of: 40 },
		comeback: { name: "Night Ferry", from: at(2026, 6, 1), to: at(2026, 12, 1), plays: 20 },
	};
	assert.equal(statement(h, undefined, 90)?.id, "comeback");
	assert.equal(statement({ half: h.half }, { before: 1, other: "A0", complete: true, span: SPAN }, 90)?.id, "half");
	assert.equal(statement({}, undefined, 90), null);
	assert.equal(statement(undefined, undefined, 90), null);
});
