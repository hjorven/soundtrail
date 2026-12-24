/**
 * ListenBrainz counts its statistics one after the other: the lists of a night are an hour or two ahead of the
 * plays per day, the only answer that says where the data ends. Until all are through, no date fits both. The
 * account is made up; times are those of a night in December, the expected days are worked out by hand.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { forgetAnswers } from "../src/shared/providers/once";
import { periodWindow } from "../src/shared/providers/periods";
import type { Summary, TopArtist } from "../src/shared/providers/types";
import { countedUntil, spanOf } from "../src/web/ui/compare-core";
import type { Query } from "../src/web/ui/data";
import { countedApart, endUnknown } from "../src/web/ui/share/card-end";
import { beganAt } from "../src/web/ui/year-core";
import { at } from "./helpers";

const NOW = Date.UTC(2026, 11, 23, 12);
const utc = (m: number, d: number, h = 0) => Date.UTC(2026, m - 1, d, h) / 1000;
/** Each night: the lists at 3 am, the plays per day at 5 am, both up to midnight. */
const LISTS = { before: utc(12, 22, 3), after: utc(12, 23, 3) };
const PLAYS = { before: utc(12, 22, 5), after: utc(12, 23, 5) };

let lists = LISTS.after;
let songs = LISTS.after;
let plays = PLAYS.after;
let fails: string | undefined;
let began = utc(8, 10, 6);
let accounts = 0;
const realFetch = globalThis.fetch;
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	forgetAnswers();
	[lists, songs, plays, fails, began] = [LISTS.after, LISTS.after, PLAYS.after, undefined, utc(8, 10, 6)];
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: `night${++accounts}` }));
	globalThis.fetch = (async (input: string) => {
		const url = new URL(input);
		const what = url.pathname.split("/").at(-1) ?? "";
		if (fails && (url.searchParams.has(fails) || what === fails) && !url.searchParams.has("max_ts"))
			return new Response(null, { status: 404 });
		const all = url.searchParams.get("range") === "all_time";
		if (!all && ![null, "this_year"].includes(url.searchParams.get("range")))
			return new Response(null, { status: 204 });
		const base = { from_ts: all ? 0 : utc(1, 1), to_ts: Date.UTC(2027, 0) / 1000 };
		const row = { artist_name: "Nova", listen_count: 12_000 };
		const answers: Record<string, unknown> = {
			"listen-count": { count: 12_000 },
			listens: { count: 0, listens: [], oldest_listen_ts: began },
			artists: { ...base, last_updated: lists, artists: [row], total_artist_count: 1 },
			recordings: {
				...base,
				last_updated: songs,
				recordings: [{ ...row, track_name: "Glow" }],
				total_recording_count: 1,
			},
			"release-groups": { ...base, last_updated: lists, release_groups: [{ ...row, release_group_name: "Lamps" }] },
			"listening-activity": {
				...base,
				// The real answer ends with the last whole day.
				to_ts: Math.floor(plays / 86_400) * 86_400,
				last_updated: plays,
				listening_activity: all
					? [{ from_ts: utc(1, 1), listen_count: 12_000 }]
					: Array.from({ length: 12 }, (_, m) => ({
							from_ts: utc(m + 1, 1),
							listen_count: m < 7 ? 0 : 2400,
						})),
			},
		};
		return Response.json({ payload: answers[what] });
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
	localStorage.removeItem("listening-stats:listenbrainz");
});

const args = (id: "this-year" | "all-time") => ({ window: periodWindow(id, NOW), rank: "streams" as const, limit: 10 });
async function read() {
	const a = args("this-year");
	const { summary, topArtists, topTracks, topAlbums } = listenBrainzProvider;
	const [sum, artists, tracks, albums] = await Promise.all([
		summary?.(a),
		topArtists?.(a),
		topTracks?.(a),
		topAlbums?.(a),
	]);
	assert.ok(sum && artists?.length && tracks?.length && albums?.length);
	return { sum, artists, tracks, albums };
}

const span = { start: 0, end: NOW };
const query = <T>(data: T): Query<T> => ({
	supported: true,
	status: "success",
	refreshing: false,
	data,
	span,
	asked: span,
	retry() {},
});
const noDate = (sum: Summary, list: TopArtist[], period: "this-year" | "all-time" = "this-year") =>
	endUnknown("listenbrainz", period, query(sum), query(list), [list]);

test("while only the lists are counted anew, no card names the last day", async () => {
	plays = PLAYS.before;
	const { sum, artists, tracks, albums } = await read();
	// The plays per day still end on 21 December, the lists are a day further.
	assert.equal(sum.dataUntil, at(2026, 12, 21, 12));
	for (const list of [artists, tracks, albums]) assert.equal(countedApart(sum, [list], false), true);
	assert.equal(noDate(sum, artists), true);
	// All time names no last day.
	assert.equal(noDate(sum, artists, "all-time"), false);
});

test("the other way round as well, and once all are through the day is there again", async () => {
	lists = LISTS.before;
	const night = await read();
	assert.equal(night.sum.dataUntil, at(2026, 12, 22, 12));
	assert.equal(noDate(night.sum, night.artists), true);
	lists = LISTS.after;
	forgetAnswers();
	const day = await read();
	assert.equal(day.sum.dataUntil, at(2026, 12, 22, 12));
	assert.equal(noDate(day.sum, day.artists), false);
	assert.equal(countedApart(day.sum, [day.artists, day.tracks, day.albums], true), false);
});

test("a number of songs from another day than the plays doesn't go on a card with them", async () => {
	songs = LISTS.before;
	const { sum, artists } = await read();
	assert.equal(countedApart(sum, [artists], false), false);
	assert.equal(countedApart(sum, [artists], true), true);
});

test("a list of the service beside plays counted one by one has another last day", () => {
	assert.equal(countedApart({ plays: 9999, windowDays: 357 }, [[{ countedAt: NOW }]], false), true);
	assert.equal(countedApart({ plays: 9999, windowDays: 357 }, [[{}]], true), false);
	assert.equal(countedApart({ plays: 9999, windowDays: 357 }, [[], undefined], true), false);
});

test("a compare link ends with the day of the list it holds", async () => {
	const to = async () => {
		forgetAnswers();
		const { sum, artists } = await read();
		return spanOf(args("this-year").window, countedUntil(sum, artists[0].countedAt)).to;
	};
	assert.equal(await to(), "2026-12-22");
	plays = PLAYS.before;
	assert.equal(await to(), "2026-12-22");
	[lists, plays] = [LISTS.before, PLAYS.after];
	assert.equal(await to(), "2026-12-21");
});

test("without the first play nobody knows when a year that has just begun begins", async () => {
	const all = async () => {
		forgetAnswers();
		const s = await listenBrainzProvider.summary?.(args("all-time"));
		assert.ok(s);
		return beganAt(s, new Date(NOW));
	};
	assert.equal(await all(), at(2026, 8, 10));
	fails = "count";
	assert.equal(await all(), undefined);
	// The plays of an earlier year settle it for this one.
	assert.equal(beganAt({ plays: 5, windowDays: 400 }, new Date(NOW)), at(2025, 11, 19));
	assert.equal(beganAt({ plays: 0, windowDays: 400 }, new Date(NOW)), undefined);
});
