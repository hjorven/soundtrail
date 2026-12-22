import assert from "node:assert/strict";
import { test } from "node:test";
import { footerLine } from "../src/web/ui/share/card";
import { layoutLineup } from "../src/web/ui/share/card-lineup";

/** Every character is half as wide as the type is high. */
const measure = (text: string, _weight: number, size: number) => text.length * size * 0.5;
const others = ["Muse", "Air", "Moby", "Björk", "Bonobo", "Queen", "SZA", "Ash"];
const story = (first: string) => layoutLineup([first, ...others], 0, 936, 1300, 1, measure);
const head = (bill: ReturnType<typeof layoutLineup>) => bill.lines.filter((l) => l.tier === 0);

test("lineup: a long first name is divided at its capital and keeps the bill large", () => {
	const bill = story("AnnenMayKantereit");
	assert.deepEqual(
		head(bill).map((l) => l.names),
		[["AnnenMay-"], ["Kantereit"]],
	);
	// On one line it could only be 110 px.
	assert.ok(head(bill)[0].size >= 200, `${head(bill)[0].size}`);
	assert.equal(bill.shown, 9);
	for (const line of bill.lines) assert.ok(measure(line.names.join(""), 0, line.size) <= 936);
});

test("lineup: a very long word without capitals is divided between syllables", () => {
	const lines = head(story("Grossstadtgeflüster")).map((l) => l.names[0]);
	assert.equal(lines.length, 2);
	assert.equal(lines.join("").replace("-", ""), "Grossstadtgeflüster");
	assert.ok(lines.every((l) => l.length >= 7));
});

test("lineup: ordinary names stay whole, and so does a long one where the card is low", () => {
	for (const name of ["Radiohead", "McCartney", "Silbermond", "Kraftklub"])
		assert.equal(head(story(name)).length, 1, name);
	const square = layoutLineup(["AnnenMayKantereit", ...others], 0, 936, 560, 1, measure);
	assert.deepEqual(
		head(square).map((l) => l.names),
		[["AnnenMayKantereit"]],
	);
});

test("card footer: a long username is cut, the address never", () => {
	const ctx = { measureText: (x: string) => ({ width: x.length * 10 }) } as unknown as CanvasRenderingContext2D;
	const tail = " · Via Last.fm · soundtrail.jorven.de";
	assert.equal(footerLine(ctx, `@short${tail}`, 600), `@short${tail}`);
	const line = footerLine(ctx, `@a_name_with_27_characters_in_it${tail}`, 600);
	assert.ok(line.endsWith(`…${tail}`), line);
	assert.ok(line.length <= 60);
});
