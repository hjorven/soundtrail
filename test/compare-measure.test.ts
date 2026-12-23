/** Both sides of a comparison are measured in plays. All expected numbers are worked out by hand. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import {
	compareTastes,
	decodeTaste,
	encodeTaste,
	MEASURE,
	matchPercent,
	statsSpan,
	type Taste,
} from "../src/web/ui/compare-core";
import { entry, file } from "./helpers";

const MIN = 60_000;
const code = (artists: Taste["artists"], more: object = {}) =>
	Buffer.from(JSON.stringify({ v: 1, p: "all-time", a: artists, ...more })).toString("base64url");
const read = (text: string): Taste => {
	const taste = decodeTaste(text);
	assert.ok(taste);
	return taste;
};

test("the list to compare is ranked by plays, also where the longest listened to is another artist", async () => {
	await clearPlayEvents();
	const now = Date.now();
	// Short: 6 plays, 6 min. Middle: 4 plays, 12 min. Long: 2 plays, 20 min.
	const plays = (artist: string, n: number, min: number, daysAgo: number) =>
		Array.from({ length: n }, (_, i) => entry(now - daysAgo * 24 * 60 * MIN - i * 30 * MIN, "Song", artist, min * MIN));
	await importFile(
		file("a.json", [...plays("Long", 2, 10, 2), ...plays("Middle", 4, 3, 3), ...plays("Short", 6, 1, 4)]),
	);
	const args = { window: periodWindow("all-time", now), rank: MEASURE, limit: 50 };
	const list = (await localProvider.topArtists?.(args)) ?? [];
	assert.deepEqual(
		list.map((a) => [a.name, a.count]),
		[
			["Short", 6],
			["Middle", 4],
			["Long", 2],
		],
	);
});

test("a link that was made from a list by time: places by plays, and it says so", () => {
	// By time Long is first, by plays last.
	const old = read(
		code([
			["Long", 2],
			["Middle", 4],
			["Short", 6],
		]),
	);
	assert.equal(old.byTime, true);
	assert.equal(old.ranks, undefined);
	const mine: Taste = {
		period: "all-time",
		artists: [
			["Short", 6],
			["Middle", 4],
			["Long", 2],
		],
		genres: [],
	};
	const r = compareTastes(mine, old);
	assert.equal(matchPercent(r.match), 100);
	assert.deepEqual(
		r.shared.map((s) => [s.name, s.mine, s.theirs]),
		[
			["Short", 1, 1],
			["Middle", 2, 2],
			["Long", 3, 3],
		],
	);
});

test("links by plays and links that only know the order are not taken for one by time", () => {
	const ties: Taste["artists"] = [
		["A", 5],
		["B", 5],
		["C", 1],
	];
	assert.equal(read(code(ties)).byTime, undefined);
	assert.deepEqual(read(code(ties)).artists, ties);
	assert.equal(read(encodeTaste({ period: "all-time", artists: ties, genres: [] })).byTime, undefined);
	const order: Taste["artists"] = [
		["C", 1],
		["A", 5],
	];
	const ranked = read(code(order, { r: 1 }));
	assert.equal(ranked.byTime, undefined);
	assert.deepEqual(ranked.artists, order, "the place is all it knows");
});

test("a ListenBrainz profile covers the days up to its last count, not up to the end of the month", () => {
	const utc = (text: string) => Date.parse(`${text}Z`) / 1000;
	const december = { from_ts: utc("2026-12-01T00:00"), to_ts: utc("2027-01-01T00:00") };
	const now = utc("2026-12-23T10:00") * 1000;
	const old = { ...december, last_updated: utc("2026-12-19T04:00") };
	assert.deepEqual(statsSpan("this-month", old, now), { period: "this-month", from: "2026-12-01", to: "2026-12-19" });
	// Without the time of the count, or a clock that runs behind it: no day after today.
	assert.equal(statsSpan("this-month", december, now).to, "2026-12-23");
	assert.equal(statsSpan("this-month", { ...december, last_updated: utc("2026-12-25T04:00") }, now).to, "2026-12-23");
	// Counted after the period was over: its last day.
	const november = { from_ts: utc("2026-11-01T00:00"), to_ts: utc("2026-12-01T00:00"), last_updated: now / 1000 };
	assert.equal(statsSpan("last-month", november, now).to, "2026-11-30");
	assert.deepEqual(statsSpan("all-time", old, now), { period: "all-time", to: "2026-12-19" });
	assert.deepEqual(statsSpan("this-month", {}, now), { period: "this-month" });
});
