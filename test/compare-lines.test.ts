import assert from "node:assert/strict";
import { test } from "node:test";
import { compareTastes, type SharedItem, type Taste } from "../src/web/ui/compare-core";
import { placeHeights, ROW, strongest } from "../src/web/ui/compare-lines";

const pairs = (...list: [number, number][]) => list.map(([mine, theirs]) => ({ mine, theirs }));
const item = (name: string, weight: number): SharedItem => ({ name, mine: 1, theirs: 1, weight });

test("compare lines: heights by hand", () => {
	// 1 left, 2 right, 4 both, 5 left: steps of 0.3 em, but labels on one side stay 2.5 em apart.
	assert.deepEqual(
		[...placeHeights(pairs([1, 2], [4, 4], [5, 1]))],
		[
			[1, 0],
			[2, 2.5],
			[4, 5],
			[5, 7.5],
		],
	);
	assert.deepEqual([...placeHeights(pairs([3, 3]))], [[3, 0]]);
	// A single far jump: 47 places would be 14.1 em, and stop at 4.
	assert.deepEqual(
		[...placeHeights(pairs([1, 48]))],
		[
			[1, 0],
			[48, 4],
		],
	);
});

test("compare lines: a lower place is always lower, and no labels touch", () => {
	let seed = 7;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const draw = (n: number) =>
		Array.from({ length: 50 }, (_, i) => ({ place: i + 1, by: random() }))
			.sort((a, b) => a.by - b.by)
			.slice(0, n)
			.map((x) => x.place);
	for (let round = 0; round < 200; round++) {
		const n = 1 + (round % 20);
		const [mine, theirs] = [draw(n), draw(n)];
		const at = placeHeights(mine.map((m, i) => ({ mine: m, theirs: theirs[i] })));
		const y = (p: number) => at.get(p) ?? Number.NaN;
		const all = [...at.keys()].sort((a, b) => a - b);
		for (let i = 1; i < all.length; i++) assert.ok(y(all[i]) > y(all[i - 1]));
		for (const side of [mine, theirs]) {
			const sorted = [...side].sort((a, b) => a - b);
			for (let i = 1; i < n; i++) assert.ok(y(sorted[i]) - y(sorted[i - 1]) >= ROW - 1e-9);
		}
	}
});

test("compare lines: one strongest artist, none on a tie", () => {
	assert.equal(strongest([]), undefined);
	assert.equal(strongest([item("A", 0.2)])?.name, "A");
	assert.equal(strongest([item("A", 0.2), item("B", 0.1)])?.name, "A");
	assert.equal(strongest([item("A", 0.2), item("B", 0.2)]), undefined);
	// Places swapped between two people who only have places: both add the same.
	const ranked = (a: string, b: string): Taste => ({
		period: "all-time",
		ranks: true,
		genres: [],
		artists: [
			[a, 50],
			[b, 49],
		],
	});
	assert.equal(strongest(compareTastes(ranked("A", "B"), ranked("B", "A")).shared), undefined);
});
