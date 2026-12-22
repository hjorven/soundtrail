/**
 * How periods, dates and times of day are written (src/web/ui/period-words.ts, src/shared/i18n/dates.ts,
 * src/app/format.ts). The expected texts are written out here by hand, for both languages.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { formatClock, formatHour } from "../src/app/format";
import {
	dateRange,
	longDate,
	monthMark,
	monthName,
	monthRange,
	monthYear,
	shortDate,
	weekdayName,
} from "../src/shared/i18n/dates";
import { LANG, t } from "../src/shared/i18n/i18n";
import { freePeriod, PERIOD_IDS, periodLabel } from "../src/shared/providers/periods";
import { monthsText, periodInside, periodQuoted, periodWhen } from "../src/web/ui/period-words";
import { asOf } from "../src/web/ui/status-line";

const de = LANG === "de";
/** Which kind of space it is doesn't matter here. */
const plain = (text: string) => text.replace(/\s/g, " ");
const day = (y: number, m: number, d: number, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();
const free = (a: number, b: number) => freePeriod(a, b);

test("every fixed period at every place in a sentence", () => {
	const said = PERIOD_IDS.map((id) => {
		const label = periodLabel(id);
		return [label, periodInside(label), periodQuoted(label), periodWhen(id)].map(plain);
	});
	assert.deepEqual(
		said,
		de
			? [
					["Heute", "heute", "„Heute“", "heute"],
					["Diese Woche", "diese Woche", "„Diese Woche“", "in dieser Woche"],
					["Dieser Monat", "dieser Monat", "„Dieser Monat“", "in diesem Monat"],
					["Letzter Monat", "letzter Monat", "„Letzter Monat“", "im letzten Monat"],
					["Letzte 4 Wochen", "letzte 4 Wochen", "„Letzte 4 Wochen“", "in den letzten 4 Wochen"],
					["Letzte 6 Monate", "letzte 6 Monate", "„Letzte 6 Monate“", "in den letzten 6 Monaten"],
					["Dieses Jahr", "dieses Jahr", "„Dieses Jahr“", "in diesem Jahr"],
					["Gesamte Zeit", "gesamte Zeit", "„Gesamte Zeit“", "insgesamt"],
				]
			: [
					["Today", "today", "today", "today"],
					["This week", "this week", "this week", "this week"],
					["This month", "this month", "this month", "this month"],
					["Last month", "last month", "last month", "last month"],
					["Last 4 weeks", "last 4 weeks", "last 4 weeks", "in the last 4 weeks"],
					["Last 6 months", "last 6 months", "last 6 months", "in the last 6 months"],
					["This year", "this year", "this year", "this year"],
					["All time", "all time", "all time", "overall"],
				],
	);
});

test("picked days are dates everywhere: no quotes, and months keep their capital", () => {
	const cases = [
		[free(day(2024, 9, 1), day(2024, 9, 3)), "Sep 1 to 3, 2024", "from ", "1. bis 3. Sept. 2024", "vom "],
		[free(day(2024, 9, 7), day(2024, 9, 7)), "Sep 7, 2024", "on ", "7. Sept. 2024", "am "],
		[free(day(2024, 9, 1), day(2024, 9, 30)), "September 2024", "in ", "September 2024", "im "],
		[free(day(2024, 1, 1), day(2024, 12, 31)), "2024", "in ", "2024", "im Jahr "],
	] as const;
	for (const [id, en, enWhen, german, deWhen] of cases) {
		const label = periodLabel(id);
		const text = de ? german : en;
		assert.equal(plain(label), text);
		assert.equal(plain(periodInside(label)), text);
		assert.equal(plain(periodQuoted(label)), text);
		assert.equal(plain(periodWhen(id)), (de ? deWhen : enWhen) + text);
	}
});

test("a month has one short form, with a day, with a year and alone", () => {
	for (let m = 1; m <= 12; m++) {
		const at = day(2026, m, 7);
		const name = monthName(at);
		for (const text of [
			shortDate(at),
			shortDate(at, { year: "never" }),
			shortDate(at, { weekday: "short" }),
			monthYear(at),
			monthMark(at),
		])
			assert.ok(text.split(/[\s,]+/).includes(name), `${name} in ${text}`);
	}
	assert.equal(monthName(day(2026, 9, 7)), de ? "Sept." : "Sep");
	assert.equal(monthName(day(2026, 3, 7), "long"), de ? "März" : "March");
});

test("dates, long and short, with and without the year", () => {
	const at = day(2024, 9, 7);
	const now = new Date();
	assert.equal(shortDate(at), de ? "7. Sept. 2024" : "Sep 7, 2024");
	assert.equal(longDate(at), de ? "7. September 2024" : "September 7, 2024");
	assert.equal(longDate(at, { year: "never" }), de ? "7. September" : "September 7");
	assert.equal(longDate(at, { year: "other" }), longDate(at));
	assert.equal(longDate(now, { year: "other" }), longDate(now, { year: "never" }));
	assert.equal(longDate(at, { weekday: "long" }), de ? "Samstag, 7. September 2024" : "Saturday, September 7, 2024");
	assert.equal(weekdayName(at), de ? "Samstag" : "Saturday");
});

test("ranges use a word, never a dash", () => {
	const [a, b, c] = [day(2024, 7, 7), day(2024, 9, 9), day(2025, 1, 2)];
	assert.equal(plain(dateRange(a, b)), de ? "7. Juli bis 9. Sept. 2024" : "Jul 7 to Sep 9, 2024");
	assert.equal(plain(monthRange(a, b)), de ? "Juli bis Sept. 2024" : "Jul to Sep 2024");
	assert.equal(plain(monthRange(a, c)), de ? "Juli 2024 bis Jan. 2025" : "Jul 2024 to Jan 2025");
	assert.equal(plain(monthRange(a, a)), de ? "Juli 2024" : "Jul 2024");
	assert.equal(plain(monthsText(a, b)), de ? "Juli 2024 bis September 2024" : "July 2024 to September 2024");
	assert.equal(plain(monthsText(a, a)), de ? "Juli 2024" : "July 2024");
});

test("times of day: two digits in the 24-hour clock, am and pm written as for a whole hour", () => {
	const times = [
		[0, 5, "00:05", "12:05 am"],
		[9, 26, "09:26", "9:26 am"],
		[12, 0, "12:00", "12:00 pm"],
		[23, 59, "23:59", "11:59 pm"],
	] as const;
	for (const [h, min, full, half] of times) {
		const at = day(2024, 9, 7, h, min, 3);
		assert.equal(formatClock(at, true), full);
		assert.equal(plain(formatClock(at, false)), de ? full : half);
		assert.equal(plain(formatClock(at, false, true)), de ? `${full}:03` : half.replace(" ", ":03 "));
	}
	assert.equal(formatHour(9, false), de ? "09:00" : "9 am");
	assert.equal(formatHour(9, true), "09:00");
});

test("the status line writes the same time, after the day when it isn't today", () => {
	const now = day(2026, 12, 22, 15);
	const said = [day(2026, 12, 22, 9, 26), day(2026, 12, 21, 9, 26), day(2026, 12, 4, 9, 26), day(2025, 12, 4, 9, 26)];
	assert.deepEqual(
		said.map((at) => plain(asOf(at, false, now))),
		de
			? ["09:26", "gestern, 09:26", "4. Dezember, 09:26", "4. Dezember 2025, 09:26"]
			: ["9:26 am", "yesterday, 9:26 am", "December 4, 9:26 am", "December 4, 2025, 9:26 am"],
	);
});

test("German sentences say Uhr after a time of day", { skip: !de }, () => {
	for (const text of [
		t("Busiest at {hour}", { hour: "09:00" }),
		t("Busiest around {hour}", { hour: "09:00" }),
		t("You play it most around {hour}.", { hour: "09:00" }),
		t("{what}, mostly around {hour}", { what: "Plays", hour: "09:00" }),
		t("Next try at {time}.", { time: "09:00" }),
		t("As of {time}.", { time: "09:00" }),
	])
		assert.match(text, /09:00 Uhr\.?$/);
});

test("the web app formats dates in dates.ts only", () => {
	const root = "src/web/ui";
	const own = readdirSync(root, { recursive: true, encoding: "utf8" })
		.filter((f) => /\.tsx?$/.test(f))
		.filter((f) =>
			/toLocaleTimeString|Intl\.DateTimeFormat|toLocaleDateString\(/.test(readFileSync(join(root, f), "utf8")),
		);
	// One letter per month, and the numbers-only date of a till receipt: written nowhere else.
	assert.deepEqual(own.sort(), [join("share", "view.tsx"), "year-lanes.tsx"]);
});
