/**
 * The listening style month by month in "Your year". Each month is built so that only one rule can
 * hold (every song new, one song each, one artist for most plays), so the expected type follows from
 * the construction.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { monthWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { type MonthStyle, styleLanes, styleSentence, yearStyles } from "../src/web/ui/year-style";

const YEAR = 2026;
const de = LANG === "de";
const NAMES = de
	? { repeat: "Dauerschleife", collect: "Sammelleidenschaft", explore: "Entdeckergeist", loyal: "Treue Seele" }
	: { repeat: "The Repeater", collect: "The Collector", explore: "The Explorer", loyal: "The Loyalist" };
type Kind = keyof typeof NAMES;

/** Ten plays a day of one kind; `n` counts the days, so nothing comes back that shouldn't. */
const SONGS: Record<Kind, (n: number, i: number) => [artist: string, song: string]> = {
	// The same ten songs of ten artists every day.
	repeat: (_, i) => [`Known ${i}`, "Hit"],
	// Ten artists, never the same song twice.
	collect: (n, i) => [`Known ${i}`, `Song ${n}`],
	// Five artists a day that were never there before, two plays of each.
	explore: (n, i) => [`Found ${n} ${i % 5}`, "First"],
	// Seven of ten plays are one artist's, each song twice in four weeks.
	loyal: (n, i) => [i < 7 ? "Constant" : `Known ${i}`, `Track ${n % 14}`],
};

/** Plays from the first day to the last (both included); `kind` says what each day is like. */
function plays(first: Date, last: Date, kind: (d: Date) => Kind | null): PlayEvent[] {
	const rows: PlayEvent[] = [];
	for (let n = 0; ; n++) {
		const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + n);
		if (d > last) return rows;
		const k = kind(d);
		for (let i = 0; k && i < 10; i++) {
			const [artistName, trackName] = SONGS[k](n, i);
			// Spread over the day, so no time of day stands out.
			const startedAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 4 + i * 2, 5).getTime();
			rows.push({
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
		}
	}
}

async function stylesOf(rows: PlayEvent[], now = new Date(YEAR + 1, 1, 1).getTime()) {
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (start, end, onChunk) => {
			await onChunk(rows.filter((r) => r.startedAt >= start && r.startedAt < end));
		},
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const p = makeHistoryProvider(store, "local", "Local");
	const habits = [];
	for (let m = 0; m < 12; m++) {
		const window = monthWindow(YEAR, m, now);
		habits.push(window.start < window.end ? await p.habits?.({ window, rank: "streams", limit: 1 }) : undefined);
	}
	return yearStyles(habits, YEAR, rows[0]?.startedAt, true);
}
const names = (s: { months: (MonthStyle | null)[] }) => s.months.map((m) => m?.name ?? null);
const LONG_AGO = new Date(YEAR - 1, 0, 1);

test("year style: every month has the type it was built to have", async () => {
	const order: Kind[] = ["repeat", "collect", "explore", "loyal"];
	const got = await stylesOf(plays(LONG_AGO, new Date(YEAR, 11, 31), (d) => order[d.getMonth() % 4]));
	assert.deepEqual(
		names(got),
		Array.from({ length: 12 }, (_, m) => NAMES[order[m % 4]]),
	);
	assert.equal(got.withoutNew, false);
});

test("year style: a month with too few plays or days has none", async () => {
	// Nothing in March, one day in April (10 plays), and the data ends on 4 July.
	const got = await stylesOf(
		plays(LONG_AGO, new Date(YEAR, 6, 4), (d) =>
			d.getFullYear() === YEAR && (d.getMonth() === 2 || (d.getMonth() === 3 && d.getDate() > 1)) ? null : "repeat",
		),
	);
	const r = NAMES.repeat;
	assert.deepEqual(names(got), [r, r, null, null, r, r, null, null, null, null, null, null]);
});

test("year style: the running month counts from its seventh day on", async () => {
	const until = (day: number) =>
		stylesOf(
			plays(LONG_AGO, new Date(YEAR, 5, day), () => "repeat"),
			new Date(YEAR, 5, day, 23, 50).getTime(),
		);
	assert.equal(names(await until(6))[5], null);
	assert.equal(names(await until(7))[5], NAMES.repeat);
	assert.equal(names(await until(7))[6], null);
});

test("year style: where the data begins is no change of style", async () => {
	// Always new artists, from 15 January on. They can't be told before mid-April, so no month is judged by them.
	const got = await stylesOf(plays(new Date(YEAR, 0, 15), new Date(YEAR, 11, 31), () => "explore"));
	assert.equal(got.months[0], null, "January has no four weeks");
	assert.equal(new Set(names(got).slice(1)).size, 1);
	assert.ok(!names(got).includes(NAMES.explore));
	assert.equal(got.withoutNew, true);
	// With the year before in the data they are what they are.
	const full = await stylesOf(plays(LONG_AGO, new Date(YEAR, 11, 31), () => "explore"));
	assert.deepEqual(names(full), Array(12).fill(NAMES.explore));
	assert.equal(full.withoutNew, false);
	// Left out without any difference, so there is nothing to say about it.
	const same = await stylesOf(plays(new Date(YEAR, 0, 1), new Date(YEAR, 11, 31), () => "repeat"));
	assert.equal(same.withoutNew, false);
});

/** "AAB.": a letter per month, a dot for a month without a style. */
const from = (text: string) =>
	Array.from({ length: 12 }, (_, m) => (/[A-Z]/.test(text[m] ?? "") ? { name: text[m], proof: "" } : null));
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const say = (text: string) => styleSentence(from(text), MONTHS);

test("year style: the sentence fits one style, one change, many changes and twelve styles", () => {
	const texts: [string, string, string][] = [
		["AAAAAAAAAAAA", "A, all year long.", "A, das ganze Jahr lang."],
		["..AAAAA.AA", "A in all 7 months measured.", "A in allen 7 gemessenen Monaten."],
		["AAAAABBBBBBB", "A until May, B from Jun.", "Bis May A, ab Jun B."],
		[".AA..BB", "A until Mar, B from Jun.", "Bis Mar A, ab Jun B."],
		["AB", "A until Jan, B from Feb.", "Bis Jan A, ab Feb B."],
		["ABAAACA", "Most often A: in 5 of 7 months.", "Am häufigsten A: in 5 von 7 Monaten."],
		["ABABAB", "2 styles in 6 months, and none is ahead.", "2 Stile in 6 Monaten, und keiner liegt vorn."],
		["ABCDEFGHIJKL", "12 styles in 12 months, and none is ahead.", "12 Stile in 12 Monaten, und keiner liegt vorn."],
	];
	for (const [months, en, german] of texts) assert.equal(say(months), de ? german : en, months);
});

test("year style: the most frequent lane is on top, then the one that came first", () => {
	assert.deepEqual(
		styleLanes(from("CABBA.B")).map((l) => [l.name, l.months]),
		[
			["B", [2, 3, 6]],
			["A", [1, 4]],
			["C", [0]],
		],
	);
});
