/** Songs an online service lists twice, and ListenBrainz hours in local time. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { lastFmProvider } from "../src/shared/providers/lastfm/lastfm-provider";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { forgetAnswers } from "../src/shared/providers/once";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import { statsFmProvider } from "../src/shared/providers/statsfm/statsfm-provider";
import type { RankMode } from "../src/shared/settings/registry";
import { rowKeys } from "../src/web/ui/components/row-keys";
import { itemKey } from "../src/web/ui/data";
import expected from "./expected-online.json";

const NOW = Date.UTC(2026, 11, 22, 12, 30);
let urls: URL[] = [];
/** null: not computed (204). A number: that HTTP status. */
let answer: (u: URL) => unknown;
const realFetch = globalThis.fetch;
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	forgetAnswers();
	urls = [];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		urls.push(u);
		await new Promise((r) => setImmediate(r));
		const body = answer(u);
		if (body === null) return new Response(null, { status: 204 });
		if (typeof body === "number") return new Response("{}", { status: body });
		return new Response(JSON.stringify(body));
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});
let accounts = 0;
const args = (id: PeriodId, limit = 50, rank: RankMode = "streams") => ({ window: periodWindow(id, NOW), rank, limit });
const short = (list: { rank: number; name: string; count?: number }[] | undefined) =>
	(list ?? []).map((x) => `${x.rank} ${x.name} ${x.count}`);
const noTwins = (list: Parameters<typeof itemKey>[0][] | undefined) => {
	const keys = (list ?? []).map(itemKey);
	assert.equal(new Set(keys).size, keys.length, "two rows share a key");
};

// --- lists ----------------------------------------------------------------------

const id = (c: string) => c.repeat(22);
/** [title, Spotify id, plays, minutes] */
type Made = [string, string | undefined, number | null, number | null];
const statsFm = (made: Made[], isPlus = true) => {
	const username = `user${++accounts}`;
	localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username, userId: username, isPlus }));
	answer = (u) => {
		const kind = u.pathname.split("/").at(-1);
		const order = u.searchParams.get("orderBy") === "TIME" ? 3 : 2;
		const rows = [...made].sort((a, b) => (b[order] ?? 0) - (a[order] ?? 0));
		return {
			items: rows.slice(0, Number(u.searchParams.get("limit"))).map(([name, spotify, streams, min], i) => {
				const item = { id: i, name, image: null, externalIds: { spotify: spotify ? [spotify] : [] } };
				const artists = [{ id: 1, name: "Band" }];
				const playedMs = min && min * 60_000;
				if (kind === "artists") return { position: i + 1, streams, playedMs, artist: { ...item, genres: [] } };
				if (kind === "albums") return { position: i + 1, streams, playedMs, album: { ...item, artists } };
				return { position: i + 1, streams, playedMs, track: { ...item, artists, albums: [] } };
			}),
		};
	};
};

test("stats.fm: a song listed twice is one row with all plays and all time, ranked again", async () => {
	statsFm([
		["Alt", id("A"), 900, 1000],
		["Twice", id("D"), 600, 1500],
		["Mid", id("B"), 500, 2000],
		["Twice", id("D"), 350, 900],
		["TWICE", id("E"), 40, 100],
		["No id", undefined, 30, 60],
		["No id", undefined, 20, 40],
	]);
	const top = await statsFmProvider.topTracks?.(args("all-time"));
	assert.deepEqual(short(top), ["1 Twice 990", "2 Alt 900", "3 Mid 500", "4 No id 50"]);
	assert.equal(top?.[0].durationMs, 2500 * 60_000);
	noTwins(top);
	const byTime = await statsFmProvider.topTracks?.(args("all-time", 50, "minutes"));
	assert.deepEqual(short(byTime), ["1 Twice 990", "2 Mid 500", "3 Alt 900", "4 No id 50"]);
});

test("stats.fm: a short list counts the same as a long one, though the second entry is far down", async () => {
	const many = Array.from({ length: 80 }, (_, i): Made => [`Song ${i}`, undefined, 500 - i, 100]);
	statsFm([...many, ["Song 3", id("Z"), 60, 100]]);
	const five = await statsFmProvider.topTracks?.(args("all-time", 5));
	assert.deepEqual(short(five).slice(0, 2), ["1 Song 3 557", "2 Song 0 500"]);
	assert.equal(five?.length, 5);
	assert.deepEqual(five, (await statsFmProvider.topTracks?.(args("all-time", 50)))?.slice(0, 5));
	assert.equal(urls.length, 1);
});

test("stats.fm without play numbers: a double goes, the order stays, no number is made up", async () => {
	statsFm(
		[
			["First", id("A"), null, null],
			["Second", id("B"), null, null],
			["First", id("A"), null, null],
			["Third", id("C"), null, null],
		],
		false,
	);
	const top = await statsFmProvider.topTracks?.(args("all-time"));
	assert.deepEqual(short(top), ["1 First undefined", "2 Second undefined", "3 Third undefined"]);
});

test("stats.fm: artists and albums are one by id; the same name with another id stays apart", async () => {
	statsFm([
		["Nova", id("A"), 50, 1],
		["Nova", id("B"), 40, 1],
		["Nova", id("A"), 20, 1],
	]);
	const artists = await statsFmProvider.topArtists?.(args("all-time"));
	const albums = await statsFmProvider.topAlbums?.(args("all-time"));
	for (const list of [artists, albums]) {
		assert.deepEqual(short(list), ["1 Nova 70", "2 Nova 40"]);
		noTwins(list);
	}
});

test("Last.fm: titles that differ only in capitals are one song", async () => {
	localStorage.setItem(
		"listening-stats:lastfm-provider",
		JSON.stringify({ username: `user${++accounts}`, apiKey: "a".repeat(32) }),
	);
	const track = (name: string, playcount: string) => ({ name, playcount, artist: { "#text": "Band" } });
	answer = () => ({ weeklytrackchart: { track: [track("Up", "9"), track("Down", "8"), track("down", "3")] } });
	const top = await lastFmProvider.topTracks?.(args("this-month", 2));
	assert.deepEqual(short(top), ["1 Down 11", "2 Up 9"]);
	noTwins(top);
});

test("ListenBrainz: the same recording and the same title count as one, also over three entries", async () => {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: `user${++accounts}` }));
	const rec = (track_name: string, recording_mbid: string | null, listen_count: number) => ({
		track_name,
		artist_name: "Band",
		recording_mbid,
		listen_count,
	});
	const recordings = [
		rec("Lead", "m1", 30),
		rec("Other name", null, 20),
		rec("Title", "m2", 15),
		rec("Other name", "m2", 5),
	];
	// Above 10,000 plays, where the list is ListenBrainz's own.
	answer = (u) =>
		u.pathname.endsWith("/listen-count")
			? { payload: { count: 10_001 } }
			: u.pathname.endsWith("/recordings")
				? { payload: { from_ts: 0, recordings } }
				: u.pathname.endsWith("/listening-activity")
					? { payload: { from_ts: 0, listening_activity: [{ from_ts: 0, listen_count: 10_001 }] } }
					: null;
	const top = await listenBrainzProvider.topTracks?.(args("all-time"));
	assert.deepEqual(short(top), ["1 Other name 40", "2 Lead 30"]);
	noTwins(top);
});

test("a saved list that still holds something twice gets a key per row", () => {
	const twice = { uri: "spotify:track:x", name: "Twice" };
	const keys = rowKeys([twice, { uri: "", name: "B" }, twice, twice]);
	assert.equal(new Set(keys).size, 4);
	assert.equal(keys[0], itemKey(twice));
});

// --- hours ----------------------------------------------------------------------

/** As in expected-online.py, newest first, in seconds. */
const plays: number[] = [];
for (let i = 0, ms = Date.UTC(2025, 11, 30); ms <= Date.UTC(2026, 11, 22, 12); i++, ms += 29 * 60_000)
	if ((i * 7) % 24 < new Date(ms).getUTCHours()) plays.unshift(ms / 1000);

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const RANGES: Record<string, [number, number]> = {
	all_time: [0, NOW],
	this_year: [Date.UTC(2026, 0, 1), NOW],
	month: [Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1)],
};
/** Statistics in UTC, like the service. `listens: false` answers those with an error. */
const listenBrainz = (list: number[], opts: { listens?: boolean } = {}) => {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: `user${++accounts}` }));
	answer = (u) => {
		const q = u.searchParams;
		if (u.pathname.endsWith("/daily-activity")) {
			const [from, to] = RANGES[q.get("range") ?? ""];
			const daily_activity = Object.fromEntries(
				DAYS.map((d) => [d, Array.from({ length: 24 }, (_, hour) => ({ hour, listen_count: 0 }))]),
			);
			for (const s of list) {
				const d = new Date(s * 1000);
				if (s * 1000 >= from && s * 1000 < to) daily_activity[DAYS[d.getUTCDay()]][d.getUTCHours()].listen_count++;
			}
			return { payload: { from_ts: from / 1000, daily_activity } };
		}
		if (u.pathname.endsWith("/listen-count")) return { payload: { count: list.length } };
		if (u.pathname.endsWith("/listening-activity") && q.get("range") === "all_time")
			return { payload: { from_ts: 0, listening_activity: [{ from_ts: 0, listen_count: list.length }] } };
		if (!u.pathname.endsWith("/listens")) return null;
		if (opts.listens === false) return 404;
		const hit = list.filter((s) => s < Number(q.get("max_ts"))).slice(0, Number(q.get("count")));
		const listens = hit.map((s) => ({ listened_at: s, track_metadata: { track_name: "T", artist_name: "A" } }));
		return { payload: { count: hit.length, listens, oldest_listen_ts: list.at(-1) } };
	};
};
const zone = process.env.TZ as keyof typeof expected.zones;
const sum = (list: number[] | undefined) => (list ?? []).reduce((a, b) => a + b, 0);

test("ListenBrainz: hours and weekdays are the local ones, in summer and in winter", async () => {
	assert.equal(plays.length, expected.plays);
	listenBrainz(plays);
	for (const period of ["all-time", "this-year", "last-month"] as const) {
		const [hourly, weekday] = await Promise.all([
			listenBrainzProvider.hourly?.(args(period)),
			listenBrainzProvider.weekday?.(args(period)),
		]);
		assert.deepEqual(hourly?.counts, expected.zones[zone][period].hours, period);
		assert.deepEqual(weekday?.counts, expected.zones[zone][period].weekdays, period);
		assert.deepEqual([hourly?.approx, hourly?.partial, weekday?.approx], [undefined, undefined, undefined]);
	}
});

const every = (n: number) => Array.from({ length: n }, (_, i) => Math.floor(NOW / 1000) - 60 - i * 600);

test("ListenBrainz: 10,000 plays are counted one by one, whatever was asked first; above that is approximate", async () => {
	listenBrainz(every(10_000));
	await listenBrainzProvider.topTracks?.(args("today"));
	assert.ok(urls.some((u) => u.searchParams.get("count") === "100"));
	const all = await listenBrainzProvider.hourly?.(args("all-time"));
	assert.deepEqual([sum(all?.counts), all?.approx], [10_000, undefined]);

	urls = [];
	listenBrainz(every(10_001));
	const [hourly, weekday] = await Promise.all([
		listenBrainzProvider.hourly?.(args("all-time")),
		listenBrainzProvider.weekday?.(args("all-time")),
	]);
	assert.deepEqual([sum(hourly?.counts), hourly?.approx, hourly?.partial], [10_001, true, undefined]);
	assert.equal(weekday?.approx, true);
	assert.deepEqual(
		urls.filter((u) => u.pathname.endsWith("/listens")),
		[],
		"no page is loaded for nothing",
	);
});

test("ListenBrainz: without the single plays the hours are still there, marked approximate", async () => {
	listenBrainz(plays, { listens: false });
	const hourly = await listenBrainzProvider.hourly?.(args("all-time"));
	assert.deepEqual([sum(hourly?.counts), hourly?.approx], [plays.length, true]);
});
