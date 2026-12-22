/**
 * A page left open while music plays. Last.fm and ListenBrainz date a play by when the song began, but list
 * it later, so each made-up play has both moments; expected numbers are counted from what is listed by then.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { lastFmProvider } from "../src/shared/providers/lastfm/lastfm-provider";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { forgetPlays } from "../src/shared/providers/play-log";
import type { Provider } from "../src/shared/providers/types";
import { at } from "./helpers";

const MIN = 60;
const START = at(2026, 12, 22, 13) / 1000;

interface Song {
	at: number;
	/** When the service lists it. */
	listed: number;
}

/**
 * A song every `every` seconds in [from, to), listed `late` seconds after it began.
 * Keep it under 3,000 in all, or Last.fm's page limit cuts them off.
 */
const songs = (from: number, to: number, every: number, late: number): Song[] => {
	const out: Song[] = [];
	for (let s = from; s < to; s += every) out.push({ at: s, listed: s + late });
	return out;
};

let clock = START;
const goTo = (s: number) => {
	clock = s;
	mock.timers.setTime(s * 1000);
};
let library: Song[] = [];
const listed = () => library.filter((p) => p.listed <= clock).sort((a, b) => b.at - a.at);

let requests = 0;
const realFetch = globalThis.fetch;

function lastFm(q: URLSearchParams) {
	const limit = Number(q.get("limit"));
	const page = Number(q.get("page") ?? 1);
	const hit = listed().filter((p) => p.at >= Number(q.get("from")) && p.at < Number(q.get("to")));
	return {
		recenttracks: {
			track: hit
				.slice((page - 1) * limit, page * limit)
				.map((p) => ({ name: "S", artist: {}, date: { uts: `${p.at}` } })),
			"@attr": { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / limit)}` },
		},
	};
}

function listenBrainz(q: URLSearchParams) {
	const hit = listed().filter((p) => p.at < Number(q.get("max_ts")));
	const listens = hit
		.slice(0, Number(q.get("count")))
		.map((p) => ({ listened_at: p.at, track_metadata: { track_name: "S", artist_name: "A", release_name: "R" } }));
	return { payload: { count: listens.length, listens, oldest_listen_ts: listed().at(-1)?.at ?? 0 } };
}

let accounts = 0;
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: START * 1000 });
	clock = START;
	requests = 0;
	const username = `late${++accounts}`;
	localStorage.setItem("listening-stats:lastfm-provider", JSON.stringify({ username, apiKey: "a".repeat(32) }));
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username }));
	globalThis.fetch = (async (url: string) => {
		requests++;
		await new Promise((r) => setImmediate(r));
		const u = new URL(url);
		return Response.json(
			u.hostname === "ws.audioscrobbler.com" ? lastFm(u.searchParams) : listenBrainz(u.searchParams),
		);
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});

const sum = (list: { count: number }[] | undefined) => (list ?? []).reduce((n, d) => n + d.count, 0);
const playsOf = async (p: Provider, days: number) => sum(await p.daily?.({ days }));
const since = (daysBack: number) => new Date(2026, 11, 22 - daysBack).getTime() / 1000;
const expected = (days: number) => listed().filter((p) => p.at >= since(days - 1)).length;

for (const provider of [lastFmProvider, listenBrainzProvider]) {
	for (const [late, words] of [
		[200, "when the song ends"],
		[15 * MIN, "15 minutes late"],
		[55 * MIN, "55 minutes late"],
	] as const) {
		test(`${provider.name}: open for 50 minutes, plays listed ${words}: all counted once, one request a refresh`, async () => {
			library = songs(since(20) + 7, START + 60 * MIN, 210, late);
			assert.equal(await playsOf(provider, 5), expected(5));
			const first = expected(5);
			for (let m = 5; m <= 50; m += 5) {
				goTo(START + m * MIN);
				const before = requests;
				const [days, hours] = await Promise.all([
					playsOf(provider, 5),
					provider.hourly?.({ window: periodWindow("today", clock * 1000), rank: "streams", limit: 5 }),
				]);
				assert.equal(days, expected(5), `after ${m} minutes`);
				assert.equal(
					hours?.counts.reduce((a, b) => a + b, 0),
					expected(1),
					`today, after ${m} minutes`,
				);
				assert.equal(requests, before + 1);
			}
			assert.ok(expected(5) > first + 10);
			const open = await provider.daily?.({ days: 5 });
			forgetPlays();
			assert.deepEqual(open, await provider.daily?.({ days: 5 }), "same as a fresh load");
		});
	}

	test(`${provider.name}: going further back after late plays came in repeats and skips nothing`, async () => {
		library = songs(since(60) + 7, START + 60 * MIN, 1500, 15 * MIN);
		assert.equal(await playsOf(provider, 2), expected(2));
		for (const [m, days] of [
			[5, 2],
			[12, 8],
			[24, 20],
			[40, 45],
		]) {
			goTo(START + m * MIN);
			assert.equal(await playsOf(provider, days), expected(days), `${days} days, after ${m} minutes`);
		}
	});

	test(`${provider.name}: yesterday's last song still counts when it is listed after midnight`, async () => {
		const midnight = since(-1);
		library = songs(since(3) + 7, midnight - 2 * MIN, 600, 200);
		library.push({ at: midnight - MIN, listed: midnight + 12 * MIN });
		const yesterday = async () => sum(await provider.daily?.({ days: 1, end: midnight * 1000 }));
		const want = () => listed().filter((p) => p.at >= since(0) && p.at < midnight).length;
		goTo(midnight - 5 * MIN);
		await playsOf(provider, 1);
		goTo(midnight + 10 * MIN);
		const before = want();
		assert.equal(await yesterday(), before);
		goTo(midnight + 20 * MIN);
		assert.equal(want(), before + 1);
		assert.equal(await yesterday(), before + 1);
	});

	test(`${provider.name}: the first plays of an empty account show up without a reload`, async () => {
		library = songs(START - 2 * MIN, START + 30 * MIN, 210, 200);
		assert.equal(await playsOf(provider, 5), 0);
		for (const m of [5, 10, 20]) {
			goTo(START + m * MIN);
			assert.equal(await playsOf(provider, 5), expected(5), `after ${m} minutes`);
		}
	});
}

test("Last.fm: two plays in the same second at the edge of a page both count, before and after late plays", async () => {
	library = songs(since(30) + 7, START, 420, 0);
	const newest = listed();
	// The 200th and 201st play share their second, so the first page ends between them.
	newest[200].at = newest[199].at;
	assert.equal(await playsOf(lastFmProvider, 1), expected(1));
	library.push({ at: START - 5 * MIN, listed: START + MIN });
	goTo(START + 2 * MIN);
	assert.equal(await playsOf(lastFmProvider, 5), expected(5));
});
