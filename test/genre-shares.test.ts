/** Genre shares and what two of them have together, against expected-genres.json (counted in Python). */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { demoStore } from "../src/shared/providers/demo/demo-store";
import { addRows, emptyAggregate } from "../src/shared/providers/local/aggregate";
import { genreStats } from "../src/shared/providers/local/genre-stats";
import { makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { statsFmProvider } from "../src/shared/providers/statsfm/statsfm-provider";
import type { PlayEvent } from "../src/shared/types/play-event";
import { APART, mix, placeDrops, STEP_MS, stepClock } from "../src/web/ui/fx/ink-layout";
import { listenerPersona } from "../src/web/ui/insights";
import expected from "./expected-genres.json";
import { at } from "./helpers";

const GENRES: Record<string, string[]> = {
	"Rock Pop": ["rock", "pop"],
	Same: ["rock", "rock"],
	Pop: ["pop"],
	House: ["house", "electronic"],
	Synth: ["electronic", "pop", "synthwave"],
	Jazz: ["jazz"],
	None: [],
};
const names = Object.keys(GENRES);
const records = new Map(names.map((n) => [`listening-stats:artist:${n}`, { genres: GENRES[n] }]));
const history = Array.from({ length: 900 }, (_, i): PlayEvent => {
	const artistName = names[(i * i + Math.floor(i / 7)) % 7];
	return {
		trackUri: `spotify:track:${artistName}`,
		trackName: "Song",
		artistName,
		artistUri: `listening-stats:artist:${artistName}`,
		albumName: "Album",
		albumUri: "",
		durationMs: 0,
		playedMs: (60 + ((i * 37) % 200)) * 1000,
		startedAt: at(2026, 1, 1) + i * 600_000,
		endedAt: 0,
		type: "play",
	};
});
const near = (a: number | undefined, b: number, what: string) =>
	assert.ok(a !== undefined && Math.abs(a - b) < 2e-6, `${what}: ${a} instead of ${b}`);

test("genre shares are parts of all plays, or of all the time", () => {
	const agg = emptyAggregate();
	addRows(agg, history);
	for (const rank of ["streams", "minutes"] as const) {
		const want = expected[rank];
		const { list, tagged } = genreStats(agg, records, rank);
		assert.equal(list.length, Object.keys(want.share).length);
		for (const g of list) near(g.share, want.share[g.name as keyof typeof want.share], `${rank} ${g.name}`);
		near(tagged, expected.streams.tagged, "tagged is about plays, however the list is ranked");
		if (rank === "minutes") continue;
		assert.deepEqual(
			list.map((g) => g.share),
			list.map((g) => g.share).sort((a, b) => b - a),
		);
	}
});

test("two genres together: a play that is both counts once", () => {
	const agg = emptyAggregate();
	addRows(agg, history);
	for (const rank of ["streams", "minutes"] as const) {
		const want = expected[rank];
		const { list } = genreStats(agg, records, rank);
		const by = new Map(list.map((g) => [g.name, g]));
		for (const [pair, either] of Object.entries(want.either)) {
			const [a, b] = pair.split("|").map((n) => by.get(n));
			assert.ok(a && b);
			const m = mix(a.share, b.share, a.both?.[b.name]);
			near(m.both, want.both[pair as keyof typeof want.both], `both ${pair}`);
			near(m.from, either, `either ${pair}`);
			assert.ok(m.from === m.to && m.to <= 1 && m.depth >= 0 && m.depth <= 1);
			assert.equal(a.both?.[b.name], b.both?.[a.name]);
		}
	}
	assert.deepEqual(mix(0.7, 0.6, undefined), { from: 0.7, to: 1, depth: 0 });
});

test("sample data: summary and genre list agree, and match a count over the raw plays", async () => {
	const demo = makeHistoryProvider(demoStore, "demo", "Sample");
	const window = periodWindow("all-time", Date.now());
	const artists = await demoStore.allArtistRecords();
	let all = 0;
	let electronic = 0;
	await demoStore.forEachPlayEventChunk(0, window.end, (rows) => {
		for (const r of rows) {
			if (r.type === "skip") continue;
			all++;
			if (artists.get(r.artistUri)?.genres.includes("electronic")) electronic++;
		}
	});
	const list = await demo.topGenres?.({ window, rank: "streams", limit: 50 });
	const summary = await demo.summary?.({ window, rank: "streams", limit: 10 });
	assert.equal(list?.[0].name, "electronic");
	near(list?.[0].share, electronic / all, "list");
	near(summary?.topGenre?.share, electronic / all, "summary");
});

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});
test("stats.fm: the same share on Home and Genres, of plays or of time, in the order asked for", async () => {
	localStorage.setItem(
		"listening-stats:statsfm",
		JSON.stringify({ username: "tester", displayName: "Tester", isPlus: true }),
	);
	const asked: string[] = [];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		asked.push(u.pathname.split("/users/tester")[1] + (u.searchParams.get("orderBy") ?? ""));
		const genre = (tag: string, streams: number, min: number) => ({
			position: 1,
			streams,
			playedMs: min * 60_000,
			genre: { tag },
		});
		const items = u.pathname.endsWith("/top/genres")
			? [genre("electronic", 600, 1000), genre("synthwave", 500, 3000), genre("pop", 300, 900)]
			: { count: 1000, durationMs: 4000 * 60_000, cardinality: {} };
		return new Response(JSON.stringify({ items }), { status: 200 });
	}) as typeof fetch;
	const window = periodWindow("all-time", Date.now());
	for (const [rank, want] of [
		["streams", { electronic: 0.6, synthwave: 0.5, pop: 0.3 }],
		["minutes", { synthwave: 0.75, electronic: 0.25, pop: 0.225 }],
	] as const) {
		const [list, summary] = await Promise.all([
			statsFmProvider.topGenres?.({ window, rank, limit: 50 }),
			statsFmProvider.summary?.({ window, rank, limit: 10 }),
		]);
		assert.deepEqual(Object.fromEntries(list?.map((g) => [g.name, g.share]) ?? []), want);
		assert.deepEqual(
			list?.map((g) => g.name),
			Object.keys(want),
		);
		assert.equal(summary?.topGenre?.name, list?.[0].name);
		assert.equal(summary?.topGenre?.share, list?.[0].share);
		assert.equal(list?.[0].both, undefined);
	}
	assert.equal(new Set(asked).size, asked.length, "asked for the same thing twice");
});

test("stats.fm without Plus: the order, but no share made up from a missing number", async () => {
	localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "tester", isPlus: false }));
	const tags = ["pop", "indie", "hip hop"];
	const window = periodWindow("this-year", Date.now());
	for (const none of [null, undefined, 0]) {
		globalThis.fetch = (async (url: string) => {
			const items = new URL(url).pathname.endsWith("/top/genres")
				? tags.map((tag, i) => ({ position: i + 1, streams: none, playedMs: none, genre: { tag } }))
				: { count: 640, durationMs: 128_000_000, cardinality: {} };
			return new Response(JSON.stringify({ items }), { status: 200 });
		}) as typeof fetch;
		// A window of its own each time, so no earlier answer is used again.
		const at = { ...window, start: window.start + (none === null ? 1000 : none === 0 ? 2000 : 3000) };
		const list = await statsFmProvider.topGenres?.({ window: at, rank: "streams", limit: 50 });
		const summary = await statsFmProvider.summary?.({ window: at, rank: "streams", limit: 10 });
		assert.deepEqual(
			list?.map((g) => [g.rank, g.name, g.share]),
			[
				[1, "pop", undefined],
				[2, "indie", undefined],
				[3, "hip hop", undefined],
			],
		);
		assert.equal(summary?.topGenre?.name, "pop");
		assert.equal(summary?.topGenre?.share, undefined);
		assert.equal(summary?.topGenre?.playShare, undefined);
	}
});

test("genre hopper: only when no genre is in more than 15% of the plays with a known genre", () => {
	const persona = (topGenre: object) =>
		listenerPersona({
			summary: { plays: 1000, windowDays: 90, topGenre: { name: "rock", share: 0.13, ...topGenre } },
			top: undefined,
			hourly: undefined,
			genreCount: 20,
			habits: undefined,
		})?.name;
	const hopper = persona({ playShare: 0.12, tagged: 1 });
	assert.ok(hopper);
	assert.equal(persona({}), hopper);
	// Rock in every play, the finding from the first test wave.
	assert.equal(persona({ share: 1, playShare: 1, tagged: 1 }), undefined);
	// Ranked by time the share is small, but the plays say otherwise.
	assert.equal(persona({ playShare: 0.4, tagged: 1 }), undefined);
	// Genres known for few plays only.
	assert.equal(persona({ playShare: 0.12, tagged: 0.6 }), undefined);
	assert.equal(persona({ playShare: 0.03, tagged: 0.3 }), undefined);
});

test("drops rest apart and inside the stage at every width", () => {
	const mixes = [
		[1, 1, 1, 1, 1, 1],
		[0.42, 0.24, 0.2, 0.12, 0.06, 0.06],
		[0.9, 0.01, 0.01, 0.01, 0.01, 0.01],
		[0.5, 0.49],
	];
	for (const shares of mixes)
		for (let w = 240; w <= 2300; w += 10)
			for (const h of [320, 360]) {
				const drops = placeDrops(shares, w, h);
				for (const [i, a] of drops.entries()) {
					assert.ok(a.x - a.r >= 0 && a.x + a.r <= w && a.y - a.r >= 0 && a.y + a.r <= h, `${w}x${h}`);
					for (const b of drops.slice(0, i))
						assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= (a.r + b.r) * (APART - 0.02), `${w}x${h} ${shares}`);
				}
			}
});

test("drops are as fast at 30, 60 and 120 Hz", () => {
	for (const hz of [30, 60, 120, 144]) {
		const clock = stepClock();
		let steps = 0;
		for (let i = 0; i <= hz; i++) steps += clock.steps(1000 + (i * 1000) / hz);
		assert.ok(Math.abs(steps - 61) <= 1, `${hz} Hz: ${steps} steps in a second`);
	}
	const clock = stepClock();
	clock.steps(0);
	assert.ok(clock.steps(60_000) * STEP_MS <= 101, "a pause is not caught up");
});
