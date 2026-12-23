/**
 * Which days a sentence on Home is about: the four weeks after a comeback, the first play of a day,
 * the days a number 1 is compared with, and how much of a period the data covers. The numbers for
 * the long history come from expected-habits.py, the others follow from how the plays are made.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { MemoryLog } from "../src/shared/providers/local/memories";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { comparedWhen, listenerPersona, noStyle, type StyleInput, statement } from "../src/web/ui/insights";
import allExpected from "./expected-habits.json";
import { at } from "./helpers";

const zone = (process.env.TZ ?? "UTC") as keyof typeof allExpected;

const play = (startedAt: number, artistName: string, trackName = "Song"): PlayEvent => ({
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

async function ask(rows: PlayEvent[], id: PeriodId, now: number) {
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
	const window = periodWindow(id, now);
	const args = { window, rank: "streams" as const, limit: 10 };
	const [summary, habits, top] = await Promise.all([p.summary?.(args), p.habits?.(args), p.topArtists?.(args)]);
	const input: StyleInput = { summary, habits, top: top?.[0], hourly: undefined, genreCount: 0 };
	return { habits, input, window };
}

/** The same history as in expected-habits.py, up to and with 22 or 30 December 2026. */
function history(last: number): PlayEvent[] {
	const rows: PlayEvent[] = [];
	for (let n = 0; ; n++) {
		const d = new Date(2025, 9, 1 + n);
		const [y, m, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
		if (d.getTime() > last) return rows;
		const add = (name: string, h: number, ...minutes: number[]) => {
			for (const min of minutes) rows.push(play(at(y, m, day, h, min), name));
		};
		const on = y * 10_000 + m * 100 + day;
		const weekend = d.getDay() % 6 === 0;
		add("Band", weekend ? ([1, 7, 15, 21, 29].includes(day) ? 13 : 19) : 9, 0, 5, 10);
		if (day === 1) add("Night", 0, 10);
		if (on >= 20260521 && on <= 20260530) add("Mira", 20, 0, 5);
		if (on >= 20261127) add("Mira", 20, 0, 5, 10, 15, 20);
		if (!weekend && ((on >= 20260401 && on <= 20260417) || on >= 20261020)) add("Nils", 12, 0);
		if (!weekend && on > 20261020) add("Nils", 11, 30);
	}
}

for (const [end, periods] of Object.entries(allExpected[zone] ?? allExpected.UTC))
	test(`data up to ${end}: the first play of a day, and the four weeks after a comeback`, async () => {
		const [y, m, d] = end.split("-").map(Number);
		const rows = history(at(y, m, d));
		for (const [id, want] of Object.entries(periods)) {
			const { habits } = await ask(rows, id as PeriodId, at(y, m, d, 23, 50));
			assert.deepEqual(habits?.starts ?? null, want.starts, `${id}: starts`);
			const c = habits?.comeback;
			const got = c ? { name: c.name, to: c.to, plays: c.plays, open: !!c.open } : null;
			assert.deepEqual(got, want.comeback, `${id}: comeback`);
		}
	});

test("a comeback says four weeks only when they are over", () => {
	const rows = (open?: true) =>
		statement(
			{ comeback: { name: "Mira", from: at(2026, 5, 30), to: at(2026, 11, 27), plays: 125, open } },
			undefined,
			0,
		)?.rows.map((r) => r.label)[2];
	assert.equal(rows(), LANG === "de" ? "Plays in den 4 Wochen danach" : "Plays in the 4 weeks after");
	assert.equal(rows(true), LANG === "de" ? "Plays seitdem" : "Plays since then");
});

/* ---------------- the days a number 1 is compared with ---------------- */

/** With plain spaces. */
const plain = (text: string | undefined) => text?.replace(/\u00a0/g, " ");

test("the days compared with are named, with the time of day while the period runs", () => {
	const when = (id: PeriodId, now: number) => {
		const span = periodWindow(id, now).previous;
		assert.ok(span);
		return plain(comparedWhen({ span, yesterday: id === "today" }, true));
	};
	const now = at(2026, 12, 10, 11, 5);
	const say = (de: string, en: string) => (LANG === "de" ? de : en);
	assert.equal(when("today", now), say("gestern bis 11:05 Uhr", "yesterday up to 11:05"));
	assert.equal(
		when("this-month", now),
		say("vom 1. bis 10. Nov. 2026, bis 11:05 Uhr", "from Nov 1 to 10, 2026, up to 11:05"),
	);
	// Tuesday, 8 December: the Monday and Tuesday before. On a Monday it is a single day.
	assert.equal(
		when("this-week", at(2026, 12, 8, 9)),
		say("vom 30. Nov. bis 1. Dez. 2026, bis 09:00 Uhr", "from Nov 30 to Dec 1, 2026, up to 09:00"),
	);
	assert.equal(
		when("this-week", at(2026, 12, 7, 9)),
		say("am 30. Nov. 2026, bis 09:00 Uhr", "on Nov 30, 2026, up to 09:00"),
	);
	// The last day of a month is not over yet, so it is not the whole month.
	assert.equal(
		when("this-month", at(2026, 12, 31, 9)),
		say("vom 1. bis 30. Nov. 2026, bis 09:00 Uhr", "from Nov 1 to 30, 2026, up to 09:00"),
	);
	assert.equal(when("last-month", now), say("im Oktober 2026", "in October 2026"));
	assert.equal(when("2026-11-11..2026-11-20", now), say("vom 1. bis 10. Nov. 2026", "from Nov 1 to 10, 2026"));
});

test("every sentence about number 1 names those days, and so does its proof", () => {
	const span = { start: at(2026, 11, 1), end: at(2026, 11, 10, 11, 5) + 1 };
	const said = (before?: number) => statement(undefined, { before, other: "Yara", complete: true, span }, 300, true);
	const days = LANG === "de" ? "om 1. bis 10. Nov. 2026, bis 11:05 Uhr" : "rom Nov 1 to 10, 2026, up to 11:05";
	for (const before of [undefined, 1, 2]) {
		assert.ok(plain(said(before)?.text)?.includes(days), said(before)?.text);
		assert.equal(plain(said(before)?.rows[1].label), (LANG === "de" ? "V" : "F") + days);
	}
});

/* ---------------- how much of the period the data covers ---------------- */

/** `perDay` plays on each of the last `days` days up to 22 December 2026. */
const recent = (days: number, perDay: number, artists = 5) =>
	Array.from({ length: days * perDay }, (_, i) =>
		play(at(2026, 12, 22 - Math.floor(i / perDay), 10, i % perDay), `A${i % artists}`, `S${i}`),
	);
const NOW = at(2026, 12, 22, 23, 50);

test("a style takes 7 days of data, however long the period is", async () => {
	for (const id of ["this-year", "this-month", "last-4-weeks", "last-6-months", "all-time"] as const) {
		for (const days of [3, 6]) {
			const { habits, input, window } = await ask(recent(days, 20), id, NOW);
			assert.equal(habits?.style, undefined, `${id}, ${days} days`);
			assert.equal(listenerPersona(input), null);
			const why = plain(noStyle(input, window, "X")) ?? "";
			assert.match(why, /7 days and 20 plays\.$|7 Tage und 20 Plays\.$/);
			if (id !== "all-time") assert.match(why, new RegExp(`only ${days} days|nur ${days} Tage`));
		}
		const { habits, input } = await ask(recent(7, 20), id, NOW);
		assert.ok(habits?.style, `${id}, 7 days`);
		assert.ok(listenerPersona(input));
	}
	const one = await ask(recent(1, 30), "this-month", NOW);
	assert.match(noStyle(one.input, one.window, "X") ?? "", /only one day|nur einen Tag/);
	// The tile "3 of 22 days" still counts the days of the period.
	const { input } = await ask(recent(3, 20), "this-month", NOW);
	assert.deepEqual([input.summary?.windowDays, input.summary?.knownDays], [22, 3]);
});

/* ---------------- blocks of four weeks ---------------- */

/** `n` plays spread over the block of 28 days that ends `ago` days before today. */
const block = (ago: number, n: number, of: (i: number) => [artist: string, song: string]) =>
	Array.from({ length: n }, (_, i) => play(at(2026, 12, 22 - ago - (i % 28), 12, i % 60), ...of(i)));

test("four weeks with fewer than 20 plays don't count for the plays per song", async () => {
	const perSong = async (older: number) => {
		const rows = [
			...block(0, 40, (i) => ["A", `S${i % 20}`]), // 2 plays per song
			...block(28, older, (i) => ["A", `Old ${i}`]), // 1 play per song
			...block(56, 28, () => ["A", "First"]).slice(27), // the data begins two blocks back
		];
		return (await ask(rows, "all-time", NOW)).habits?.style?.perSong;
	};
	// 27 days before the oldest block there is one play more, too few for a block of its own.
	assert.equal(await perSong(19), 2);
	assert.equal(await perSong(20), 1.5);
});

test("new artists: from ten artists on, and new only in the four weeks they were first heard in", async () => {
	const known = (n: number, ago: number) => block(ago, 40, (i) => [`Known ${i % n}`, `${i}`]);
	const early = known(5, 300);
	const share = async (rows: PlayEvent[], id: PeriodId) =>
		(await ask([...early, ...rows], id, NOW)).habits?.style?.newShare;
	assert.equal(await share(known(9, 0), "last-4-weeks"), undefined);
	assert.equal(await share(known(10, 0), "last-4-weeks"), 0.5);
	// The same ten artists in both blocks: five of ten new in the first, none in the second.
	const both = await share([...known(10, 28), ...known(10, 0)], "2026-10-28..2026-12-22");
	assert.equal(both, 0.25);
});

test("the type for many genres ends where its text says: 15% for the largest", () => {
	const name = (known: number) =>
		listenerPersona({
			summary: { plays: 1000, windowDays: 28 },
			habits: { style: { hours: Array(24).fill(1), genre: { name: "pop", share: known, known, tagged: 1, of: 20 } } },
			top: undefined,
			hourly: undefined,
			genreCount: 20,
		})?.name;
	const hopper = LANG === "de" ? "Genre-Hopping" : "The Genre Hopper";
	assert.equal(name(0.15), hopper);
	assert.notEqual(name(0.16), hopper);
});

/* ---------------- years ago today ---------------- */

test("the first play on 29 February was not 'today' on the 28th", () => {
	const log = new MemoryLog();
	log.add(play(at(2023, 9, 1, 12), "Someone"));
	for (let i = 0; i < 60; i++) log.add(play(at(2024, 2, 29, 12, i), "Leap"));
	const today = (y: number, m: number, d: number) => log.milestone(at(y, m, d, 18))?.today;
	assert.equal(today(2027, 2, 28), false);
	assert.equal(today(2027, 3, 1), false);
	assert.equal(today(2028, 2, 28), undefined, "not yet");
	assert.equal(today(2028, 2, 29), true);
	assert.equal(today(2028, 3, 1), false);
});
