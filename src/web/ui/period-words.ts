/**
 * What a period is called at each place in a text. One function per place, so that a period never
 * has two spellings:
 *
 * - on its own, as a label or at the start: `periodLabel` ("This week", "Diese Woche")
 * - in brackets, after a comma or in a list: `periodInside` ("(this week)", "(diese Woche)")
 * - as the object of a sentence: `periodQuoted` ("Back to this week", "Zurück zu „Diese Woche“")
 * - as the time something happened: `periodWhen` ("None this week.", "Nichts in dieser Woche.")
 * - as real dates, on a picture: `periodText`
 */
import { monthYear, solid } from "../../shared/i18n/dates";
import { LANG, LOCALE, t } from "../../shared/i18n/i18n";
import { LANGUAGES } from "../../shared/i18n/languages";
import {
	type FixedPeriod,
	freeDays,
	type PeriodId,
	type PeriodWindow,
	periodLabel,
	spanText,
} from "../../shared/providers/periods";
import type { Summary } from "../../shared/providers/types";

/** With a year in it the text is a date, whose month keeps its capital. */
const isDate = (text: string) => /\d{4}/.test(text);
const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase(LOCALE) + text.slice(1);

/** "(this week)", "(since March 2021)", but "(Jan 1 to Dec 22, 2026)". */
export function periodInside(text: string): string {
	const since = text.startsWith(t("Since {month}", { month: "" }).trim());
	return isDate(text) && !since ? text : lowerFirst(text);
}

/** "Back to this week". Outside English the label is quoted, because it can't be bent to fit the sentence. */
export function periodQuoted(text: string): string {
	const { quotes } = LANGUAGES[LANG];
	const half = quotes.length / 2;
	return LANG !== "en" && !isDate(text) ? quotes.slice(0, half) + text + quotes.slice(half) : periodInside(text);
}

const WHEN: Record<FixedPeriod, string> = {
	today: t("today"),
	"this-week": t("this week"),
	"this-month": t("this month"),
	"last-month": t("last month"),
	"last-4-weeks": t("in the last 4 weeks"),
	"last-6-months": t("in the last 6 months"),
	"this-year": t("this year"),
	"all-time": t("overall"),
};

/** "this month", "in November 2026", "on Dec 4, 2026", "from Dec 1 to 22, 2026". */
export function periodWhen(id: PeriodId): string {
	const free = freeDays(id);
	if (!free) return WHEN[id as FixedPeriod];
	const text = periodLabel(id);
	if (/^\d{4}$/.test(text)) return t("in {year}", { year: text });
	if (free.first.getTime() === free.last.getTime()) return t("on {date}", { date: text });
	// A whole month is the only stretch without the number of a day.
	return /^\D+\d{4}$/.test(text) ? t("in {month}", { month: text }) : t("from {days}", { days: text });
}

/**
 * The period on a share card, as real dates: "Jan 1 to Dec 22, 2026", "November 2026", "2025",
 * "Since March 2021". A picture is looked at long after it was made, when "This year" no longer
 * says which one. Data that ends before the period does (an older export) ends the dates too. All
 * time without a known start keeps its label.
 */
export function periodText(w: PeriodWindow, s?: Pick<Summary, "firstPlayAt" | "dataUntil">): string {
	const until = s?.dataUntil;
	const allTime = w.id === "all-time";
	const start = allTime ? s?.firstPlayAt : w.start;
	if (start === undefined) return periodLabel(w.id);
	if (allTime && until === undefined) return t("Since {month}", { month: solid(monthYear(start, "long")) });
	const last = until !== undefined && until >= start && until < w.end ? until : w.end - 1;
	return allTime ? monthsText(start, last) : spanText(start, last);
}

/** "March 2021 to December 2026", or one month alone. */
export function monthsText(first: number, last: number): string {
	const [from, to] = [first, last].map((at) => solid(monthYear(at, "long")));
	return from === to ? from : t("{from} to {to}", { from, to });
}
