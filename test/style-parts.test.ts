/**
 * The listening style is picked from several answers. With one of them missing or from another time it
 * is the same as with all of them, or there is none: never the next rule in line. The types expected here
 * follow by hand from the numbers and the marks named in the texts of the app (20% of the plays for one
 * artist, 15% for the top genre, 35% for a part of the day, 4 plays per song in four weeks).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { Habits } from "../src/shared/providers/local/habits";
import type { Buckets, Summary, TopArtist, TopGenre } from "../src/shared/providers/types";
import type { Query } from "../src/web/ui/data";
import {
	listenerPersona,
	namesGenre,
	type Persona,
	type StyleAnswers,
	styleGaps,
	styleInput,
} from "../src/web/ui/insights";
import { endUnknown } from "../src/web/ui/share/card-end";
import { at } from "./helpers";

const de = LANG === "de";
const LOYAL = de ? "Treue Seele" : "The Loyalist";
const HOPPER = de ? "Genre-Hopping" : "The Genre Hopper";
const NIGHT = de ? "Nachteule" : "The Night Owl";
const REPEAT = de ? "Dauerschleife" : "The Repeater";

const NOW = at(2026, 12, 23, 18);
const ASKED = { start: at(2026, 1, 1), end: NOW };
const ok = <T>(data: T): Query<T> => ({
	supported: true,
	status: "success",
	refreshing: false,
	data,
	span: ASKED,
	asked: ASKED,
	retry() {},
});
/** The source doesn't have it at all. */
const none: Query<never> = { ...ok(undefined as never), supported: false, status: "loading", data: undefined };

/** What can happen to one answer. */
const TROUBLE: Record<string, <T>(q: Query<T>) => Query<T>> = {
	"failed, nothing there": (q) => ({ ...q, status: "error", data: undefined, error: new Error("502") }),
	"failed, the one from six hours ago stays": (q) => ({
		...q,
		span: { ...ASKED, end: NOW - 6 * 3_600_000 },
		error: new Error("502"),
	}),
	"from six hours ago, the next one is on its way": (q) => ({
		...q,
		span: { ...ASKED, end: NOW - 6 * 3_600_000 },
		refreshing: true,
	}),
	"from before an import": (q) => ({ ...q, superseded: true, refreshing: true }),
};

const hours = (night: number): Buckets => ({
	counts: Array.from({ length: 24 }, (_, h) => (h >= 23 || h < 5 ? night : 10)),
	durationMs: Array(24).fill(0),
});
const artist = (count: number): TopArtist => ({ rank: 1, uri: "", name: "Band A", count });
const genres = (top: number): TopGenre[] =>
	Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, name: `genre ${i}`, count: top - i, share: (top - i) / 1000 }));
const sums = (more: Partial<Summary> = {}): Summary => ({ plays: 1000, windowDays: 357, ...more });
const topGenre = (count: number) => ({ name: "genre 0", share: count / 1000, playShare: count / 1000 });
const flat = Array(24).fill(10);

/** Each source with the answers it has, and the type that wins when all are there. */
const CASES: [what: string, type: string, answers: StyleAnswers][] = [
	[
		"stats.fm, 33% one artist",
		LOYAL,
		{
			summary: ok(sums({ topGenre: topGenre(400) })),
			artists: ok([artist(330)]),
			hourly: ok(hours(10)),
			genres: ok(genres(400)),
			habits: none,
		},
	],
	[
		"stats.fm, top genre 6%",
		HOPPER,
		{
			summary: ok(sums({ topGenre: topGenre(60) })),
			artists: ok([artist(300)]),
			hourly: ok(hours(10)),
			genres: ok(genres(60)),
			habits: none,
		},
	],
	[
		"Last.fm, 33% one artist",
		LOYAL,
		{ summary: ok(sums()), artists: ok([artist(330)]), hourly: ok(hours(10)), genres: none, habits: none },
	],
	[
		// 6 x 90 = 540 of 720 plays between 11 pm and 5 am.
		"Last.fm, mostly at night",
		NIGHT,
		{ summary: ok(sums()), artists: ok([artist(50)]), hourly: ok(hours(90)), genres: none, habits: none },
	],
	[
		"ListenBrainz, statistics, 33% one artist",
		LOYAL,
		{
			summary: ok(sums({ service: { countedAt: NOW } })),
			artists: ok([artist(330)]),
			hourly: ok({ ...hours(90), approx: true }),
			genres: none,
			habits: none,
		},
	],
	[
		"imported history, 5 plays per song",
		REPEAT,
		{
			summary: ok(sums()),
			artists: ok([artist(100)]),
			hourly: ok(hours(90)),
			genres: ok(genres(400)),
			habits: ok({ style: { hours: flat, perSong: 5 } } as Habits),
		},
	],
];

function read(answers: StyleAnswers): Persona | null {
	const { lost, apart } = styleGaps(answers);
	return lost || apart ? null : listenerPersona(styleInput(answers), true);
}

test("with all answers each source has its type", () => {
	for (const [what, type, answers] of CASES) assert.equal(read(answers)?.name, type, what);
});

test("with one answer missing or old it is the same type or none", () => {
	for (const [what, type, answers] of CASES)
		for (const part of Object.keys(answers) as (keyof StyleAnswers)[])
			for (const [how, broken] of Object.entries(TROUBLE)) {
				if (!answers[part].supported) continue;
				const some = { ...answers, [part]: broken(answers[part] as Query<object>) } as StyleAnswers;
				const name = read(some)?.name;
				assert.ok(name === undefined || name === type, `${what}, ${part} ${how}: ${name}`);
				// What the source works out itself doesn't need the lists.
				if (answers.habits.supported && part !== "summary" && part !== "habits") assert.equal(name, type, what);
				else assert.equal(name, undefined, `${what}, ${part} ${how}`);
			}
});

test("the one that failed is named, so it can be asked again", () => {
	for (const [what, , answers] of CASES) {
		const failed = TROUBLE["failed, nothing there"];
		if (answers.habits.supported) {
			const habits = failed(answers.habits);
			assert.equal(styleGaps({ ...answers, habits }).lost, habits, what);
		} else {
			const artists = failed(answers.artists);
			assert.equal(styleGaps({ ...answers, artists }).lost, artists, what);
		}
	}
});

test("all answers from this morning still tell the type", () => {
	const old = TROUBLE["failed, the one from six hours ago stays"];
	for (const [what, type, a] of CASES) {
		const all = Object.fromEntries(
			Object.entries(a).map(([k, q]) => [k, q.supported ? old(q as Query<object>) : q]),
		) as unknown as StyleAnswers;
		assert.equal(read(all)?.name, type, what);
	}
});

test("too few plays are no style, whatever else failed", () => {
	const [, , a] = CASES[0];
	const few = { ...a, summary: ok(sums({ plays: 12 })), artists: TROUBLE["failed, nothing there"](a.artists) };
	assert.deepEqual(styleGaps(few), { apart: false });
	assert.equal(read(few), null);
});

test("a summary that came without its top genre doesn't lose the type: the list has it", () => {
	const [, , a] = CASES[1];
	const without = read({ ...a, summary: ok(sums()) });
	assert.deepEqual(without, read(a));
	assert.equal(without && namesGenre(without), true);
});

test("ListenBrainz's statistics without the number of songs tell no style for a month", () => {
	const [, , a] = CASES[4];
	const month = (more: Partial<Summary>) => ({
		...a,
		summary: ok(sums({ windowDays: 30, service: { countedAt: NOW }, ...more })),
	});
	// 1000 plays of 100 songs are 10 each.
	assert.equal(read({ ...month({ uniqueTracks: 100 }), artists: ok([artist(210)]) })?.name, REPEAT);
	assert.equal(read({ ...month({}), artists: ok([artist(210)]) }), null);
	// A year isn't measured by its songs.
	assert.equal(read(a)?.name, LOYAL);
});

test("only the genre hopper's card names a genre", () => {
	for (const [what, type, answers] of CASES) {
		const persona = read(answers);
		assert.equal(persona && namesGenre(persona), type === HOPPER, what);
	}
});

/* ---------------- the last day on a card ---------------- */

test("no last day on a card when the summary is from another time than its list", () => {
	const sum = ok(sums({ dataUntil: at(2026, 12, 22, 12) }));
	const list = ok([artist(330)]);
	const morning = TROUBLE["failed, the one from six hours ago stays"];
	assert.equal(endUnknown("listenbrainz", "this-year", sum, list), false);
	assert.equal(endUnknown("listenbrainz", "this-year", morning(sum), list), true);
	assert.equal(endUnknown("listenbrainz", "this-year", sum, morning(list)), true);
	assert.equal(endUnknown("listenbrainz", "this-year", morning(sum), morning(list)), false);
	assert.equal(endUnknown("listenbrainz", "all-time", morning(sum), list), false);
	// These always count up to now.
	assert.equal(endUnknown("lastfm", "this-year", morning(sum), list), false);
});

test("five minutes after midnight the summary from just before it doesn't speak for the new day", () => {
	const now = { start: ASKED.start, end: at(2026, 12, 24, 0, 5) };
	const before = { start: ASKED.start, end: at(2026, 12, 23, 23, 58) };
	const sum = { ...ok(sums()), asked: now, span: before, error: new Error("502") };
	assert.equal(endUnknown("listenbrainz", "this-year", sum, { ...ok([artist(1)]), asked: now, span: now }), true);
});
