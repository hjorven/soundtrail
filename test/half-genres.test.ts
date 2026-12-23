/**
 * The listening style while genres are still being looked up, and why there is none when the data
 * ends within the period. Every expected value follows from how the plays are made: 25 a day for
 * 28 days, 11 of them by 56 artists who are all "indie" (308 of 700, 44%), the other 14 spread
 * over 24 artists and 12 genres (at most 33 of 700 each, under 5%).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { StyleNumbers } from "../src/shared/providers/local/habits";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { freePeriod, monthWindow, type PeriodWindow, periodWindow } from "../src/shared/providers/periods";
import type { ArtistRecord, PlayEvent } from "../src/shared/types/play-event";
import { listenerPersona, noStyle, type StyleInput } from "../src/web/ui/insights";
import { yearStyles } from "../src/web/ui/year-style";
import { at } from "./helpers";

const HOPPER = LANG === "de" ? "Genre-Hopping" : "The Genre Hopper";
const NOW = at(2026, 12, 28, 23, 50);
const uriOf = (name: string) => `listening-stats:artist:${name}`;

const play = (startedAt: number, artistName: string, trackName: string): PlayEvent => ({
	trackUri: `spotify:track:${artistName}:${trackName}`,
	trackName,
	artistName,
	artistUri: uriOf(artistName),
	albumName: "Album",
	albumUri: "",
	durationMs: 0,
	playedMs: 180_000,
	startedAt,
	endedAt: startedAt + 180_000,
	type: "play",
});

/** The artists in the order they are looked up: the most played first, the indie ones last. */
const MANY = Array.from({ length: 24 }, (_, i) => `Many ${i}`);
const INDIE = Array.from({ length: 56 }, (_, i) => `Indie ${i}`);
const ALL = [...MANY, ...INDIE];
const genresOf = (name: string) => (name.startsWith("Indie") ? ["indie"] : [`genre ${Number(name.slice(5)) % 12}`]);

/** 1 to 28 December; `rename` puts other names in place of the indie ones. */
const plays = (rename = (name: string) => name) =>
	Array.from({ length: 28 * 25 }, (_, n) => {
		const [day, i] = [Math.floor(n / 25), n % 25];
		const artist = i < 11 ? rename(INDIE[(day * 11 + i) % 56]) : MANY[(day * 14 + i - 11) % 24];
		return play(at(2026, 12, 1 + day, 8 + Math.floor(i / 2), (i % 2) * 30), artist, `Song ${day % 2}`);
	});

function providerOf(rows: PlayEvent[], records: Map<string, string[]>) {
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (start, end, onChunk) => {
			await onChunk(rows.filter((r) => r.startedAt >= start && r.startedAt < end));
		},
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () =>
			new Map(
				[...records].map(([name, genres]): [string, ArtistRecord] => [
					uriOf(name),
					{ uri: uriOf(name), name, genres, imageUrl: null, updatedAt: NOW },
				]),
			),
	};
	return makeHistoryProvider(store, "local", "Local");
}

async function styleIn(
	rows: PlayEvent[],
	records: Map<string, string[]>,
	window: PeriodWindow = periodWindow("last-4-weeks", NOW),
) {
	const p = providerOf(rows, records);
	const args = { window, rank: "streams" as const, limit: 10 };
	const [summary, habits, top] = await Promise.all([p.summary?.(args), p.habits?.(args), p.topArtists?.(args)]);
	const input: StyleInput = { summary, habits, top: top?.[0], hourly: undefined, genreCount: undefined };
	return { input, habits, name: listenerPersona(input)?.name };
}

const lookedUp = (names: string[], genres = genresOf) => new Map(names.map((n) => [n, genres(n)]));

/* ---------------- genres that are still missing ---------------- */

test("a genre with 44% of the plays that is looked up last never makes a genre hopper", async () => {
	const rows = plays();
	const whole = await styleIn(rows, lookedUp(ALL));
	assert.ok(whole.name && whole.name !== HOPPER);
	assert.equal(whole.habits?.style?.genre?.name, "indie");
	for (let n = 0; n <= ALL.length; n++) {
		const { name, habits } = await styleIn(rows, lookedUp(ALL.slice(0, n)));
		assert.equal(name, whole.name, `${n} of 80 looked up`);
		// The same month in "Your year".
		const months = Array.from({ length: 12 }, (_, m) => (m === 11 ? habits : undefined));
		assert.notEqual(yearStyles(months, 2026, at(2020, 1, 1)).months[11]?.name, HOPPER, `${n} of 80, year`);
	}
	// The case that went wrong: 24 artists, 56% of the plays, and none of the 12 genres over 9% of those.
	const half = await styleIn(rows, lookedUp(MANY));
	assert.equal(half.habits?.style?.genre?.tagged, 392 / 700);
	assert.equal(half.habits?.style?.genre?.pending, 308 / 700);
});

test("artists who were looked up and have no genre, or have no name, don't keep the type open", async () => {
	const none = (name: string) => (name.startsWith("Indie") ? [] : genresOf(name));
	assert.equal((await styleIn(plays(), lookedUp(ALL, none))).name, HOPPER);
	const nameless = await styleIn(
		plays(() => "Unknown artist"),
		lookedUp(MANY),
	);
	assert.equal(nameless.habits?.style?.genre?.pending, 0);
});

test("a genre hopper once the missing artists can't lift a genre over 15% any more", () => {
	const type = (genre: StyleNumbers["genre"]) =>
		listenerPersona({
			summary: { plays: 1000, windowDays: 28 },
			habits: { style: { hours: Array(24).fill(1), genre } },
			top: undefined,
			hourly: undefined,
			genreCount: undefined,
		})?.name;
	const genre = (pending?: number) => ({ name: "pop", share: 0.1, known: 0.1 / 0.9, tagged: 0.9, of: 20, pending });
	// All of them pop at worst: (10 + 4) of (90 + 4) are 14.9%, (10 + 4.5) of (90 + 4.5) are 15.3%.
	assert.equal(type(genre(0.04)), HOPPER);
	assert.notEqual(type(genre(0.045)), HOPPER);
	assert.equal(type(genre(0)), HOPPER);
	assert.equal(type(genre()), HOPPER);
});

/* ---------------- data that ends within the period ---------------- */

const plain = (text: string | undefined) => text?.replace(/\u00a0/g, " ") ?? "";
const covers = (n: number) =>
	LANG === "de" ? `Deine Daten decken nur ${n} Tage` : `Your data covers only ${n} days of this period.`;
const SHORT = LANG === "de" ? /Zeitraum ist zu kurz/ : /period is too short/;

test("data that ends early is named as the reason, not the length of the period", async () => {
	// Ten plays a day from 1 October to 27 November, asked on 22 December: the four weeks begin on
	// 25 November, so the data covers the 25th, 26th and 27th.
	const rows = Array.from({ length: 58 * 10 }, (_, n) =>
		play(at(2026, 10, 1 + Math.floor(n / 10), 9 + (n % 10)), `Band ${n % 10}`, "Song"),
	);
	const why = async (window: PeriodWindow) =>
		plain(noStyle((await styleIn(rows, new Map(), window)).input, window, "X"));
	const now = at(2026, 12, 22, 12);
	assert.ok((await why(periodWindow("last-4-weeks", now))).startsWith(covers(3)));
	assert.ok((await why(periodWindow(freePeriod(at(2026, 11, 22), at(2026, 12, 20)), now))).startsWith(covers(6)));
	assert.equal(
		await why(periodWindow(freePeriod(at(2026, 11, 21), at(2026, 12, 20)), now)),
		"",
		"seven days are enough",
	);
	// Three days are picked, or have passed: then the period is what's short.
	assert.match(await why(periodWindow(freePeriod(at(2026, 11, 25), at(2026, 11, 27)), now)), SHORT);
	assert.match(await why(monthWindow(2026, 9, at(2026, 10, 3, 23, 50))), SHORT);
});
