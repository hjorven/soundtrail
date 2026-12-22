import assert from "node:assert/strict";
import { test } from "node:test";
import { type Bill, layoutLineup } from "../src/web/ui/share/card-lineup";

// Every character is 0.55 em wide: the expected values below follow from that alone.
const WIDTH = 0.55;
const measure = (text: string, _weight: number, size: number) => Array.from(text).length * WIDTH * size;

const story = [430, 936, 1330] as const;
const square = [380, 936, 556] as const;
const wide = [60, 819, 780] as const;
const boxes = { story, square, wide };

const short = "U2,M83,Air,XX,ABC,!!!,Yes,Low,Can,Ash,Wir,Nas,JAY,Sia,RY X,SZA".split(",");
const long = [
	"The World Is a Beautiful Place & I Am No Longer Afraid to Die",
	"AnnenMayKantereit",
	"...And You Will Know Us by the Trail of Dead",
	"Godspeed You! Black Emperor",
	"King Gizzard & The Lizard Wizard",
	"Florence + The Machine",
	"Trentemøller",
	"Einstürzende Neubauten",
	"Nick Cave & The Bad Seeds",
	"Tyler, The Creator",
	"Explosions in the Sky",
	"Rage Against the Machine",
];
const word = "Donaudampfschifffahrtsgesellschaftskapitän";
const cases: Record<string, string[]> = {
	short,
	long,
	"long word first": [word, ...short],
	"long word second": ["Muse", word, ...short],
	"long word fifth": ["Muse", "Air", "Moby", "Beck", word, ...short],
	"17 letters first": ["AnnenMayKantereit", ...short],
	"no spaces": ["王菲", "久石譲と新日本フィルハーモニー交響楽団".repeat(2), ...short],
};

const lineup = (names: string[], [by, bw, bh]: readonly [number, number, number], u = 1): Bill =>
	layoutLineup(names, by, bw, bh, u, measure);

test("lineup: the size falls with the rank, whatever the names", () => {
	for (const [name, all] of Object.entries(cases))
		for (const [format, box] of Object.entries(boxes))
			for (const count of [1, 2, 3, 5, 6, 10, 16]) {
				const { lines } = lineup(all.slice(0, count), box);
				for (let i = 1; i < lines.length; i++) {
					const [a, b] = [lines[i - 1], lines[i]];
					if (a.tier === b.tier) assert.equal(a.size, b.size);
					else assert.ok(b.size <= a.size * 0.76, `${name}, ${format}, ${count}: ${a.size} then ${b.size}`);
				}
			}
});

test("lineup: inside the box, never under 36 px, names in order from the top", () => {
	for (const all of Object.values(cases))
		for (const box of Object.values(boxes))
			for (const count of [1, 3, 5, 10, 16]) {
				const [by, bw, bh] = box;
				const names = all.slice(0, count);
				const { lines, shown } = lineup(names, box);
				assert.ok(shown >= Math.min(4, names.length), `only ${shown} names`);
				for (const line of lines) {
					assert.ok(line.size >= 36);
					assert.ok(line.y - line.size * 0.8 >= by - 1 && line.y + line.size * 0.2 <= by + bh + 1);
					const text = line.names.reduce((w, n) => w + measure(n, 0, line.size), 0);
					assert.ok(text + (line.names.length - 1) * line.size * 0.9 <= bw + 1);
				}
				const letters = (x: string) => x.replace(/[\s-]/g, "");
				assert.equal(letters(lines.flatMap((l) => l.names).join("")), letters(names.slice(0, shown).join("")));
			}
});

test("lineup: a name over several lines is one strip, and strips never cross a line", () => {
	const { lines, bands } = lineup(long, story);
	assert.equal(bands.length < lines.length, true);
	for (let i = 1; i < bands.length; i++) assert.equal(bands[i][0], bands[i - 1][1]);
	for (const line of lines)
		assert.ok(bands.some(([top, bottom]) => top <= line.y - line.size * 0.8 && bottom >= line.y + line.size * 0.22));
	assert.deepEqual(lineup([], story), { lines: [], bands: [], shown: 0 });
});
