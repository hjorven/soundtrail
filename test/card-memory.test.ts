import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { periodLabel } from "../src/shared/providers/periods";
import type { Buckets, TopTrack } from "../src/shared/providers/types";
import { parseAddress, shareDay } from "../src/web/ui/route";
import { type Card, describe, pictureUrls } from "../src/web/ui/share/card";
import { memoryOf, memoryTitle } from "../src/web/ui/share/card-memory";
import { at } from "./helpers";

const de = LANG === "de";
const plain = (x: string | undefined) => x?.replace(/\u00a0/g, " ");
const song = (name: string, count: number, durationMs?: number): TopTrack => ({
	rank: 1,
	uri: "",
	name,
	artistName: "Mara",
	count,
	durationMs,
});
/** Plays at 7, 12 and 23 o'clock, `ms` for each play. */
const hours = (ms: number, extra: Partial<Buckets> = {}): Buckets => {
	const counts = Array(24).fill(0);
	[counts[7], counts[12], counts[23]] = [2, 1, 4];
	return { counts, durationMs: counts.map((c) => c * ms), ...extra };
};

test("memory card: top song, plays and time of the day", () => {
	const m = memoryOf([song("Bloom", 4), song("Rent", 2)], hours(600_000), true, "streams");
	assert.equal(m?.song.name, "Bloom");
	assert.equal(m?.song.label, de ? "Top-Song" : "Top track");
	assert.equal(plain(m?.song.value), de ? "4 Plays" : "4 plays");
	// 7 plays of 10 minutes.
	assert.equal(plain(m?.total?.big), de ? "1 Std. 10 Min." : "1 hr 10 min");
	assert.equal(plain(m?.total?.bigLabel), de ? "7 Plays" : "7 plays");
	assert.deepEqual(m?.hours?.axis.length, 3);
});

test("memory card: no top song on a tie, no total where hours are missing, plays alone without times", () => {
	const tie = memoryOf([song("A", 2), song("B", 2)], hours(1000), true, "streams");
	assert.equal(tie?.song.label, de ? "Gehört habe ich" : "I listened to");
	assert.equal(memoryOf([song("A", 1)], hours(1000), true, "streams")?.song.label, tie?.song.label);
	// By time B is only seconds behind, which the numbers don't show.
	const close = [song("A", 2, 400_000), song("B", 3, 390_000)];
	assert.equal(memoryOf(close, hours(1000), true, "minutes")?.song.label, tie?.song.label);
	const partial = memoryOf([song("A", 2)], hours(1000, { partial: true }), true, "streams");
	assert.deepEqual([partial?.total, partial?.hours], [undefined, undefined]);
	const untimed = memoryOf([song("A", 4)], hours(0), true, "streams");
	assert.deepEqual([untimed?.total?.big, untimed?.total?.bigLabel], ["7", de ? "Plays" : "plays"]);
	assert.equal(memoryOf([], hours(1000), true, "streams"), null);
});

test("memory card: 'today' only while it is true", () => {
	const now = at(2026, 12, 22, 15);
	assert.equal(memoryTitle(at(2025, 12, 22), now), de ? "Heute vor einem Jahr" : "A year ago today");
	assert.equal(memoryTitle(at(2023, 12, 22), now), de ? "Heute vor 3 Jahren" : "3 years ago today");
	const other = de ? "Ein Tag mit meiner Musik" : "A day in my music";
	assert.equal(memoryTitle(at(2023, 12, 21), now), other);
	assert.equal(memoryTitle(at(2026, 12, 1), now), other);
	// February 29 comes up on the 28th of a shorter year and the 28th on February 29.
	const years = (n: number) =>
		n === 1 ? (de ? "Vor einem Jahr" : "A year ago") : de ? `Vor ${n} Jahren` : `${n} years ago`;
	assert.equal(memoryTitle(at(2024, 2, 29), at(2027, 2, 28, 12)), years(3));
	assert.equal(memoryTitle(at(2027, 2, 28), at(2028, 2, 29, 12)), years(1));
	assert.equal(memoryTitle(at(2024, 2, 29), at(2028, 2, 29, 12)), de ? "Heute vor 4 Jahren" : "4 years ago today");
	assert.equal(memoryTitle(at(2024, 2, 29), at(2027, 3, 1, 12)), other);
});

test("memory card: only a real day of the past is taken from a link", () => {
	const now = new Date(2026, 11, 22, 15);
	const day = (query: string, source = "local") => shareDay(parseAddress(`#/share?${query}`), source, now);
	assert.equal(day("day=2023-12-22"), at(2023, 12, 22));
	assert.equal(day("day=2026-12-21", "listenbrainz"), at(2026, 12, 21));
	for (const bad of ["", "day=", "day=2026-12-22", "day=2027-01-01", "day=2023-02-29", "day=2023-1-2", "day=x"])
		assert.equal(day(bad), null, bad);
	assert.equal(day("day=2023-12-22", "statsfm"), null, "answers only for its own periods");
	assert.equal(shareDay(parseAddress("#/tracks?day=2023-12-22"), "local", now), null);
});

test("memory card in words, with its cover", () => {
	const memory = memoryOf([{ ...song("Bloom", 4), image: "https://x.test/a.jpg" }], hours(600_000), true, "streams");
	assert.ok(memory);
	const card: Card = { title: "Title", kicker: "Dec 22, 2023", footer: "soundtrail.jorven.de", memory };
	assert.equal(
		plain(describe(card)),
		de
			? "Title, Dec 22, 2023. Top-Song: Bloom, Mara, 4 Plays. 7 Plays, 1 Std. 10 Min. soundtrail.jorven.de"
			: "Title, Dec 22, 2023. Top track: Bloom, Mara, 4 plays. 7 plays, 1 hr 10 min. soundtrail.jorven.de",
	);
	assert.match(
		describe({ ...card, kicker: periodLabel("all-time") }),
		de ? /^Title, gesamte Zeit\. / : /^Title, all time\. /,
	);
	assert.deepEqual(pictureUrls(card), ["https://x.test/a.jpg"]);
});
