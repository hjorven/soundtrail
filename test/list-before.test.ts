/** "New" and "3 places up" against a list before that a service cut off. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mergeSame, mergeTracks } from "../src/shared/providers/merge-same";
import { forgetAnswers } from "../src/shared/providers/once";
import { periodWindow } from "../src/shared/providers/periods";
import { statsFmProvider } from "../src/shared/providers/statsfm/statsfm-provider";
import type { TopArtist } from "../src/shared/providers/types";
import { tiedForFirst } from "../src/web/ui/components/cards";
import { itemKey } from "../src/web/ui/data";
import { topChange } from "../src/web/ui/views/home-insights";
import { moveFilters, moveOf, ranksOf } from "../src/web/ui/views/shared";

const realFetch = globalThis.fetch;
let made: { id: number; plays: number | null }[] = [];
let accounts = 0;
const spotify = (id: number) => `spotify${String(id).padStart(15, "0")}`;
beforeEach(() => {
	forgetAnswers();
	const username = `cut${++accounts}`;
	localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username, userId: username, isPlus: true }));
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		const kind = u.pathname.split("/").at(-1) as "tracks" | "artists" | "albums";
		const rows = made.slice(0, Number(u.searchParams.get("limit"))).map(({ id, plays }, i) => {
			const item = { id: i, name: `No ${id}`, image: null, externalIds: { spotify: [spotify(id)] } };
			const more = { artists: [{ id: 1, name: "Band" }], albums: [], genres: [] };
			return { position: i + 1, streams: plays, playedMs: null, [kind.slice(0, -1)]: { ...item, ...more } };
		});
		return new Response(JSON.stringify({ items: rows }));
	}) as typeof fetch;
});
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** `n` items heard before, the first one the most; number `double` is listed a second time, right after itself. */
const heard = (n: number, double?: number, counts = true) =>
	Array.from({ length: n }, (_, i) => ({ id: i + 1, plays: counts ? 1000 - i : null })).flatMap((x) =>
		x.id === double ? [x, x] : [x],
	);
const LISTS = ["topTracks", "topArtists", "topAlbums"] as const;
async function before(list: (typeof LISTS)[number]) {
	const rows = await statsFmProvider[list]?.({ window: periodWindow("last-4-weeks"), rank: "streams", limit: 200 });
	assert.ok(rows);
	const ranks = ranksOf(rows, false);
	assert.ok(ranks);
	const key = (id: number) =>
		list === "topTracks" ? `song:no ${id}|band` : itemKey({ uri: `spotify:${kindOf(list)}:${spotify(id)}`, name: "" });
	return { rows, ranks, move: (id: number, rank: number) => moveOf(ranks, key(id), rank) };
}
const kindOf = (list: string) => list.slice(3, -1).toLowerCase();

for (const list of LISTS) {
	test(`${list}: 200 rows with a double are cut off, so number 230 of the period before isn't "New"`, async () => {
		for (const counts of [true, false]) {
			forgetAnswers();
			made = heard(260, 5, counts);
			const { rows, ranks, move } = await before(list);
			assert.equal(rows.length, 199);
			assert.equal(move(230, 1), undefined);
			assert.equal(move(8, 3), 5);
			assert.deepEqual(moveFilters(ranks), ["all", "up"]);
		}
	});

	test(`${list}: a list the service has no more of says what is new`, async () => {
		made = heard(150, 5);
		const { rows, ranks, move } = await before(list);
		assert.equal(rows.length, 150);
		assert.equal(move(230, 1), "new");
		assert.deepEqual(moveFilters(ranks), ["all", "new", "up"]);
	});
}

test("a list that doesn't say whether it is whole counts as cut off, unless every play is here", () => {
	const rows = [{ rank: 1, uri: "a", name: "A", count: 50 }];
	assert.equal(moveOf(ranksOf(rows, false), "b", 1), undefined);
	assert.equal(moveOf(ranksOf(rows, true), "b", 1), "new");
	assert.equal(ranksOf([], true), null);
});

test("a list shortened here is not whole, and without the number asked for nothing is said", () => {
	const rows = [3, 2, 1].map((count, i) => ({ rank: i + 1, uri: `u${i}`, name: `N${i}`, artistName: "B", count }));
	const whole = (limit: number, asked?: number) =>
		[mergeTracks, mergeSame].map((f) => f(rows, { rank: "streams", limit, asked }).map((x) => x.whole));
	assert.deepEqual(whole(3, 4), [Array(3).fill(true), Array(3).fill(true)]);
	assert.deepEqual(whole(2, 4), [Array(2).fill(undefined), Array(2).fill(undefined)]);
	assert.deepEqual(whole(3, 3), [Array(3).fill(undefined), Array(3).fill(undefined)]);
	assert.deepEqual(whole(3), [Array(3).fill(undefined), Array(3).fill(undefined)]);
});

test("two songs with as many plays share the first place; without numbers the order counts", () => {
	assert.equal(tiedForFirst([24, 24, 3]), true);
	assert.equal(tiedForFirst([24, 23, 23]), false);
	assert.equal(tiedForFirst([1]), false);
	assert.equal(tiedForFirst([0, 0]), false);
	assert.equal(tiedForFirst([]), false);
});

test("a new number 1 was without a play before only when the whole list before is there", () => {
	const row = (n: number, count: number): TopArtist => ({ rank: n, uri: `a:${n}`, name: `No ${n}`, count });
	const listed = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, 1000 - i));
	const span = { start: 0, end: 1 };
	const change = (n: number) => topChange([row(999, 50), row(1, 40)], listed(n), "streams", span, false);
	assert.deepEqual([change(199)?.before, change(199)?.complete], [undefined, true]);
	// 200 are asked for, so there may be more.
	assert.deepEqual([change(200)?.before, change(200)?.complete], [undefined, false]);
});
