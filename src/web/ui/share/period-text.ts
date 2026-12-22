/**
 * The period on a share card, as real dates. A picture is looked at long after it was made, when
 * "This year" no longer says which one.
 */
import { LOCALE, t } from "../../../shared/i18n/i18n";
import { type PeriodWindow, periodLabel, spanText } from "../../../shared/providers/periods";
import type { Summary } from "../../../shared/providers/types";

const month = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric" });

/** Each date stays in one piece when the line breaks. */
const solid = (text: string) => text.replace(/\s+/g, "\u00a0");

/**
 * "Jan 1 to Dec 22, 2026", "November 2026", "2025", "Since March 2021". Data that ends before the
 * period does (an older export) ends the dates too. All time without a known start keeps its label.
 */
export function periodText(w: PeriodWindow, s?: Pick<Summary, "firstPlayAt" | "dataUntil">): string {
	const until = s?.dataUntil;
	const allTime = w.id === "all-time";
	const start = allTime ? s?.firstPlayAt : w.start;
	if (start === undefined) return periodLabel(w.id);
	if (allTime && until === undefined) return t("Since {month}", { month: solid(month.format(start)) });
	const last = until !== undefined && until >= start && until < w.end ? until : w.end - 1;
	if (allTime) {
		const [from, to] = [month.format(start), month.format(last)];
		return from === to ? solid(from) : t("{from} to {to}", { from: solid(from), to: solid(to) });
	}
	return spanText(start, last);
}

/** The period inside a sentence or brackets: "(since March 2021)", but "(Jan 1 to Dec 22, 2026)". */
export function periodInside(text: string): string {
	const date = /\d/.test(text) && !text.startsWith(t("Since {month}", { month: "" }).trim());
	return date ? text : text.charAt(0).toLocaleLowerCase(LOCALE) + text.slice(1);
}
