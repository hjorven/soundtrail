/**
 * ListenBrainz takes deleted plays out of its statistics only on the 2nd and the 16th of a month, but out of
 * the plays and their number within the hour. Until then the statistics hold too much. The accounts are made
 * up: one play every half hour, all by Nova; the deleted ones are Ghost's, five days in December.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { forgetAnswers } from "../src/shared/providers/once";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";

const NOW = Date.UTC(2026, 11, 22, 12, 30);
/** The statistics end here: midnight before today, in UTC. */
const COUNTED = Date.UTC(2026, 11, 22) / 1000;
/** Plays since then, one every half hour from 00:29 to 12:29. */
const TODAY = 25;
const STILL = /still counting|zählt/;

const realFetch = globalThis.fetch;
let accounts = 0;
let answer: (u: URL) => unknown;
let fails: (u: URL) => boolean;
let seen: string[] = [];
const kindOf = (u: URL) => {
	const q = u.searchParams;
	return `${u.pathname.split("/").at(-1)} ${q.get("range") ?? (q.has("max_ts") ? "page" : "")}`;
};
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	forgetAnswers();
	fails = () => false;
	seen = [];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		seen.push(kindOf(u));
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

const args = (id: PeriodId) => ({ window: periodWindow(id, NOW), rank: "streams" as const, limit: 50 });
const steady = (n: number, end = NOW / 1000 - 60) => Array.from({ length: n }, (_, i) => end - i * 1800);

/** `plays` are there, newest first; the statistics hold those until midnight, less `missing`, and `removed` more. */
function account(plays: number[], { removed = 0, missing = 0 } = {}) {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: `removed${++accounts}` }));
	const real = plays.filter((s) => s < COUNTED).slice(missing);
	const month = (m: number) => Date.UTC(2026, m) / 1000;
	answer = (u) => {
		const q = u.searchParams;
		const what = u.pathname.split("/").at(-1);
		if (what === "listen-count") return { payload: { count: plays.length } };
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
		const year = (y: number) => real.filter((s) => new Date(s * 1000).getUTCFullYear() === y).length;
		const counted = allTime ? real.length : year(2026);
		const both = [
			["Nova", counted],
			["Ghost", removed],
		].filter(([, n]) => n) as [string, number][];
		both.sort((a, b) => b[1] - a[1]);
		return {
			payload: {
				from_ts: allTime ? Date.UTC(2002, 0) / 1000 : month(0),
				to_ts: COUNTED,
				last_updated: COUNTED + 5 * 3600,
				listening_activity: allTime
					? [2024, 2025, 2026].map((y) => ({
							from_ts: Date.UTC(y, 0) / 1000,
							listen_count: year(y) + (y === 2026 ? removed : 0),
						}))
					: Array.from({ length: 12 }, (_, m) => ({
							from_ts: month(m),
							listen_count: real.filter((s) => s >= month(m) && s < month(m + 1)).length + (m === 11 ? removed : 0),
						})),
				daily_activity: { Monday: [{ hour: 12, listen_count: counted + removed }] },
				total_artist_count: both.length,
				artists: both.map(([artist_name, listen_count]) => ({ artist_name, listen_count })),
				total_recording_count: both.length,
				recordings: both.map(([artist_name, listen_count]) => ({ track_name: "S", artist_name, listen_count })),
				release_groups: both.map(([artist_name, listen_count]) => ({
					release_group_name: "A",
					artist_name,
					listen_count,
				})),
			},
		};
	};
}

const lists = ["topArtists", "topTracks", "topAlbums"] as const;
const summary = async (id: PeriodId) => {
	const s = await listenBrainzProvider.summary?.(args(id));
	assert.ok(s);
	return s;
};
const counted = async (list: (typeof lists)[number], id: PeriodId) =>
	((await listenBrainzProvider[list]?.(args(id))) ?? []).map((x) => x.count);

test("8,000 plays and 4,000 deleted ones: this year is counted from the plays", async () => {
	account(steady(8000), { removed: 4000 });
	for (const id of ["this-year", "all-time"] as const) {
		const s = await summary(id);
		assert.deepEqual([s.plays, s.uniqueArtists, s.service], [8000, 1, undefined], id);
		for (const list of lists) assert.deepEqual(await counted(list, id), [8000], `${list}, ${id}`);
	}
});

test("15,000 plays and 4,000 deleted ones: no year and no lists, and all time only has its live total", async () => {
	account(steady(15_000), { removed: 4000 });
	await assert.rejects(summary("this-year"), STILL);
	for (const id of ["this-year", "all-time"] as const)
		for (const list of lists) await assert.rejects(counted(list, id), STILL, `${list}, ${id}`);
	const all = await summary("all-time");
	assert.deepEqual(
		[all.plays, all.uniqueArtists, all.uniqueTracks, all.service],
		[15_000, undefined, undefined, undefined],
	);
});

test("12,000 plays and 300 deleted ones: the numbers say how many are too much", async () => {
	account(steady(12_000), { removed: 300 });
	for (const id of ["this-year", "all-time"] as const) {
		const s = await summary(id);
		assert.equal(s.plays, id === "all-time" ? 12_000 : 12_000 - TODAY + 300);
		assert.deepEqual([s.service?.removed, s.service?.missing], [300, undefined], id);
	}
});

test("fewer deleted plays than were played since: they are found all the same", async () => {
	account(steady(12_000), { removed: 20 });
	assert.equal((await summary("this-year")).service?.removed, 20);
});

test("a play that came in between two answers is no deleted one", async () => {
	account(steady(12_000), { removed: 2 });
	const s = await summary("all-time");
	assert.ok(s.service);
	assert.equal(s.service.removed, undefined);
});

// Of 20,000 plays in the statistics, a twentieth is 1,000.
for (const [removed, fits] of [
	[1000, true],
	[1001, false],
] as const)
	test(`${removed} of 20,000 counted plays were deleted: ${fits ? "numbers that say so" : "no lists"}`, async () => {
		account(steady(20_000 - removed + TODAY), { removed });
		if (!fits) return assert.rejects(counted("topArtists", "all-time"), STILL);
		assert.deepEqual(await counted("topArtists", "all-time"), [19_000, 1000]);
		assert.equal((await summary("all-time")).service?.removed, 1000);
	});

// --- a request fails --------------------------------------------------------------

for (const gap of [{ removed: 300 }, { missing: 300 }])
	for (const id of ["this-year", "all-time"] as const)
		test(`${Object.keys(gap)}, ${id}: whichever request fails, a list never comes without what is wrong with it`, async () => {
			const plays = steady(12_000);
			const ask = async () => {
				const got = await Promise.allSettled([summary(id), ...lists.map((l) => counted(l, id))]);
				const [s, ...rest] = got.map((r) => (r.status === "fulfilled" ? r.value : undefined));
				return { service: (s as Awaited<ReturnType<typeof summary>> | undefined)?.service, any: rest.some((l) => l) };
			};
			account(plays, gap);
			const whole = await ask();
			assert.ok(whole.any && (whole.service?.removed || whole.service?.missing));
			const kinds = [...new Set(seen)];
			assert.ok(kinds.length >= 7, kinds.join());
			for (const kind of kinds)
				for (const times of [1, Number.POSITIVE_INFINITY]) {
					forgetAnswers();
					account(plays, gap);
					let left = times;
					fails = (u) => kindOf(u) === kind && left-- > 0;
					const got: Awaited<ReturnType<typeof ask>> = await ask();
					const where = `${kind}, ${times} times`;
					if (!got.any) continue;
					// Without the newest plays "at least" is a little less.
					const less: boolean = kind === "listens page" && got.service?.removed === 275;
					const right: typeof whole.service =
						less && whole.service ? { ...whole.service, removed: 275 } : whole.service;
					assert.deepEqual(got.service, right, where);
				}
		});

test("a number the lists don't need fails: only that one is missing", async () => {
	const missing = {
		"artists all_time": "uniqueArtists",
		"recordings all_time": "uniqueTracks",
		"listens ": "firstPlayAt",
	} as const;
	account(steady(20_000));
	const whole = await summary("all-time");
	assert.ok(whole.uniqueArtists && whole.uniqueTracks && whole.firstPlayAt);
	for (const [kind, field] of Object.entries(missing)) {
		forgetAnswers();
		account(steady(20_000));
		fails = (u) => kindOf(u) === kind;
		const { windowDays, ...rest } = await summary("all-time");
		const { windowDays: right, ...all } = whole;
		assert.deepEqual(rest, { ...all, [field]: undefined }, kind);
		// Without the first play its year has to do, never a history of one day.
		assert.ok(windowDays >= right && windowDays <= right + 366, `${kind}: ${windowDays} days, not ${right}`);
	}
});

test("a small account asks for its number of plays, and for no statistics", async () => {
	account(steady(300));
	await Promise.all([summary("this-year"), ...lists.map((l) => counted(l, "this-year"))]);
	assert.deepEqual([...seen].sort(), ["listen-count ", "listens ", "listens page"]);
});
