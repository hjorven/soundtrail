/** What a page says about numbers, times and periods, in every language: run.mjs runs this file in all of them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatClock, formatDelta, formatHour, formatPercent } from "../src/app/format";
import { dateRange, longDate, monthYear } from "../src/shared/i18n/dates";
import { LANG, t, tn } from "../src/shared/i18n/i18n";
import { periodLabel } from "../src/shared/providers/periods";
import { periodInside, periodQuoted, periodWhen } from "../src/web/ui/period-words";

const plain = (s: string | undefined) => s?.replace(/\u00a0|\u202f/g, " ");
/** The text of the language this run is in. */
const here = (texts: Record<typeof LANG, string>) => texts[LANG];
const plays = (n: number, text = String(n)) => plain(tn(n, "{n} play", "{n} plays", text));

test("one play and many", () => {
	const two = { de: "2 Plays", en: "2 plays", es: "2 escuchas", fr: "2 écoutes" };
	const five = { it: "5 ascolti", nl: "5 plays", pl: "5 odtworzeń", pt: "5 plays" };
	assert.equal(plays(2), here({ ...two, it: "2 ascolti", nl: "2 plays", pl: "2 odtworzenia", pt: "2 plays" }));
	assert.equal(plays(5), here({ ...five, de: "5 Plays", en: "5 plays", es: "5 escuchas", fr: "5 écoutes" }));
	assert.notEqual(plays(1), plays(2)?.replace("2", "1"));
});

test("Polish forms follow the finished number", { skip: LANG !== "pl" }, () => {
	assert.equal(plays(22), "22 odtworzenia");
	assert.equal(plays(12), "12 odtworzeń");
	assert.equal(plays(12_344, "12\u00a0344"), "12 344 odtworzenia");
	assert.equal(plays(12_345, "12\u00a0345"), "12 345 odtworzeń");
	assert.equal(
		plain(tn(2.5, "{n} play per song in 4 weeks", "{n} plays per song in 4 weeks", "2,5")),
		"2,5 odtworzenia na utwór w 4 tygodnie",
	);
	assert.equal(tn(3, "play", "plays", "3"), "odtworzenia");
});

test("no text is left with a hole in it", () => {
	for (const s of [plays(3), periodWhen("2026-03-01..2026-03-22"), formatDelta(9e6, 5e6, "this-week")?.text])
		assert.doesNotMatch(s ?? "{", /[{}|]/);
});

test("times of day: am and pm only where people read them", () => {
	const half = LANG === "en" || LANG === "es";
	assert.equal(formatHour(18, false), half ? "6 pm" : "18:00");
	assert.equal(plain(formatClock(new Date(2026, 2, 1, 21, 5), false)), half ? "9:05 pm" : "21:05");
	assert.equal(formatHour(9, true), "09:00");
});

test("percent", () => {
	const spaced = ["de", "es", "fr"].includes(LANG);
	assert.equal(formatPercent(0.12), spaced ? "12\u00a0%" : "12%");
});

test("a stretch of days, a month and a year", () => {
	const range = plain(dateRange(new Date(2026, 2, 1), new Date(2026, 4, 22)));
	const ranges = { de: "1. März bis 22. Mai 2026", en: "Mar 1 to May 22, 2026", es: "1 mar – 22 may 2026" };
	const more = { fr: "1 mars – 22 mai 2026", nl: "1 mrt t/m 22 mei 2026", pl: "1 mar – 22 maj 2026" };
	assert.equal(range, here({ ...ranges, ...more, it: "01 mar – 22 mag 2026", pt: "1 de mar. – 22 de mai. de 2026" }));
	const month = plain(periodWhen("2026-03-01..2026-03-31"));
	assert.ok(month?.includes(plain(monthYear(new Date(2026, 2, 1), "long")) ?? "?"), month);
	assert.match(longDate(new Date(2026, 2, 5)), /5.*2026|2026.*5/);
	assert.match(periodWhen("2026-01-01..2026-12-31"), /2026/);
});

test("the name of a period inside a sentence", () => {
	const label = periodLabel("this-week");
	const quoted = {
		de: "„Diese Woche“",
		en: "this week",
		es: "«Esta semana»",
		fr: "« Cette semaine »",
		it: "«Questa settimana»",
	};
	assert.equal(
		plain(periodQuoted(label)),
		here({ ...quoted, nl: "‘Deze week’", pl: "„Ten tydzień”", pt: "“Esta semana”" }),
	);
	const since = t("Since {month}", { month: "x 2021" });
	assert.equal(periodInside(since).charAt(0), since.charAt(0).toLowerCase());
});
