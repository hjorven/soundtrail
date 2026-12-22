/**
 * The figures on the listening type card: every number and size of dots is the person's own value.
 * Expected values are counted from what the figure says it shows, not taken from the layout code.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { StyleNumbers } from "../src/shared/providers/local/habits";
import type { TopGenre } from "../src/shared/providers/types";
import { type Figure, listenerPersona, type StyleInput } from "../src/web/ui/insights";
import { figureKey, type Layout, layoutOf, playsPerDot } from "../src/web/ui/share/persona-figure";

const EVENING = Array.from({ length: 24 }, (_, h) => (h >= 17 && h < 23 ? 40 : 10));

const input = (style: Partial<StyleNumbers>): StyleInput => ({
	summary: { plays: 1000, windowDays: 28 },
	top: undefined,
	hourly: undefined,
	genreCount: undefined,
	habits: { style: { hours: EVENING, ...style } },
});
const figureOf = (style: Partial<StyleNumbers>) => listenerPersona(input(style), true)?.figure;

function shown(style: Partial<StyleNumbers>): Layout {
	const figure = figureOf(style);
	assert.ok(figure);
	return layoutOf(figure);
}

const area = (d: { r: number }) => d.r * d.r;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} instead of ${b}`);

test("loyal: the disc has the artist's percent of the area, a dot for each other percent", () => {
	const { dots } = shown({ top: { name: "X", share: 0.314 } });
	const [big, ...small] = dots;
	assert.equal(small.length, 69);
	near(area(big) / dots.reduce((sum, d) => sum + area(d), 0), 0.31);
	assert.equal(layoutOf({ kind: "loyal", part: 100 }).dots.length, 1);
});

test("genres: one dot each, as large as its plays", () => {
	const largest = [0.12, 0.09, 0.03].map((share, i) => ({ name: `g${i}`, share }));
	const genre = { name: "g0", share: 0.12, known: 0.12, tagged: 1, of: 8, largest };
	const { dots } = shown({ genre });
	assert.equal(dots.length, 3);
	near(area(dots[0]) / area(dots[2]), 4);
	near(area(dots[1]) / area(dots[2]), 3);
	assert.deepEqual(figureOf({ genre }), { kind: "hopper", genres: largest, all: false });
	assert.deepEqual(figureOf({ genre: { ...genre, largest: undefined } }), undefined, "nothing is made up");
});

test("repeats: one dot per play, the last one a part of a play", () => {
	const { dots } = shown({ perSong: 6.3 });
	assert.equal(dots.length, 7);
	near(
		dots.reduce((sum, d) => sum + area(d), 0),
		6.3,
	);
	assert.equal(shown({ perSong: 5 }).dots.length, 5);
	// From 61 on a dot stands for several, and the key says so.
	assert.equal(playsPerDot(60), 1);
	assert.equal(playsPerDot(61), 5);
	assert.equal(playsPerDot(301), 10);
	assert.equal(layoutOf({ kind: "repeat", times: 100 }).dots.length, 20);
	assert.match(figureKey({ kind: "repeat", times: 100 }), /5/);
});

test("different songs: a hundred plays, the repeats small", () => {
	const { dots } = shown({ perSong: 1.25 }); // 1000 plays of 800 songs
	assert.equal(dots.length, 100);
	assert.equal(dots.filter((d) => d.r === 1).length, 80);
	assert.equal(
		dots.findIndex((d) => d.ink === "mark"),
		79,
	);
});

test("new artists: outside the ring as many of a hundred as are new", () => {
	for (const fresh of [30, 42, 99, 100]) {
		const { dots, arcs } = shown({ newShare: fresh / 100 });
		assert.equal(dots.length, 100);
		const [ring] = arcs;
		const far = dots.map((d) => Math.hypot(d.x, d.y));
		assert.equal(far.filter((r) => r - 1 > ring.r).length, fresh);
		assert.equal(far.filter((r) => r + 1 < ring.r).length, 100 - fresh);
	}
});

test("time of day: 24 dots by plays, midnight on top, the arc over the hours of the type", () => {
	const { dots, arcs } = shown({});
	assert.equal(dots.length, 24);
	near(area(dots[17]) / area(dots[0]), 4);
	assert.ok(Math.abs(dots[0].x) < 1e-9 && dots[0].y < 0);
	assert.ok(dots[6].x > 0 && Math.abs(dots[6].y) < 1e-9, "6 am on the right");
	const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => h / 24 > arcs[0].from && h / 24 < arcs[0].to);
	assert.deepEqual(hours, [17, 18, 19, 20, 21, 22]);
	const { from, to } = shown({ hours: Array(24).fill(5) }).arcs[0];
	assert.deepEqual([from, to], [0, 1], "no part of the day: all of it");
	const quiet = layoutOf({ kind: "hours", counts: Array(24).fill(0), labels: [] });
	assert.ok(quiet.dots.every((d) => d.ink === "quiet"));
});

const EVERY: Figure[] = [
	...[20, 21, 50, 97, 99, 100].map((part): Figure => ({ kind: "loyal", part })),
	...[4, 6.3, 12, 60, 61, 250].map((times): Figure => ({ kind: "repeat", times })),
	...[70, 99, 100].map((different): Figure => ({ kind: "collect", different })),
	...[30, 65, 98, 99, 100].map((fresh): Figure => ({ kind: "explore", fresh })),
	...[1, 8, 30].map(
		(n): Figure => ({
			kind: "hopper",
			genres: Array.from({ length: n }, (_, i) => ({ name: `g${i}`, share: 0.15 / (i + 1) })),
			all: true,
		}),
	),
	{ kind: "hours", counts: Array(24).fill(7), labels: [] },
	{ kind: "hours", counts: EVENING, from: 17, labels: [] },
];

test("exactly one thing is marked, no two dots touch, and all of it is inside the square", () => {
	for (const f of EVERY) {
		const { dots, arcs, x, y, reach } = layoutOf(f);
		const name = JSON.stringify(f).slice(0, 60);
		assert.equal([...dots, ...arcs].filter((d) => d.ink === "mark").length, 1, name);
		dots.forEach((a, i) => {
			assert.ok(a.r > 0, name);
			assert.ok(Math.abs(a.x - x) + a.r <= reach + 1e-9 && Math.abs(a.y - y) + a.r <= reach + 1e-9, name);
			for (const b of dots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r, name);
		});
	}
});

test("sources with totals only: the genres by plays, and no figure when a genre has no number", () => {
	const genres: TopGenre[] = Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, name: `g${i}`, count: 100 - i }));
	const from = (list: TopGenre[]) =>
		listenerPersona({
			summary: { plays: 1000, windowDays: 183, topGenre: { name: "g0", share: 0.1, tagged: 1 } },
			top: undefined,
			hourly: undefined,
			genreCount: 10,
			genres: list,
			habits: undefined,
		})?.figure;
	const figure = from(genres);
	assert.ok(figure?.kind === "hopper");
	assert.deepEqual(figure.genres[9], { name: "g9", share: 0.091 });
	assert.equal(from([...genres.slice(0, 9), { rank: 10, name: "g9" }]), undefined);
});
