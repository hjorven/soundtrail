/** No word on a share card is cut or divided in the wrong place while there is room for it. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TopArtist } from "../src/shared/providers/types";
import { clamp, wrap } from "../src/web/ui/share/canvas";
import { layoutLineup } from "../src/web/ui/share/card-lineup";
import { drawTotal } from "../src/web/ui/share/card-numbers";
import { drawReceipt } from "../src/web/ui/share/card-receipt";
import { tourOf } from "../src/web/ui/share/card-tour";

/** A canvas that only keeps its texts. Every character is half as wide as the type is high. */
function paper() {
	const texts: { text: string; size: number }[] = [];
	const nothing = () => {};
	const ctx = {
		font: "",
		size: () => Number(/([\d.]+)px/.exec(ctx.font)?.[1]),
		measureText: (x: string) => ({ width: x.length * ctx.size() * 0.5 }),
		fillText: (text: string) => void texts.push({ text, size: ctx.size() }),
		beginPath: nothing,
		moveTo: nothing,
		lineTo: nothing,
		closePath: nothing,
		arc: nothing,
		fill: nothing,
	};
	return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const measure = (text: string, _weight: number, size: number) => text.length * size * 0.5;
const others = ["Muse", "Air", "Moby", "Björk", "Bonobo", "Queen", "SZA", "Ash"];
const head = (name: string, height = 1300) =>
	layoutLineup([name, ...others], 0, 936, height, 1, measure)
		.lines.filter((l) => l.tier === 0)
		.map((l) => l.names[0]);

test("lineup: a first name is divided at its capitals, however unequal its parts are", () => {
	assert.deepEqual(head("OneRepublic"), ["One-", "Republic"]);
	assert.deepEqual(head("DragonForce"), ["Dragon-", "Force"]);
	assert.deepEqual(head("PinkPantheress"), ["Pink-", "Pantheress"]);
	assert.deepEqual(head("AnnenMayKantereit"), ["AnnenMay-", "Kantereit"]);
});

test("a name with hyphens of its own never gets a second one", () => {
	// 73 characters: too wide for one line even in the smallest type.
	const name = "Siouxsie-and-the-Banshees-Revival-and-the-Creatures-of-the-Northern-Coast";
	for (const height of [1300, 560]) {
		const lines = head(name, height);
		assert.ok(lines.length > 1);
		assert.equal(lines.join(""), name);
		for (const line of lines.slice(0, -1)) assert.match(line, /[^-]-$/);
	}
	const { ctx } = paper();
	ctx.font = "2px x"; // one px per character
	assert.deepEqual(wrap(ctx, "Hong-Kong-Garden", 11), ["Hong-Kong-", "Garden"]);
	assert.deepEqual(clamp(ctx, "Hong-Kong-Garden", 11, 2), ["Hong-Kong-", "Garden"]);
	// Its own hyphen comes before any other place, but not when the name would be cut for it.
	assert.deepEqual(clamp(ctx, "Hong-Kong-Garden", 13, 2), ["Hong-Kong-", "Garden"]);
	assert.deepEqual(clamp(ctx, "Hong-Kong-Gardenparties", 12, 2), ["Hong-Kong-G-", "ardenparties"]);
});

test("the line under the total gets smaller before its hour is cut", () => {
	const label = "Musik, am meisten um 20:00 Uhr"; // 30 characters: 600 px at 40
	const p = { bg: "", fg: "", sub: "", accent: "", onAccent: "" };
	const at = (width: number) => {
		const { ctx, texts } = paper();
		drawTotal(ctx, { big: "9 h", bigLabel: label }, 0, 0, width, 150, 1, 1, p);
		return texts[1];
	};
	assert.deepEqual(at(600), { text: label, size: 40 });
	assert.deepEqual(at(540), { text: label, size: 36 });
});

test("receipt: room to spare goes to the names that are cut, the first one first", () => {
	const items = ["Sing About Me I Am Dying Of Thirst", "Says", "Through The Fire And The Flames"].map((name) => ({
		name,
		value: "9",
	}));
	const slip = (height: number) => {
		const { ctx, texts } = paper();
		const { top, bottom } = drawReceipt(
			ctx,
			{ items, column: "Plays", totals: [["Plays", "27"]], stamp: "1/1/2026" },
			0,
			0,
			460,
			height,
			1,
			"",
		);
		assert.ok(top >= 0 && bottom <= height, `${top} to ${bottom} in ${height}`);
		assert.ok(texts.every((x) => x.size >= 31));
		const cut = (part: string) => texts.some((x) => x.text.includes(part) && x.text.endsWith("…"));
		return [cut("SING"), cut("THROUGH")];
	};
	const seen = new Set<string>();
	for (let height = 440; height <= 760; height += 4) seen.add(slip(height).join());
	// More height: both cut, then only the later one, then none. The first place never waits for the third.
	assert.deepEqual([...seen], ["true,true", "false,true", "false,false"]);
});

test("tour: one month without a time, and every month shows and compares plays", () => {
	const hour = 3_600_000;
	const month = (name: string, count: number, durationMs?: number): TopArtist => ({
		rank: 1,
		uri: "",
		name,
		count,
		durationMs,
	});
	const rest = Array(9).fill(undefined);
	const tour = (last?: number) =>
		tourOf(
			{
				year: 2025,
				months: [month("Most Plays", 90, 3 * hour), month("Most Time", 20, 9 * hour), month("C", 5, last), ...rest],
			},
			"minutes",
		)?.stops ?? [];
	assert.equal(tour(hour).find((s) => s.best)?.name, "Most Time");
	const mixed = tour();
	assert.equal(mixed.find((s) => s.best)?.name, "Most Plays");
	assert.deepEqual(
		mixed.slice(0, 3).map((s) => s.value?.replace(/\u00a0/g, " ").toLowerCase()),
		["90 plays", "20 plays", "5 plays"],
	);
});
