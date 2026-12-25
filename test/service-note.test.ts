/** The words that go with ListenBrainz's own statistics: on every page, in short on a picture, and in a link. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { decodeTaste, encodeTaste, type Taste } from "../src/web/ui/compare-core";
import { SHOWS, serviceGap, serviceText } from "../src/web/ui/service-note";
import { PAGES } from "../src/web/ui/shell/routes";
import { isNotice } from "../src/web/ui/status-line";

const de = LANG === "de";
const countedAt = new Date(2026, 11, 22, 12).getTime();
const plain = (s: string | undefined) => s?.replace(/\u00a0/g, " ");

test("every page says what is wrong with its numbers, but for those that show none of the service's", () => {
	assert.deepEqual(Object.keys(SHOWS).sort(), Object.keys(PAGES).sort());
	const without = Object.entries(SHOWS).flatMap(([page, shows]) => (shows ? [] : [page]));
	assert.deepEqual(without.sort(), ["charts", "datatrail", "genre", "genres", "history", "settings", "sources"]);
	assert.equal(SHOWS.year, "year");
});

test("in full: the date, how many are missing or too much, and always that recent changes may not be in there", () => {
	const always = de
		? "Importe und Löschungen der letzten zwei Wochen"
		: "Imports and deletions from the last two weeks";
	const text = (gap: object, lists?: boolean) => plain(serviceText({ countedAt, ...gap }, "ListenBrainz", lists)) ?? "";
	const none = text({});
	assert.ok(none.includes(de ? "22. Dezember 2026" : "December 22, 2026"), none);
	assert.ok(none.includes(always) && !/1[.,]234|undefined/.test(none), none);
	const missing = text({ missing: 1234 });
	assert.ok(missing.includes(de ? "1.234 deiner Plays fehlen" : "1,234 of your plays aren't"), missing);
	assert.ok(missing.includes(always));
	const removed = text({ removed: 1234 });
	assert.ok(removed.includes(de ? "1.234 gelöschte Plays" : "1,234 deleted plays"), removed);
	assert.ok(removed.includes(always));
	assert.ok(text({ missing: 1 }).includes(de ? "1 deiner Plays fehlt" : "1 of your plays isn't"));
	// Of all time only the lists are the service's.
	assert.match(text({}, true), de ? /Künstler, Songs und Alben/ : /artists, tracks and albums/);
	assert.equal(serviceText(undefined, "ListenBrainz"), undefined);
});

test("in short: only what is known to be wrong", () => {
	assert.equal(serviceGap(undefined, "X"), undefined);
	assert.equal(serviceGap({ countedAt }, "X"), undefined);
	assert.equal(
		serviceGap({ countedAt, missing: 3 }, "X"),
		de ? "X hat noch nicht alle Plays gezählt" : "X hasn't counted all plays yet",
	);
	assert.equal(
		serviceGap({ countedAt, removed: 3 }, "X"),
		de ? "X zählt gelöschte Plays noch mit" : "X still counts deleted plays",
	);
});

test("the link carries it, and links without it open as before", () => {
	const taste: Taste = { period: "all-time", to: "2026-12-22", artists: [["Band", 9]], genres: [] };
	assert.equal(decodeTaste(encodeTaste(taste))?.incomplete, undefined);
	assert.equal(decodeTaste(encodeTaste({ ...taste, incomplete: true }))?.incomplete, true);
	// As the version before made it.
	const body = { v: 1, p: "all-time", u: "2026-12-22", a: [["Band", 9]], g: [] };
	const code = (b: object) => Buffer.from(JSON.stringify(b)).toString("base64url");
	assert.equal(encodeTaste(taste), code(body));
	assert.deepEqual(decodeTaste(code(body)), { name: undefined, ...taste });
	assert.equal(decodeTaste(code({ ...body, i: "yes" }))?.incomplete, undefined);
});

test("a notice for another period has no say in the status line, everything else has", () => {
	const key = (name: string, period: string) => `web:listenbrainz:${name}:${period}:0:2026-12-22:streams:10`;
	assert.equal(isNotice("", "last-4-weeks", key("summary", "this-year")), true);
	assert.equal(isNotice("", "all-time", key("summary", "last-month")), true);
	assert.equal(isNotice("", "this-year", key("summary", "this-year")), false);
	assert.equal(isNotice("", "all-time", key("summary", "all-time")), false);
	assert.equal(isNotice("", "all-time", key("topArtists", "this-year")), false);
	assert.equal(isNotice("compare", "last-4-weeks", key("summary", "this-year")), false);
});
