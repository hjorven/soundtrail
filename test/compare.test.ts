import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG, t } from "../src/shared/i18n/i18n";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import {
	compareTastes,
	decodeTaste,
	encodeTaste,
	firstSides,
	listenBrainzPartner,
	matchPercent,
	matchWords,
	normName,
	ownPartner,
	rankWeight,
	readPartner,
	sameSide,
	sharedDays,
	sideLabel,
	sideOptions,
	sideWindow,
	spanLabel,
	spanOf,
	spanOfList,
	type Taste,
	windowOfDays,
} from "../src/web/ui/compare-core";
import { at } from "./helpers";

const artists: Taste["artists"] = [["Björk", 3]];
const span = (id: PeriodId, now: number) => spanOf(periodWindow(id, now));
const code = (body: object) => Buffer.from(JSON.stringify({ v: 1, a: artists, ...body })).toString("base64url");

test("compare: the match by hand", () => {
	// Shares 60/30/10 against 20/20/60: min(60,20) + min(30,60) = 50 %.
	const a: Taste = {
		period: "all-time",
		artists: [
			["A", 6],
			["B", 3],
			["C", 1],
		],
		genres: [],
	};
	const b: Taste = {
		period: "all-time",
		artists: [
			["b", 30],
			["D", 10],
			["a", 10],
		],
		genres: [],
	};
	const r = compareTastes(a, b);
	assert.equal(matchPercent(r.match), 50);
	assert.deepEqual(
		r.shared.map((s) => [s.name, s.mine, s.theirs]),
		[
			["B", 2, 1],
			["A", 1, 3],
		],
	);
	assert.deepEqual([r.onlyMine, r.onlyTheirs], [["C"], ["D"]]);
});

test("compare: number and words agree at every limit", () => {
	const words = (m: number) => [matchPercent(m), matchWords(m)];
	assert.deepEqual(words(0), [0, t("Two different trails")]);
	assert.deepEqual(words(0.004), [0, t("A few crossings")]);
	assert.deepEqual(words(0.144), [14, t("A few crossings")]);
	assert.deepEqual(words(0.146), [15, t("Some common ground")]);
	assert.deepEqual(words(0.346), [35, t("A lot in common")]);
	assert.deepEqual(words(0.596), [60, t("Very close")]);
	assert.deepEqual(words(0.846), [85, t("Practically the same playlist")]);
	assert.equal(matchPercent(0.998), 99);
	assert.equal(matchPercent(0.9999999999), 100);
});

test("compare: a link carries its days and says when it is sample data", () => {
	const taste: Taste = {
		period: "last-month",
		from: "2026-11-01",
		to: "2026-11-30",
		sample: true,
		artists,
		genres: [],
	};
	assert.deepEqual(decodeTaste(encodeTaste({ ...taste, name: "Lena" })), { ...taste, name: "Lena" });
	// Links from before the days, and days that make no sense: readable, but without days.
	for (const days of [
		{},
		{ f: "2026-02-31", u: "2026-03-01" },
		{ f: "2026-03-02", u: "2026-03-01" },
		{ f: 5, u: "x" },
	]) {
		const old = decodeTaste(code({ p: "last-month", ...days }));
		assert.equal(old?.artists.length, 1);
		assert.deepEqual([old?.from, old?.to], [undefined, undefined]);
	}
});

test("compare: a period is called the same only while its days are", () => {
	const dec = at(2026, 12, 22, 10);
	const jan = at(2027, 1, 5, 10);
	const label = (id: PeriodId, made: number, read: number) => spanLabel(span(id, made), read, "monday");
	assert.deepEqual(span("last-month", dec), { period: "last-month", from: "2026-11-01", to: "2026-11-30" });
	assert.deepEqual(label("last-month", dec, dec), { text: t("Last month"), known: true });
	// In January "last month" is December, so the link's November is named by its dates.
	assert.match(label("last-month", dec, jan).text, /^November.2026$/);
	assert.equal(sharedDays(span("last-month", dec), span("last-month", jan)), 0);
	assert.notEqual(label("this-year", dec, jan).text, t("This year"));
	assert.notEqual(label("today", dec, at(2026, 12, 23, 10)).text, t("Today"));
	// A link from yesterday still means the same six months.
	assert.equal(label("last-6-months", dec, at(2026, 12, 23, 10)).text, t("Last 6 months"));
	assert.equal(label("all-time", dec, dec).text, t("All time"));
	assert.notEqual(label("all-time", dec, jan).text, t("All time"));
	// An old link names a period, but not which one.
	assert.deepEqual(spanLabel({ period: "last-month" }, jan, "monday"), { text: t("Last month"), known: false });
	assert.equal(sharedDays({ period: "last-month" }, span("last-month", jan)), undefined);
});

test("compare: shared days, counted by hand", () => {
	const d = (from: string, to: string) => ({ period: "this-month" as const, from, to });
	// 1 to 3 March inside 1 to 22 March; across the change to summer time; next to each other.
	assert.equal(sharedDays(d("2026-03-01", "2026-03-03"), d("2026-03-01", "2026-03-22")), 3 / 22);
	assert.equal(sharedDays(d("2026-03-28", "2026-03-31"), d("2026-03-30", "2026-04-02")), 2 / 6);
	assert.equal(sharedDays(d("2026-03-01", "2026-03-31"), d("2026-04-01", "2026-04-30")), 0);
	// An export that ends on the 5th covers five days of the month, not all of it.
	assert.equal(spanOf(periodWindow("this-month", at(2026, 12, 22)), at(2026, 12, 5, 9)).to, "2026-12-05");
});

test("compare: a saved copy from last month keeps its own days", () => {
	const jan = at(2027, 1, 5, 10);
	const last = periodWindow("last-month", jan);
	assert.equal(spanOfList(last, at(2026, 12, 22), "monday").from, "2026-11-01");
	assert.equal(spanOfList(last, jan, "monday").from, "2026-12-01");
	assert.deepEqual(spanOfList(periodWindow("this-year", jan), at(2026, 12, 22), "monday"), {
		period: "this-year",
		from: "2026-01-01",
		to: "2026-12-22",
	});
});

test("compare: the window for a link's days starts and ends at local midnight", () => {
	const w = windowOfDays({ period: "this-month", from: "2026-03-01", to: "2026-03-31" });
	assert.deepEqual([w?.start, w?.end], [at(2026, 3, 1), at(2026, 4, 1)]);
	assert.equal(windowOfDays({ period: "all-time", to: "2026-03-31" }), undefined);
});

test("compare: you against you, what can be chosen", () => {
	const now = at(2026, 12, 22, 10);
	const o = sideOptions(["this-month", "last-month", "this-year", "all-time"], { first: at(2024, 8, 20) }, now);
	assert.deepEqual(o.years, ["y2025", "y2024"]);
	// October 2026 and back 24 months from now; the first play is older.
	assert.deepEqual([o.months[0], o.months.at(-1), o.months.length], ["m2026-10", "m2024-12", 23]);
	assert.deepEqual(sideOptions(["this-year"], { first: at(2026, 9, 20) }, now).months, ["m2026-10", "m2026-09"]);
	assert.deepEqual(firstSides(o), ["this-year", "y2025"]);
	assert.deepEqual(firstSides(sideOptions(["this-month", "last-month"], {}, now)), ["this-month", "last-month"]);
	const feb = sideWindow("m2024-02", now, "monday");
	assert.deepEqual([feb?.start, feb?.end], [at(2024, 2, 1), at(2024, 3, 1)]);
	const year = sideWindow("y2025", now, "monday");
	assert.deepEqual([year?.start, year?.end], [at(2025, 1, 1), at(2026, 1, 1)]);
	assert.equal(sideWindow("m2024-13", now, "monday"), null);
	assert.equal(sideLabel("m2024-03"), LANG === "de" ? "März 2024" : "March 2024");
});

test("compare: what this browser remembers", () => {
	assert.deepEqual(readPartner(listenBrainzPartner("Mo B")), { kind: "listenbrainz", name: "Mo B" });
	assert.deepEqual(readPartner(ownPartner("this-year", "y2025")), { kind: "me", a: "this-year", b: "y2025" });
	assert.equal(readPartner(code({ p: "today" }))?.kind, "link");
	for (const bad of [
		"lb:",
		"me:",
		"me:today",
		"me:today~today",
		"me:today~x",
		"me:2025-01-01..2025-12-31~y2025",
		"%%%",
		"",
	])
		assert.equal(readPartner(bad), null);
});

test("compare: a source that only knows the order", () => {
	const names = Array.from({ length: 50 }, (_, i) => `Artist ${i}`);
	const taste = (count: (i: number) => number, more: Partial<Taste> = {}): Taste => ({
		period: "this-year",
		artists: names.map((n, i) => [n, count(i)]),
		genres: [],
		...more,
	});
	const plays = taste((i) => Math.round(1000 / (i + 1)));
	const order = taste(rankWeight, { ranks: true });
	// The same list in the same order is the same taste, whoever holds the plays.
	for (const [a, b] of [
		[plays, order],
		[order, plays],
		[order, order],
	]) {
		const r = compareTastes(a, b);
		assert.deepEqual([matchPercent(r.match), r.byRank], [100, true]);
	}
	assert.equal(compareTastes(plays, plays).byRank, false);
	// By hand: A, B against B, C. Weights 50 and 49 of 99; only B is shared, 49/99 and 50/99.
	const two = (a: string, b: string, more: Partial<Taste> = {}): Taste => ({
		period: "this-year",
		artists: [
			[a, 900],
			[b, 1],
		],
		genres: [],
		...more,
	});
	assert.ok(Math.abs(compareTastes(two("A", "B", { ranks: true }), two("B", "C")).match - 49 / 99) < 1e-12);
	// The link says so. One from before it could is known by its 50, 49, 48 ...
	assert.equal(decodeTaste(encodeTaste(order))?.ranks, true);
	assert.equal(decodeTaste(encodeTaste(taste(rankWeight)))?.ranks, true);
	assert.equal(decodeTaste(encodeTaste(plays))?.ranks, undefined);
	assert.equal(decodeTaste(code({ p: "today", a: [["Björk", 50]] }))?.ranks, undefined);
});

test("compare: marks that make another letter make another name", () => {
	for (const [a, b] of [
		["ハ", "パ"],
		["カ", "ガ"],
		["हिना", "हना"],
		["หมี", "หมา"],
	])
		assert.notEqual(normName(a), normName(b), `${a} ${b}`);
	for (const [a, b] of [
		["Beyoncé", "beyonce"],
		["The xx", "XX"],
		["Simon & Garfunkel", "simon and garfunkel"],
		["ﾊﾟﾌｭｰﾑ", "パフューム"],
		["I ♥\ufe0f U", "I ♥ U"],
		["방탄소년단", "방탄소년단".normalize("NFD")],
	])
		assert.equal(normName(a), normName(b), `${a} ${b}`);
	assert.equal(normName("!!!"), "!!!");
});

test("compare: the same days are one choice, whatever they are called", () => {
	const now = at(2026, 12, 22, 10);
	const same = (a: string, b: string, data = {}) => sameSide(a, b, now, "monday", data);
	assert.equal(same("2025-01-01..2025-12-31", "y2025"), true);
	assert.equal(same("2026-10-01..2026-10-31", "m2026-10"), true);
	assert.equal(same("2026-11-01..2026-11-30", "last-month"), true);
	assert.equal(same("2025-01-01..2025-12-30", "y2025"), false);
	assert.equal(same("this-year", "all-time"), false);
	// All plays are from this year.
	assert.equal(same("this-year", "all-time", { first: at(2026, 3, 1) }), true);
	assert.equal(same("this-month", "this-year", { first: at(2026, 3, 1) }), false);
	// Two spans without any play are still two.
	assert.equal(same("y2020", "y2021", { first: at(2026, 3, 1) }), false);
});

test("compare: nothing empty is offered when the data ended a while ago", () => {
	const all: PeriodId[] = ["today", "this-week", "this-month", "last-month", "last-6-months", "this-year", "all-time"];
	// An export up to 21 December, opened in January.
	const jan = at(2027, 1, 5, 10);
	const o = sideOptions(all, { first: at(2024, 1, 3), until: at(2026, 12, 21, 20) }, jan);
	assert.deepEqual(o.periods, ["last-month", "last-6-months", "all-time"]);
	assert.deepEqual(o.years, ["y2026", "y2025", "y2024"]);
	assert.equal(o.months[0], "m2026-11");
	assert.deepEqual(firstSides(o), ["y2026", "y2025"]);
	// One that ends in September 2025, in December 2026.
	const dec = at(2026, 12, 22, 10);
	const old = sideOptions(all, { first: at(2025, 2, 3), until: at(2025, 9, 29) }, dec);
	assert.deepEqual([old.periods, old.years], [["all-time"], ["y2025"]]);
	assert.deepEqual([old.months[0], old.months.at(-1), old.months.length], ["m2025-09", "m2025-02", 8]);
	assert.deepEqual(firstSides(old), ["m2025-09", "m2025-08"]);
	// Started this month: last month is empty. All from today: there are no two to compare.
	const fresh = sideOptions(all, { first: at(2026, 12, 3) }, dec);
	assert.ok(!fresh.periods.includes("last-month"));
	assert.deepEqual(firstSides(fresh), ["this-week", "all-time"]);
	assert.equal(firstSides(sideOptions(all, { first: at(2026, 12, 22, 8) }, dec)), undefined);
});
