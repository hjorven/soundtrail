/**
 * What ListenBrainz's numbers are counted from. Its own statistics end yesterday and split days in UTC, as those
 * of the service do; expected numbers come from expected-online.py or are counted by hand from the made-up plays.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { forgetAnswers } from "../src/shared/providers/once";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import expected from "./expected-online.json";
import { at } from "./helpers";

const NOW = Date.UTC(2026, 11, 22, 12, 30);
const DAY = 86_400;
interface Play {
	at: number;
	song: number;
	/** Which of the song's recordings. */
	version?: number;
}

let urls: URL[] = [];
let running = 0;
let most = 0;
let answer: (u: URL) => unknown;
const realFetch = globalThis.fetch;
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	forgetAnswers();
	urls = [];
	running = 0;
	most = 0;
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		urls.push(u);
		most = Math.max(most, ++running);
		await new Promise((r) => setImmediate(r));
		running--;
		const payload = answer(u);
		return payload ? Response.json({ payload }) : new Response(null, { status: 204 });
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});
const args = (id: PeriodId, limit = 50) => ({ window: periodWindow(id, Date.now()), rank: "streams" as const, limit });
const pagesOf = () => urls.filter((u) => u.searchParams.has("max_ts")).length;

const utc = (y: number, m: number, d = 1) => Date.UTC(y, m, d) / 1000;
/** The ranges on 22 December 2026, and the starts of their buckets. */
const RANGES: Record<string, { from: number; to: number; buckets: number[] }> = {
	all_time: { from: utc(2002, 0), to: utc(2027, 0), buckets: [utc(2025, 0), utc(2026, 0)] },
	this_year: { from: utc(2026, 0), to: utc(2027, 0), buckets: Array.from({ length: 12 }, (_, m) => utc(2026, m)) },
	this_month: {
		from: utc(2026, 11),
		to: utc(2027, 0),
		buckets: Array.from({ length: 22 }, (_, d) => utc(2026, 11, d + 1)),
	},
	month: {
		from: utc(2026, 10),
		to: utc(2026, 11),
		buckets: Array.from({ length: 30 }, (_, d) => utc(2026, 10, d + 1)),
	},
	this_week: { from: utc(2026, 11, 21), to: utc(2026, 11, 28), buckets: [utc(2026, 11, 21), utc(2026, 11, 22)] },
};

let accounts = 0;
/** `plays`, newest first, are there at once; the statistics only hold `counted`, up to midnight UTC. */
function account(plays: Play[], counted = plays.filter((p) => p.at < utc(2026, 11, 22))) {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: `count${++accounts}` }));
	answer = (u) => {
		const q = u.searchParams;
		if (u.pathname.endsWith("/listen-count")) return { count: plays.length };
		if (u.pathname.endsWith("/listens")) {
			const max = Number(q.get("max_ts") ?? Number.POSITIVE_INFINITY);
			const listens = plays
				.filter((p) => p.at < max)
				.slice(0, Number(q.get("count")))
				.map((p) => ({
					listened_at: p.at,
					track_metadata: {
						track_name: `Song ${p.song}`,
						artist_name: `Artist ${p.song % 13}`,
						release_name: `Album ${p.song % 26}`,
						mbid_mapping: { recording_mbid: `song-${p.song}-${p.version ?? 0}` },
					},
				}));
			return { count: listens.length, listens, oldest_listen_ts: plays.at(-1)?.at ?? 0 };
		}
		const range = RANGES[q.get("range") ?? ""];
		const mine = counted.filter((p) => p.at >= range?.from && p.at < range?.to);
		if (!mine.length) return null;
		const head = { from_ts: range.from, to_ts: range.to, last_updated: utc(2026, 11, 22) + 5 * 3600 };
		const top = (key: (p: Play) => number) => {
			const by = new Map<number, number>();
			for (const p of mine) by.set(key(p), (by.get(key(p)) ?? 0) + 1);
			return [...by].sort((a, b) => b[1] - a[1]);
		};
		switch (u.pathname.split("/").at(-1)) {
			case "listening-activity":
				return {
					...head,
					to_ts: Math.min(range.to, utc(2026, 11, 22)),
					listening_activity: range.buckets.map((from_ts, i) => ({
						from_ts,
						listen_count: mine.filter((p) => p.at >= from_ts && p.at < (range.buckets[i + 1] ?? range.to)).length,
					})),
				};
			case "daily-activity":
				return { ...head, daily_activity: { Monday: [{ hour: 12, listen_count: mine.length }] } };
			case "artists": {
				const list = top((p) => p.song % 13);
				const artists = list.map(([a, n]) => ({ artist_name: `Artist ${a}`, listen_count: n }));
				return { ...head, total_artist_count: list.length, artists };
			}
			case "recordings": {
				const list = top((p) => p.song);
				const recordings = list.map(([s, n]) => ({
					track_name: `Song ${s}`,
					artist_name: `Artist ${s % 13}`,
					listen_count: n,
				}));
				return { ...head, total_recording_count: list.length, recordings };
			}
			case "release-groups":
				return {
					...head,
					release_groups: top((p) => p.song % 26).map(([a, n]) => ({
						release_group_name: `Album ${a}`,
						artist_name: "Someone",
						listen_count: n,
					})),
				};
		}
		return null;
	};
}
/** One play every `everyMin` minutes, from just before now back to `from`. */
const steady = (everyMin: number, from: number): Play[] => {
	const out: Play[] = [];
	for (let s = NOW / 1000 - 60; s >= from; s -= everyMin * 60) out.push({ at: s, song: out.length % 50 });
	return out;
};
const lists = (id: PeriodId) =>
	Promise.all([
		listenBrainzProvider.topTracks?.(args(id)),
		listenBrainzProvider.topArtists?.(args(id)),
		listenBrainzProvider.topAlbums?.(args(id)),
	]);

// --- up to 10,000 plays ---------------------------------------------------------

/** As in expected-online.py, newest first. */
const year: Play[] = [];
for (let i = 0, ms = Date.UTC(2025, 11, 30); ms <= Date.UTC(2026, 11, 22, 12); i++, ms += 29 * 60_000)
	if ((i * 7) % 24 < new Date(ms).getUTCHours())
		year.unshift({ at: ms / 1000, song: year.length ** 2 % 97, version: year.length % 2 });

const zone = process.env.TZ as keyof typeof expected.totals;
for (const period of [
	"today",
	"this-week",
	"this-month",
	"last-month",
	"last-4-weeks",
	"this-year",
	"all-time",
] as const)
	test(`${period}: tiles and lists are counted from the plays, up to now and in local days`, async () => {
		account(year);
		const soll = expected.totals[zone][period];
		const [s, [tracks, artists, albums]] = await Promise.all([
			listenBrainzProvider.summary?.(args(period)),
			lists(period),
		]);
		assert.deepEqual(
			[s?.plays, s?.activeDays, s?.uniqueTracks, s?.uniqueArtists],
			[soll.plays, soll.days, soll.songs, Object.keys(soll.artists).length],
		);
		assert.deepEqual([s?.service, s?.dataUntil], [undefined, undefined]);
		assert.deepEqual(
			tracks?.slice(0, 5).map((x) => x.count),
			soll.topSongs,
		);
		assert.deepEqual(Object.fromEntries((artists ?? []).map((x) => [x.name, x.count])), soll.artists);
		assert.deepEqual(
			albums?.slice(0, 5).map((x) => x.count),
			soll.topAlbums,
		);
		assert.ok(most <= 4, `${most} requests at a time`);
	});

test("a play on the evening before the week and the month is not in them, one just after midnight is", async () => {
	mock.timers.setTime(at(2026, 6, 1, 13)); // a Monday, the 1st
	account(
		[at(2026, 6, 1, 0, 10), at(2026, 5, 31, 23, 50), at(2026, 5, 31, 19)].map((ms) => ({ at: ms / 1000, song: 1 })),
	);
	for (const id of ["this-week", "this-month"] as const) {
		const s = await listenBrainzProvider.summary?.(args(id));
		assert.deepEqual([s?.plays, s?.activeDays], [1, 1], id);
		assert.equal((await listenBrainzProvider.topTracks?.(args(id)))?.[0].count, 1, id);
	}
	assert.equal((await listenBrainzProvider.summary?.(args("last-month")))?.plays, 2);
});

test("two recordings of a song are one, in the tile as in the list", async () => {
	account(
		Array.from({ length: 40 }, (_, i) => ({ at: NOW / 1000 - 60 - i * 600, song: i % 20, version: i >= 20 ? 1 : 0 })),
	);
	const s = await listenBrainzProvider.summary?.(args("last-4-weeks"));
	const list = await listenBrainzProvider.topTracks?.(args("last-4-weeks"));
	assert.deepEqual([s?.plays, s?.uniqueTracks, list?.length], [40, 20, 20]);
});

test("all time knows since when, and how many days that is", async () => {
	account([
		{ at: NOW / 1000 - 60, song: 1 },
		{ at: NOW / 1000 - 9 * DAY, song: 2 },
	]);
	const s = await listenBrainzProvider.summary?.(args("all-time"));
	assert.deepEqual([s?.plays, s?.firstPlayAt, s?.windowDays, s?.activeDays], [2, NOW - 9 * DAY * 1000, 10, 2]);
});

// --- above 10,000 plays -----------------------------------------------------------

test("statistics from yesterday that are just below the limit don't decide: the plays do", async () => {
	// 10,039 plays this year, 9,979 of them in the statistics.
	const plays = steady(12.5, NOW / 1000 - 10_039 * 750);
	assert.ok(plays.length > 10_000);
	account(plays);
	const counted = plays.filter((p) => p.at < utc(2026, 11, 22)).length;
	assert.ok(counted < 10_000);
	const s = await listenBrainzProvider.summary?.(args("this-year"));
	assert.equal(s?.plays, counted);
	assert.equal(s?.service?.countedAt, Date.UTC(2026, 11, 22, 5), "it says that these aren't all plays");
	const hourly = await listenBrainzProvider.hourly?.(args("this-year"));
	assert.equal(hourly?.approx, true, "the loaded part is not taken for the whole");
});

test("a year above the limit: ListenBrainz's numbers, with their age and the day they end on", async () => {
	const plays = steady(30, at(2026, 1, 2) / 1000);
	account(plays);
	const [s, [tracks, artists, albums]] = await Promise.all([
		listenBrainzProvider.summary?.(args("this-year")),
		lists("this-year"),
	]);
	const counted = plays.filter((p) => p.at < utc(2026, 11, 22)).length;
	assert.deepEqual([s?.plays, s?.uniqueTracks, s?.uniqueArtists], [counted, 50, 13]);
	assert.equal(s?.service?.countedAt, Date.UTC(2026, 11, 22, 5));
	const until = new Date(s?.dataUntil ?? 0);
	assert.deepEqual([until.getMonth() + 1, until.getDate()], [12, 21]);
	assert.equal(s?.windowDays, 355);
	for (const list of [tracks, artists, albums])
		assert.equal(
			(list ?? []).reduce((n, x) => n + (x.count ?? 0), 0),
			counted,
		);
	assert.ok(pagesOf() <= 1, "too many is known without loading any but the newest");
	assert.ok(most <= 4);
});

test("all time above the limit: live plays, the rest with its age", async () => {
	const plays = steady(30, at(2025, 6, 1) / 1000);
	account(plays);
	const s = await listenBrainzProvider.summary?.(args("all-time"));
	assert.deepEqual([s?.plays, s?.uniqueArtists, s?.dataUntil], [plays.length, 13, undefined]);
	assert.equal(s?.service?.countedAt, Date.UTC(2026, 11, 22, 5));
	assert.equal(s?.firstPlayAt, (plays.at(-1)?.at ?? 0) * 1000);
	assert.ok(pagesOf() <= 1);
});

test("after an import the statistics hold a fraction of the plays: said, not shown", async () => {
	const plays = steady(30, at(2026, 1, 2) / 1000);
	account(plays, plays.slice(30, 130));
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("this-year")));
	const all = await listenBrainzProvider.summary?.(args("all-time"));
	assert.deepEqual([all?.plays, all?.uniqueArtists, all?.uniqueTracks], [plays.length, undefined, undefined]);
	assert.equal(all?.service, undefined, "nothing of the statistics is on show");
	for (const id of ["this-year", "all-time"] as const) {
		await assert.rejects(async () => listenBrainzProvider.topTracks?.(args(id)));
		await assert.rejects(async () => listenBrainzProvider.topArtists?.(args(id)));
		await assert.rejects(async () => listenBrainzProvider.topAlbums?.(args(id)));
		const hourly = await listenBrainzProvider.hourly?.(args(id));
		assert.deepEqual([hourly?.partial, hourly?.approx, hourly?.coverage?.plays], [true, undefined, 10_000]);
	}
});

test("months above the limit: the loaded ones are exact, the older ones ListenBrainz's", async () => {
	const plays = steady(30, at(2026, 1, 2) / 1000);
	account(plays);
	const months = await listenBrainzProvider.monthly?.({ window: periodWindow("this-year", NOW) });
	const inMonth = (m: number) =>
		plays.filter((p) => p.at * 1000 >= at(2026, m, 1) && p.at * 1000 < new Date(2026, m, 1).getTime()).length;
	// 10,000 plays half an hour apart reach back 208 days, into May.
	for (let m = 6; m <= 12; m++) assert.equal(months?.[m - 1].count, inMonth(m), `month ${m}`);
	assert.equal(months?.[1].count, 28 * 48, "February in UTC");
	assert.ok(months?.every((m) => !m.unknown));
});

// --- the walk through the plays ---------------------------------------------------

test("a month that ended minutes ago still takes in the plays that are listed late", async () => {
	mock.timers.setTime(at(2026, 12, 1, 0, 5));
	const plays: Play[] = [at(2026, 11, 30, 23), at(2026, 11, 29, 12)].map((ms) => ({ at: ms / 1000, song: 1 }));
	account(plays);
	const count = async () => (await listenBrainzProvider.summary?.(args("last-month")))?.plays;
	assert.equal(await count(), 2);
	plays.unshift({ at: at(2026, 11, 30, 23, 58) / 1000, song: 2 });
	mock.timers.setTime(at(2026, 12, 1, 0, 20));
	assert.equal(await count(), 3);
});

// --- which of ListenBrainz's own days belong to a period ---------------------------

/** The activity answer of one range, changed; all other answers stay. */
function change(range: string, by: (a: { listening_activity: { from_ts: number; listen_count: number }[] }) => object) {
	const usual = answer;
	answer = (u) => {
		const a = usual(u);
		const hit = u.pathname.endsWith("/listening-activity") && u.searchParams.get("range") === range;
		return hit && a ? { ...a, ...by(a as Parameters<typeof by>[0]) } : a;
	};
}

test("statistics that begin after the first day of the period aren't its numbers", async () => {
	// 17,000 plays this year, 1,488 of them in January: without it still more than nine in ten.
	account(steady(30, utc(2026, 0)));
	assert.ok(((await listenBrainzProvider.summary?.(args("this-year")))?.plays ?? 0) > 16_000);
	account(steady(30, utc(2026, 0)));
	change("this_year", (a) => ({ listening_activity: a.listening_activity.slice(1) }));
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("this-year")), /still counting|zählt/);
});

test("days after the end of the period don't count", async () => {
	// One play every four minutes: 15 an hour, 30 days in November.
	account(steady(4, utc(2026, 9, 20)));
	change("month", (a) => ({
		listening_activity: [...a.listening_activity, { from_ts: utc(2026, 11, 1), listen_count: 360 }],
	}));
	assert.equal((await listenBrainzProvider.summary?.(args("last-month")))?.plays, 30 * 24 * 15);
});

test("numbers last counted two days ago name that day, though their range goes on to the end of the year", async () => {
	const plays = steady(30, utc(2026, 0));
	account(
		plays,
		plays.filter((p) => p.at < utc(2026, 11, 20)),
	);
	change("this_year", () => ({ to_ts: utc(2027, 0), last_updated: utc(2026, 11, 20) }));
	// Counted at midnight UTC, so the 19th is the last whole day.
	assert.equal((await listenBrainzProvider.summary?.(args("this-year")))?.dataUntil, at(2026, 12, 19, 12));
});

test("a year that holds a third of the plays isn't shown, though all time is complete", async () => {
	account(steady(30, utc(2026, 0)));
	change("this_year", (a) => ({
		listening_activity: a.listening_activity.map((b) => ({ ...b, listen_count: Math.floor(b.listen_count / 3) })),
	}));
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("this-year")), /still counting|zählt/);
});
