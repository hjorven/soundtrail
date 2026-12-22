import assert from "node:assert/strict";
import { test } from "node:test";
import type { Move } from "../src/web/ui/components/cards";
import { gone, movement } from "../src/web/ui/components/moves";
import { softName } from "../src/web/ui/components/soft-name";

const parts = (name: string) => softName(name).split("\u00ad");

test("movement: the biggest climb, who climbed as far, and how many are new", () => {
	assert.deepEqual(movement([0, 3, "new", -2, 7, "new"]), { most: { at: 4, by: 7, others: 0 }, fresh: 2 });
	// Three as far: the one ranked highest now, and the other two are counted.
	assert.deepEqual(movement([5, -1, 5, 5]), { most: { at: 0, by: 5, others: 2 }, fresh: 0 });
	assert.deepEqual(movement(["new", "new"]), { fresh: 2 });
	// Nobody climbed, or there is no period before.
	assert.equal(movement([0, 0, -1]), null);
	assert.equal(movement([undefined, undefined] as Move[]), null);
	assert.equal(movement([]), null);
});

test("gone: only from the first 20, only who is missing, six at most", () => {
	const before = Array.from({ length: 40 }, (_, i) => ({ rank: i + 1, name: `A${i + 1}` }));
	const now = [{ count: 30 }];
	const here = (...ranks: number[]) => {
		const names = new Set(ranks.map((r) => `A${r}`));
		return (x: { name: string }) => names.has(x.name);
	};
	const all = Array.from({ length: 20 }, (_, i) => i + 1);
	assert.deepEqual(
		gone(before, now, here(...all.filter((r) => r !== 4 && r !== 20))).map((x) => x.rank),
		[4, 20],
	);
	assert.deepEqual(gone(before, now, here(...all)), []);
	assert.deepEqual(
		gone(before, now, here(1)).map((x) => x.rank),
		[2, 3, 4, 5, 6, 7],
	);
	assert.deepEqual(gone([], now, here()), []);
	// Two plays into a new period, everyone would be gone.
	assert.deepEqual(gone(before, [{ count: 2 }], here()), []);
});

test("long names break between syllables, never beside one or two letters", () => {
	assert.deepEqual(parts("AnnenMayKantereit"), ["Annen", "May", "Kan", "te", "reit"]);
	assert.deepEqual(parts("Silbermond"), ["Sil", "ber", "mond"]);
	for (const name of ["Adele", "K.I.Z", "AC/DC", "王菲", "فيروز", "100% Pop?", "!!!"])
		assert.equal(softName(name), name);
	for (const name of [
		"Donaudampfschifffahrtsgesellschaft",
		"Zzzzzzzzzzzzzzzz",
		"Florence",
		"Rammstein",
		"Beyoncé Knowles",
	]) {
		const p = parts(name.replace(/ .*/, ""));
		assert.equal(p.join(""), name.replace(/ .*/, ""));
		assert.ok(p[0].length >= 3 && (p.at(-1) as string).length >= 3, p.join("-"));
		assert.ok(
			p.every((x) => x.length <= 9),
			p.join("-"),
		);
	}
	// A word that fits into the next line goes there whole.
	assert.equal(softName("Tyler, The Creator"), "Tyler, The Creator");
	assert.ok(parts("Die Fantastischen Vier").length > 1);
	// A short last word never stands alone.
	assert.equal(softName("Artist A"), "Artist\u00a0A");
	assert.equal(softName("Prinz Pi"), "Prinz\u00a0Pi");
});
