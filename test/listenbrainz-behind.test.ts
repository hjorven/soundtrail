/**
 * ListenBrainz's statistics when they miss plays or a request fails, and how many days an online source can speak
 * for. The accounts are made up: one play every half hour, so all expected numbers can be worked out by hand.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { lastFmProvider } from "../src/shared/providers/lastfm/lastfm-provider";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { forgetAnswers } from "../src/shared/providers/once";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import { tooLittle } from "../src/web/ui/insights";
import { at } from "./helpers";

const NOW = Date.UTC(2026, 11, 22, 12, 30);
const HALF_HOUR = 1800;
/** The statistics end here: midnight before today, in UTC. */
const COUNTED = Date.UTC(2026, 11, 22) / 1000;
/** Plays since then, one every half hour from 00:29 to 12:29. */
const TODAY = 25;
/** Plays since the 20th, 00:00 UTC: those of two more days. Statistics may be that old. */
const NEWEST = TODAY + 2 * 48;

const realFetch = globalThis.fetch;
let accounts = 0;
let answer: (u: URL) => unknown;
/** Says which requests fail, with status 502. */
let fails: (u: URL) => boolean;
let seen: string[] = [];
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	forgetAnswers();
	fails = () => false;
	seen = [];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		const what = kindOf(u);
		if (!seen.includes(what)) seen.push(what);
		await new Promise((r) => setImmediate(r));
		if (fails(u)) return new Response("", { status: 502 });
		const body = answer(u);
		return body ? Response.json(body) : new Response(null, { status: 204 });
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});
const kindOf = (u: URL) => {
	const q = u.searchParams;
	return `${u.pathname.split("/").at(-1)} ${q.get("range") ?? (q.has("max_ts") ? "page" : "")}`;
};
const args = (id: PeriodId, limit = 50) => ({ window: periodWindow(id, NOW), rank: "streams" as const, limit });
/** `n` plays, newest first, the last one at `end` (seconds). */
const steady = (n: number, end = NOW / 1000 - 60) => Array.from({ length: n }, (_, i) => end - i * HALF_HOUR);
/** An import from 2020. */
const old = (n: number) => steady(n, Date.UTC(2020, 5, 1) / 1000);

/** `plays` are there at once, `counted` is what the statistics hold; `total` is what listen-count says. */
function listenBrainz(plays: number[], counted = plays, total = plays.length) {
	const name = `behind${++accounts}`;
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: name }));
	const done = counted.filter((s) => s < COUNTED);
	const month = (m: number) => Date.UTC(2026, m) / 1000;
	answer = (u) => {
		const q = u.searchParams;
		const what = u.pathname.split("/").at(-1);
		if (what === "listen-count") return { payload: { count: total } };
		if (what === "listens") {
			const max = Number(q.get("max_ts") ?? Number.POSITIVE_INFINITY);
			const listens = plays
				.filter((s) => s < max)
				.slice(0, Number(q.get("count")))
				.map((s) => ({
					listened_at: s,
					track_metadata: { track_name: "Song", artist_name: "Nova", release_name: "A" },
				}));
			return { payload: { listens, oldest_listen_ts: plays.at(-1) } };
		}
		const allTime = q.get("range") === "all_time";
		if (!allTime && q.get("range") !== "this_year") return null;
		const from = allTime ? Date.UTC(2002, 0) / 1000 : month(0);
		const n = done.filter((s) => s >= from).length;
		const buckets = allTime
			? [{ from_ts: from, listen_count: n }]
			: Array.from({ length: 12 }, (_, m) => ({
					from_ts: month(m),
					listen_count: done.filter((s) => s >= month(m) && s < month(m + 1)).length,
				}));
		return {
			payload: {
				from_ts: from,
				to_ts: COUNTED,
				last_updated: COUNTED + 5 * 3600,
				listening_activity: buckets,
				daily_activity: { Monday: [{ hour: 12, listen_count: n }] },
				total_artist_count: 1,
				artists: [{ artist_name: "Nova", listen_count: n }],
				total_recording_count: 1,
				recordings: [{ track_name: "Song", artist_name: "Nova", listen_count: n }],
				release_groups: [{ release_group_name: "A", artist_name: "Nova", listen_count: n }],
			},
		};
	};
}
const settled = async <T>(p: Promise<T> | undefined): Promise<T | undefined> => p?.catch(() => undefined);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

// --- a request fails ------------------------------------------------------------

for (const id of ["all-time", "this-year"] as const)
	test(`12,000 plays, ${id}: whichever request fails, the number is right or there is none`, async () => {
		const plays = steady(12_000);
		const right = id === "all-time" ? 12_000 : 12_000 - TODAY;
		const ask = async () => {
			const [summary, tracks, artists, albums, hourly] = await Promise.all([
				settled(listenBrainzProvider.summary?.(args(id))),
				settled(listenBrainzProvider.topTracks?.(args(id))),
				settled(listenBrainzProvider.topArtists?.(args(id))),
				settled(listenBrainzProvider.topAlbums?.(args(id))),
				settled(listenBrainzProvider.hourly?.(args(id))),
			]);
			return { summary, lists: [tracks, artists, albums], hourly };
		};
		listenBrainz(plays);
		const whole = await ask();
		assert.equal(whole.summary?.plays, right);
		assert.equal(whole.lists[0]?.[0].count, 12_000 - TODAY);
		// Pages of listens are only asked for one by one when the total is unknown.
		const kinds = [...new Set([...seen, "listens page", "listen-count "])];
		assert.ok(kinds.length >= 7, kinds.join());
		for (const kind of kinds)
			for (const times of [1, Number.POSITIVE_INFINITY]) {
				forgetAnswers();
				listenBrainz(plays);
				let left = times;
				fails = (u) => kindOf(u) === kind && left-- > 0;
				const got = await ask();
				const where = `${kind}, ${times} times`;
				if (got.summary) assert.equal(got.summary.plays, right, where);
				for (const list of got.lists) if (list) assert.equal(list[0].count, 12_000 - TODAY, where);
				if (got.hourly && !got.hourly.partial) assert.equal(sum(got.hourly.counts), 12_000 - TODAY, where);
			}
	});

test("all time: the total fails once and is asked for again; when it goes on failing, that is an error", async () => {
	listenBrainz(steady(12_000));
	let left = 1;
	fails = (u) => u.pathname.endsWith("/listen-count") && left-- > 0;
	assert.equal((await listenBrainzProvider.summary?.(args("all-time")))?.plays, 12_000);

	forgetAnswers();
	listenBrainz(steady(12_000));
	fails = (u) => u.pathname.endsWith("/listen-count");
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("all-time")));
	await assert.rejects(async () => listenBrainzProvider.topArtists?.(args("all-time")));
	const hourly = await listenBrainzProvider.hourly?.(args("all-time"));
	assert.deepEqual([hourly?.partial, hourly?.coverage?.plays, hourly?.coverage?.total], [true, 10_000, undefined]);
});

test("a small account doesn't need the total", async () => {
	listenBrainz(steady(300));
	fails = (u) => u.pathname.endsWith("/listen-count");
	assert.equal((await listenBrainzProvider.summary?.(args("all-time")))?.plays, 300);
});

test("a total below what is already loaded is no total", async () => {
	listenBrainz(steady(12_000), undefined, 9_000);
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("all-time")), /still counting|zählt/);
});

// --- plays the statistics don't hold ----------------------------------------------

test("statistics that only lack the newest days miss nothing", async () => {
	listenBrainz(steady(12_000));
	for (const id of ["this-year", "all-time"] as const) {
		const s = await listenBrainzProvider.summary?.(args(id));
		assert.equal(s?.service?.countedAt, (COUNTED + 5 * 3600) * 1000);
		assert.equal(s?.service?.missing, undefined);
	}
});

test("600 imported plays aren't in the statistics: the numbers say so, though they were renewed today", async () => {
	const plays = steady(12_000);
	listenBrainz([...plays, ...old(600)], plays);
	for (const id of ["this-year", "all-time"] as const) {
		const s = await listenBrainzProvider.summary?.(args(id));
		assert.equal(s?.plays, id === "all-time" ? 12_600 : 12_000 - TODAY);
		// Of 600 + 25 that are missing, up to 121 can be new ones.
		assert.equal(s?.service?.missing, 600 + TODAY - NEWEST);
		assert.equal((await listenBrainzProvider.topArtists?.(args(id)))?.length, 1);
	}
});

for (const n of [2000, 900])
	test(`${n} imported plays are missing: no year, no lists, and all time only has its live total`, async () => {
		const plays = steady(12_000);
		listenBrainz([...plays, ...old(n)], plays);
		const still = /still counting|zählt/;
		await assert.rejects(async () => listenBrainzProvider.summary?.(args("this-year")), still);
		for (const id of ["this-year", "all-time"] as const) {
			await assert.rejects(async () => listenBrainzProvider.topTracks?.(args(id)), still);
			await assert.rejects(async () => listenBrainzProvider.topArtists?.(args(id)), still);
			await assert.rejects(async () => listenBrainzProvider.topAlbums?.(args(id)), still);
			assert.equal((await listenBrainzProvider.hourly?.(args(id)))?.partial, true);
		}
		const all = await listenBrainzProvider.summary?.(args("all-time"));
		assert.deepEqual([all?.plays, all?.uniqueArtists, all?.uniqueTracks], [12_000 + n, undefined, undefined]);
		const months = await listenBrainzProvider.monthly?.({ window: periodWindow("this-year", NOW) });
		// 10,000 plays reach back 208 days, into May; what ListenBrainz says about the months before can't be trusted.
		assert.deepEqual(
			months?.map((m) => !!m.unknown),
			[true, true, true, true, true, false, false, false, false, false, false, false],
		);
	});

// --- the days a source can speak for ------------------------------------------------

/** 60 plays from the 20th on, the first one at noon: three days. */
const threeDays = Array.from({ length: 60 }, (_, i) => (at(2026, 12, 20, 12) + (59 - i) * 1_200_000) / 1000).filter(
	(s) => s < NOW / 1000,
);
/** The account's first plays, in January 2025, then nothing until the 20th. */
const longAgo = [...threeDays, at(2025, 1, 5, 12) / 1000];

/** Last.fm; `registered` is when the account was made. */
function lastFm(list: number[], registered: number) {
	localStorage.setItem(
		"listening-stats:lastfm-provider",
		JSON.stringify({ username: `behind${++accounts}`, apiKey: "c".repeat(32) }),
	);
	answer = (u) => {
		const n = (k: string) => Number(u.searchParams.get(k));
		if (u.searchParams.get("method") === "user.getinfo")
			return { user: { artist_count: "1", registered: { unixtime: `${registered / 1000}` } } };
		if (u.searchParams.get("method") === "user.getweeklyartistchart") return { weeklyartistchart: { artist: [] } };
		const hit = list.filter((s) => s >= n("from") && s <= n("to"));
		const from = ((n("page") || 1) - 1) * n("limit");
		return {
			recenttracks: {
				track: hit.slice(from, from + n("limit")).map((s) => ({ name: "S", artist: {}, date: { uts: `${s}` } })),
				"@attr": { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / n("limit"))}` },
			},
		};
	};
}
const nothing = { top: undefined, hourly: undefined, genreCount: undefined, habits: undefined };

for (const [name, provider, connect] of [
	["ListenBrainz", listenBrainzProvider, listenBrainz],
	["Last.fm", lastFmProvider, (l: number[]) => lastFm(l, at(2026, 12, 1))],
] as const) {
	test(`${name}: an account that is three days old has no listening style`, async () => {
		connect(threeDays);
		for (const id of ["last-4-weeks", "this-year"] as const) {
			const summary = await provider.summary?.(args(id));
			assert.equal(summary?.plays, threeDays.length);
			assert.equal(summary?.knownDays, 3, id);
			assert.equal(tooLittle({ summary, ...nothing }), "part", id);
		}
		const summary = await provider.summary?.(args("all-time"));
		assert.equal(summary?.windowDays, 3);
		assert.equal(tooLittle({ summary, ...nothing }, true), "data");
	});

	test(`${name}: an old account with a quiet month can speak for all of it`, async () => {
		connect(longAgo);
		const summary = await provider.summary?.(args("last-4-weeks"));
		assert.deepEqual([summary?.windowDays, summary?.knownDays], [28, 28]);
		assert.equal(tooLittle({ summary, ...nothing }), null);
	});
}

test("Last.fm: on this day goes back to the oldest scrobble, before the account was made", async () => {
	const years = [2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017, 2016, 2015];
	// Noon of the day it is here, whatever the time zone.
	const day = new Date(NOW).getDate();
	const list = years.map((y) => at(y, 12, day, 12) / 1000);
	lastFm(list, at(2021, 3, 1));
	const found = await lastFmProvider.memories?.({});
	assert.deepEqual(
		found?.days?.map((d) => [d.year, d.count]),
		years.map((y) => [y, 1]),
	);
	// Without the oldest scrobble the day the account was made has to do.
	lastFm(list, at(2021, 3, 1));
	fails = (u) => u.searchParams.has("page") && u.searchParams.get("limit") === "200";
	const less = await lastFmProvider.memories?.({});
	assert.deepEqual(
		less?.days?.map((d) => d.year),
		[2025, 2024, 2023, 2022, 2021],
	);
});
