/**
 * The listening style's rule for genres is about plays: the largest has 15% of them or less. Sorted by
 * listening time the lists begin with another genre, and the style must not change with the order.
 * The numbers are made up; shares are worked out by hand.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { TopGenre } from "../src/shared/providers/types";
import { listenerPersona } from "../src/web/ui/insights";

const HOPPER = LANG === "de" ? "Genre-Hopping" : "The Genre Hopper";
const flat = { counts: Array(24).fill(10), durationMs: Array(24).fill(0) };

/** Of 1,000 plays: name, plays, seconds per play. */
type Row = [string, number, number];
function style(rows: Row[], byTime: boolean) {
	const time = rows.reduce((n, [, plays, s]) => n + plays * s, 0);
	const genres: TopGenre[] = rows
		.map(([name, count, s]) => ({
			rank: 0,
			name,
			count,
			durationMs: count * s * 1000,
			share: byTime ? (count * s) / time : count / 1000,
		}))
		.sort((a, b) => b.share - a.share);
	const { name, share, count = 0 } = genres[0];
	return listenerPersona({
		summary: { plays: 1000, windowDays: 357, topGenre: { name, share, playShare: count / 1000 } },
		top: { rank: 1, uri: "", name: "Band", count: 50 },
		hourly: flat,
		genreCount: genres.length,
		genres,
		habits: undefined,
	});
}

const rest = ["rock", "jazz", "folk", "soul", "punk", "house", "ska", "dub"].map((g): Row => [g, 60, 150]);

test("a genre with a third of the plays is no genre hopping, whatever has the most time", () => {
	// Ambient: 14% of the plays, most of the time. Pop: 34% of the plays.
	const rows: Row[] = [["ambient", 140, 600], ["pop", 340, 150], ...rest];
	for (const byTime of [false, true]) assert.notEqual(style(rows, byTime)?.name, HOPPER, `by time: ${byTime}`);
});

test("it is found far down in the list, too", () => {
	// Twelve genres with long songs before it: 12 x 3% of the plays, 600 s each; pop 34% with 30 s.
	const long = Array.from({ length: 12 }, (_, i): Row => [`long ${i}`, 30, 600]);
	assert.notEqual(style([...long, ["pop", 340, 30]], true)?.name, HOPPER);
});

test("with genre hopping the card names the genre with the most plays, in either order", () => {
	const rows: Row[] = [["ambient", 100, 600], ["pop", 140, 150], ...rest];
	const [byPlays, byTime] = [style(rows, false), style(rows, true)];
	assert.equal(byPlays?.name, HOPPER);
	assert.deepEqual(byTime, byPlays);
	assert.ok(byTime?.facts.some(([, value]) => /^Pop, 14\s?%$/.test(value)));
	assert.deepEqual(byTime?.figure?.kind === "hopper" && byTime.figure.genres[0], { name: "pop", share: 0.14 });
});
