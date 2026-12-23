import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { PeriodWindow } from "../src/shared/providers/periods";
import type { Buckets, Summary, TopArtist, TopTrack } from "../src/shared/providers/types";
import { hoursCut, noStyle, type StyleInput } from "../src/web/ui/insights";
import { amount, receiptItems } from "../src/web/ui/share/amount";
import { describe } from "../src/web/ui/share/card";
import { glanceOf } from "../src/web/ui/share/card-glance";
import { busiestHour, skipPercent } from "../src/web/ui/winner";

const de = LANG === "de";
const plain = (x?: string | null) => x?.replace(/\u00a0/g, " ");
const HOUR = 3_600_000;

/** Plays per hour, everything else 0. */
function hours(at: Record<number, number>, more: Partial<Buckets> = {}): Buckets {
	const counts = Array.from({ length: 24 }, (_, h) => at[h] ?? 0);
	return { counts, durationMs: counts.map(() => 0), ...more };
}

test("the busiest hour is named only when it holds for the whole period", () => {
	assert.equal(busiestHour(hours({ 9: 20, 21: 80 })), 21);
	// The newest 3,000 of 8,000 plays, or hours that may be one off.
	const coverage = { since: 0, plays: 3000, total: 8000 };
	assert.equal(busiestHour(hours({ 9: 2990, 21: 10 }, { partial: true, coverage })), -1);
	assert.equal(busiestHour(hours({ 9: 20, 21: 80 }, { approx: true })), -1);
	// Everything loaded is said with `partial: false`.
	assert.equal(busiestHour(hours({ 21: 80 }, { partial: false })), 21);
	// A tie, a single play, nothing.
	assert.equal(busiestHour(hours({ 1: 30, 5: 30, 9: 30 })), -1);
	assert.equal(busiestHour(hours({ 5: 1 })), -1);
	assert.equal(busiestHour(hours({})), -1);
	assert.equal(busiestHour(undefined), -1);
});

test("at a glance leaves the hour out where there is none to name", () => {
	const artists: TopArtist[] = [{ rank: 1, uri: "", name: "Queen", count: 465, durationMs: 68 * HOUR }];
	const tracks = [{ rank: 1, name: "a", artistName: "Queen" }] as TopTrack[];
	const s: Summary = { plays: 8000, windowDays: 356 };
	const label = (h: Buckets, sum = s) => glanceOf(sum, artists, tracks, h, true, "streams")?.bigLabel;
	const only = de ? "Plays" : "plays";
	assert.equal(label(hours({ 21: 80 })), de ? "Plays, am meisten um 21:00 Uhr" : "plays, mostly around 21:00");
	assert.equal(label(hours({ 9: 3000 }, { partial: true })), only);
	assert.equal(label(hours({ 9: 3000 }, { approx: true })), only);
	assert.equal(label(hours({ 1: 30, 9: 30 })), only);
	// One play without a length: "1 play", not "1 plays".
	assert.equal(label(hours({ 5: 1 }), { plays: 1, windowDays: 356 }), de ? "Play" : "play");
	// The artist shows what the list is ranked by.
	const value = (rank: "streams" | "minutes") =>
		plain(glanceOf(s, artists, tracks, undefined, true, rank)?.artist.value);
	assert.equal(value("streams"), de ? "465 Plays" : "465 plays");
	assert.equal(value("minutes"), de ? "2 Tage 20 Std." : "2 days 20 hr");
});

test("cards show the measure the list is ranked by", () => {
	const x = { count: 1, durationMs: 90 * 60_000 };
	assert.equal(plain(amount(x, "streams")), de ? "1 Play" : "1 play");
	assert.equal(plain(amount(x, "minutes")), de ? "1 Std. 30 Min." : "1 hr 30 min");
	// Last.fm knows no lengths and stays ranked by plays.
	assert.equal(plain(amount({ count: 12 }, "minutes")), de ? "12 Plays" : "12 plays");
	assert.equal(amount({}, "minutes"), undefined);
});

test("the receipt's column is time when it is ranked by time, also in words", () => {
	const track = (name: string, count: number, h?: number) =>
		({ name, artistName: "X", count, durationMs: h && h * HOUR }) as TopTrack;
	const tracks = [track("Long", 47, 18), track("Short", 60, 9.8)];
	const words = (rank: "streams" | "minutes", of = tracks) =>
		plain(
			describe({
				title: "T",
				kicker: "2025",
				footer: "F",
				receipt: { ...receiptItems(of, rank), totals: [], stamp: "" },
			}),
		);
	assert.equal(words("streams"), "T, 2025. 1. Long, X, Plays: 47. 2. Short, X, Plays: 60. F");
	assert.equal(
		words("minutes"),
		de
			? "T, 2025. 1. Long, X, Zeit: 18 Std. 2. Short, X, Zeit: 9,8 Std. F"
			: "T, 2025. 1. Long, X, Time: 18 hr. 2. Short, X, Time: 9.8 hr. F",
	);
	// One length missing: the whole column stays with plays.
	const mixed = [track("Long", 47, 18), track("Short", 60)];
	assert.equal(words("minutes", mixed), "T, 2025. 1. Long, X, Plays: 47. 2. Short, X, Plays: 60. F");
});

test("skips never reach 100% next to a play that counted", () => {
	// 1 play, 499 skips: 99.8%.
	assert.equal(skipPercent(499 / 500, 1), 99);
	assert.equal(skipPercent(1, 0), 100);
	assert.equal(skipPercent(0.174, 50), 17);
});

test("no style because hours are missing: the advice is a period that fits", () => {
	const at = (d: number, h = 0) => new Date(2026, 10, d, h).getTime();
	// November, 8,000 plays; loaded back to the 13th, 15:00. Whole days: the 14th to the 30th.
	const end = new Date(2026, 11, 1).getTime();
	const input = (since: number, more: Partial<StyleInput> = {}): StyleInput => ({
		summary: { plays: 8000, windowDays: 30 },
		top: undefined,
		genreCount: undefined,
		habits: undefined,
		hourly: hours({ 9: 3000 }, { partial: true, coverage: { since, plays: 3000, total: 8000 } }),
		...more,
	});
	const win: PeriodWindow = { id: "last-month", start: at(1), end };
	const cut = hoursCut(input(at(13, 15)), end);
	assert.deepEqual(cut, { plays: 3000, days: 17 });
	const text = plain(noStyle(input(at(13, 15)), win, "Last.fm")) ?? "";
	assert.match(text, de ? /höchstens 17 Tage\.$/ : /17 days at most\.$/);
	assert.match(text, de ? /Von Last\.fm .* 3\.000 / : /From Last\.fm, .* 3,000 /);
	// Four whole days: a shorter period has too few days for a style, so none is suggested.
	const few = hoursCut(input(at(26, 1)), end);
	assert.deepEqual(few, { plays: 3000, days: 4 });
	assert.doesNotMatch(noStyle(input(at(26, 1)), win, "Last.fm") ?? "", /Pick|Wähl/);
	assert.equal(hoursCut(input(at(30, 9)), end)?.days, 0);
	// Over 10,000 plays ListenBrainz knows the hours only roughly; nothing is cut off, a shorter period still helps.
	const rough = noStyle(input(0, { hourly: hours({ 9: 8000 }, { approx: true }) }), win, "ListenBrainz");
	assert.match(rough ?? "", de ? /ListenBrainz nur ungefähre.*kürzeren/ : /ListenBrainz only gives rough.*shorter/);
	assert.equal(noStyle(input(0, { hourly: hours({ 9: 8000 }) }), win, "Last.fm"), undefined);
	// Too short is said as such, on Share as on Home.
	const short = { summary: { plays: 8000, windowDays: 3 } };
	assert.match(noStyle(input(at(13), short), { ...win, start: at(28) }, "Last.fm") ?? "", de ? /zu kurz/ : /too short/);
	// Hours complete, or a period that is too short anyway: something else is missing.
	assert.equal(hoursCut(input(0, { hourly: hours({ 9: 8000 }) }), end), null);
	assert.equal(hoursCut(input(at(13), { summary: { plays: 8000, windowDays: 3 } }), end), null);
});
