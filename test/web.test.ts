import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDelta, formatHour, formatListening, formatShare, genreTitle } from "../src/app/format";
import { DE } from "../src/shared/i18n/de";
import { LANG, t } from "../src/shared/i18n/i18n";
import { getJson, type HttpError } from "../src/shared/net/http";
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
