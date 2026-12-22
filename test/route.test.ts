import assert from "node:assert/strict";
import { test } from "node:test";
import { PERIOD_IDS } from "../src/shared/providers/periods";
import { addressOf, follow, isSameView, parseAddress, plainLink, shareLink, shareYear } from "../src/web/ui/route";

const IMPORT = { id: "local", periods: PERIOD_IDS };
const LISTENBRAINZ = { id: "listenbrainz", periods: ["this-week", "last-4-weeks", "all-time"] };

/** The address after following a link, plus the period it sets and why it didn't fit. */
const go = (hash: string, source: { id: string; periods: readonly string[] } = IMPORT) => {
	const { page, params, period, note } = follow(parseAddress(hash), source, 2026);
	return [addressOf(page, params), period, note?.why ?? null];
};

test("addresses: capitals, slashes and an empty one are read, unknown ones are marked", () => {
	for (const hash of ["#/tracks", "#/Tracks", "#/tracks/", "#tracks", "#//tracks"])
		assert.deepEqual([parseAddress(hash).page, parseAddress(hash).known], ["tracks", true], hash);
	for (const hash of ["", "#", "#/", "#/?period=today"])
		assert.deepEqual([parseAddress(hash).page, parseAddress(hash).known], ["", true], hash);
	for (const hash of ["#/quatsch", "#/tracks/1", "#/constructor"])
		assert.deepEqual([parseAddress(hash).page, parseAddress(hash).known], ["", false], hash);
});

test("addresses: artist names survive being written and read again", () => {
	for (const name of ["AC/DC", "100% Pop?", "#1 Dads", "Florence + X", "Beyoncé", "a=b&c", "Who? Me?"]) {
		const { page, params } = parseAddress(`#/artist?name=${encodeURIComponent(name)}`);
		assert.equal(parseAddress(addressOf(page, params)).params.get("name"), name);
	}
});

test("links: the period applies where the page has one and the source knows it", () => {
	assert.deepEqual(go("#/tracks?period=today"), ["#/tracks?period=today", "today", null]);
	assert.deepEqual(go("#/tracks"), ["#/tracks", null, null]);
	assert.deepEqual(go("#/history?period=all-time"), ["#/history", null, null]);
	assert.deepEqual(go("#/datatrail?period=foo"), ["#/datatrail", null, null]);
	assert.deepEqual(go("#/artists?period=last-6-months", LISTENBRAINZ), ["#/artists", null, "period"]);
	assert.deepEqual(go("#/artists?period=foo"), ["#/artists", null, "period"]);
	assert.deepEqual(go("#/quatsch?period=today"), ["#/", null, "page"]);
	assert.deepEqual(go("#/tracks?demo=1"), ["#/tracks", null, null]);
});

test("links: a year on Share rules out a period, and must be one the source has", () => {
	assert.deepEqual(go("#/share?year=2025&period=all-time"), ["#/share?year=2025", null, null]);
	assert.deepEqual(go("#/share?year=2025&period=all-time", LISTENBRAINZ), [
		"#/share?period=all-time",
		"all-time",
		"year",
	]);
	assert.deepEqual(go("#/share?year=2026"), ["#/share", null, "year"]);
	assert.deepEqual(go("#/share?year=abc&what=genres"), ["#/share?what=genres", null, null]);
	assert.deepEqual(go("#/year?year=2023&slide=genres"), ["#/year?year=2023&slide=genres", null, null]);
	const at = (query: string) => shareYear(parseAddress(`#/share?${query}`), "demo", 2026);
	assert.deepEqual([at("year=2025"), at("year=1990"), at("year=2025.5"), at("")], [2025, null, null, null]);
});

test("links to the open page are told from links to another", () => {
	const same = (link: string, here: string) => isSameView(link, parseAddress(here));
	assert.ok(same("#/tracks", "#/tracks?period=today"));
	assert.ok(same("#/tracks?demo=1", "#/tracks?period=today"));
	assert.ok(same("#/share", "#/share?year=2025&what=genres"));
	assert.ok(same("#/artist?name=AC%2FDC", "#/artist?name=AC/DC&period=today"));
	assert.ok(!same("#/tracks?period=this-year", "#/tracks?period=today"));
	assert.ok(!same("#/artists", "#/artists?genre=indie"));
	assert.ok(!same("#/artist?name=B", "#/artist?name=A"));
	assert.ok(!same("#/compare", "#/compare?t=abc"));
	assert.ok(!same("#/quatsch", "#/"));
});

test("Share opens on the card of the page it was opened from", () => {
	assert.equal(shareLink("albums"), "#/share?what=albums");
	assert.equal(shareLink("artist"), "#/share");
	assert.equal(plainLink("#/share?what=albums&demo=1"), "#/share?what=albums");
});
