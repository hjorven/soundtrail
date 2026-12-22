import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDelta, formatHour, formatListening, formatShare, genreTitle } from "../src/app/format";
import { firstPeriod } from "../src/app/state";
import { DE } from "../src/shared/i18n/de";
import { LANG, t } from "../src/shared/i18n/i18n";
import { getJson, type HttpError } from "../src/shared/net/http";
import { parseProfileLink } from "../src/shared/providers/connections";
import { compareTastes, decodeTaste, encodeTaste, normName, type Taste } from "../src/web/ui/compare-core";

test("the language setting is used", () => {
	assert.equal(LANG, process.env.TEST_LANG);
	assert.equal(t("Today"), LANG === "de" ? DE.Today : "Today");
});

test("formats in both languages", () => {
	const de = LANG === "de";
	assert.equal(formatHour(0, false), de ? "00:00" : "12 am");
	assert.equal(formatListening(3_600_000 * 1234), de ? "1.234 h" : "1,234 h");
	assert.equal(formatShare(0.001), t("under 1%"));
	assert.equal(formatDelta(5, 0, "all-time"), null);
	assert.equal(genreTitle("r&b"), "R&B");
	assert.equal(genreTitle("children's pop"), "Children's Pop");
});

const taste: Taste = {
	name: "Jö 🎵",
	period: "all-time",
	artists: [
		["Beyoncé", 10],
		["The xx", 5],
	],
	genres: [["pop", 3]],
};

test("compare: the link holds the same data, anything else is refused", () => {
	assert.deepEqual(decodeTaste(encodeTaste(taste)), taste);
	for (const code of ["", "%%%", "e30", encodeTaste(taste).slice(5), "x".repeat(30_000)])
		assert.equal(decodeTaste(code), null);
});

test("compare: same number from both sides, 100% with yourself", () => {
	const other: Taste = {
		...taste,
		artists: [
			["beyonce", 1],
			["Simon & Garfunkel", 1],
		],
	};
	assert.ok(compareTastes(taste, other).match > 0);
	assert.equal(compareTastes(taste, other).match, compareTastes(other, taste).match);
	assert.equal(compareTastes(taste, taste).match, 1);
	assert.equal(normName("The xx"), "xx");
});

test("compare: names made only of signs count", () => {
	assert.notEqual(normName("!!!"), normName("???"));
	const signs: Taste = {
		...taste,
		artists: [
			["!!!", 5],
			["Björk", 5],
		],
	};
	assert.equal(compareTastes(signs, signs).match, 1);
});

test("requests stop after three server errors, a 404 doesn't count", async () => {
	const real = globalThis.fetch;
	let calls = 0;
	let status = 404;
	globalThis.fetch = async () => {
		calls++;
		return new Response("{}", { status });
	};
	const go = () =>
		getJson("https://x.test/a").then(
			() => "ok",
			(e: HttpError) => e.kind,
		);
	try {
		for (let i = 0; i < 4; i++) assert.equal(await go(), "not-found");
		status = 500;
		for (let i = 0; i < 3; i++) assert.equal(await go(), "server");
		calls = 0;
		assert.equal(await go(), "circuit-open");
		assert.equal(calls, 0);
	} finally {
		globalThis.fetch = real;
	}
});

test("profile links: every form people copy, for all three services", () => {
	for (const link of [
		"stats.fm/mo-b",
		"www.stats.fm/mo-b/",
		"https://stats.fm/mo-b?si=1",
		"http://stats.fm/user/mo-b#x",
	])
		assert.deepEqual(parseProfileLink(link), { source: "statsfm", name: "mo-b" });
	assert.deepEqual(parseProfileLink(" https://www.last.fm/de/user/mo_b/library "), { source: "lastfm", name: "mo_b" });
	assert.deepEqual(parseProfileLink("listenbrainz.org/user/Mo%20B/stats/"), { source: "listenbrainz", name: "Mo B" });
	// A song, a bare name and a broken escape.
	assert.equal(parseProfileLink("stats.fm/track/12"), null);
	assert.equal(parseProfileLink("mo-b"), null);
	assert.deepEqual(parseProfileLink("listenbrainz.org/user/100%"), { source: "listenbrainz", name: "100%" });
});

test("a history opens with the shortest period that has plays", () => {
	const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
	const now = at(2026, 12, 22);
	assert.equal(firstPeriod(null, now, "monday"), "last-4-weeks");
	assert.equal(firstPeriod(at(2026, 11, 25), now, "monday"), "last-4-weeks");
	assert.equal(firstPeriod(at(2026, 11, 24), now, "monday"), "last-6-months");
	assert.equal(firstPeriod(at(2026, 6, 22), now, "monday"), "this-year");
	assert.equal(firstPeriod(at(2025, 12, 31), now, "monday"), "all-time");
	// In March the year is shorter than six months; in January four weeks reach further back than the year.
	assert.equal(firstPeriod(at(2026, 1, 5), at(2026, 3, 20), "monday"), "this-year");
	assert.equal(firstPeriod(at(2025, 11, 5), at(2026, 3, 20), "monday"), "last-6-months");
	assert.equal(firstPeriod(at(2025, 12, 30), at(2026, 1, 10), "monday"), "last-4-weeks");
});
