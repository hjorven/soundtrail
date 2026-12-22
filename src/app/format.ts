/** Display formatting. Plain functions, locale-aware through Intl. */
import { IS_WEB } from "../shared/constants/env";
import { LANG, LOCALE, t } from "../shared/i18n/i18n";
import { freeDays } from "../shared/providers/periods";

// The desktop app keeps the system locale; the web app follows its own language setting.
const FORMAT_LOCALE = IS_WEB ? LOCALE : undefined;
const nf = new Intl.NumberFormat(FORMAT_LOCALE);

export const formatNumber = (n: number) => nf.format(Math.round(n));

/** 41_040_000 -> { h: 11, m: 24 } */
export function splitHours(ms: number): { h: number; m: number } {
	const totalMin = Math.round(Math.max(0, ms) / 60_000);
	return { h: Math.floor(totalMin / 60), m: totalMin % 60 };
}

/** Compact listening time: "45 min", "11 h 24 m", "312 h". */
export function formatListening(ms: number): string {
	const { h, m } = splitHours(ms);
	if (h === 0) return `${m} min`;
	if (h >= 100) return `${formatNumber(h)} h`;
	return `${h} h ${m} m`;
}

/** Table cell time: "12.8 h", "45 m". */
export function formatShortTime(ms: number): string {
	const min = ms / 60_000;
	if (min < 60) return `${Math.round(min)} m`;
	return `${(min / 60).toFixed(min < 600 ? 1 : 0)} h`;
}

export function formatHour(hour: number, use24h: boolean): string {
	// German has no am/pm: the 24-hour clock is the only natural reading there.
	if (use24h || LANG === "de") return `${String(hour).padStart(2, "0")}:00`;
	const h = hour % 12 === 0 ? 12 : hour % 12;
	return `${h} ${hour < 12 ? "am" : "pm"}`;
}

// Monday first. 1 January 2024 was a Monday.
const weekdays = (weekday: "short" | "long") =>
	Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(LOCALE, { weekday }));
export const WEEKDAYS_SHORT = weekdays("short");
export const WEEKDAYS_LONG = weekdays("long");

/**
 * Genre names arrive lowercase ("hip-hop", "r&b"). Where one stands as a title (tile, stat,
 * bubble) every word starts with a capital, the same as CSS text-transform: capitalize.
 */
export const genreTitle = (name: string) =>
	name.replace(/(^|[^\p{L}\p{N}'’])(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());

/** A share of a whole: one that is there but rounds to nothing says "under 1%" instead of "0%". */
export function formatShare(fraction: number): string {
	const n = Math.round(fraction * 100);
	return n === 0 && fraction > 0 ? t("under 1%") : t("{n}%", { n });
}

export function formatPercent(fraction: number): string {
	return t("{n}%", { n: Math.round(fraction * 100) });
}

const rtf = new Intl.RelativeTimeFormat(FORMAT_LOCALE, { numeric: "auto", style: "short" });

/** "2 min ago", "3 hr. ago", "yesterday"; a time ahead of the clock reads "just now". */
export function formatAgo(ms: number, now = Date.now()): string {
	const s = Math.min(0, Math.round((ms - now) / 1000));
	const abs = Math.abs(s);
	if (abs < 60) return t("just now");
	if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
	if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
	return rtf.format(Math.round(s / 86_400), "day");
}

/** What the previous window is called in "12% more than ___". Keys: see `comparisonId`. */
export const PREVIOUS_LABEL: Record<string, string> = {
	today: t("this time yesterday"),
	"this-week": t("this point last week"),
	"this-month": t("this point last month"),
	"last-month": t("the month before"),
	"last-4-weeks": t("the 4 weeks before"),
	"last-6-months": t("the 6 months before"),
	"this-year": t("this point last year"),
	part: t("the matching days before"),
	free: t("as many days before"),
	day: t("the day before"),
};

/** Instead of a comparison, when nothing was played back then. */
const NOTHING_BEFORE: Record<string, string> = {
	today: t("nothing by this time yesterday"),
	"this-week": t("nothing by this point last week"),
	"this-month": t("nothing by this point last month"),
	"last-month": t("nothing the month before"),
	"last-4-weeks": t("nothing in the 4 weeks before"),
	"last-6-months": t("nothing in the 6 months before"),
	"this-year": t("nothing by this point last year"),
	part: t("nothing on the matching days before"),
	free: t("nothing in as many days before"),
	day: t("nothing the day before"),
};

/**
 * How the comparison of a period is named. When the data ends inside a period with a
 * fixed length, only that part is compared, so it can't be called "the 4 weeks before".
 */
export function comparisonId(periodId: string, dataUntil?: number): string {
	const days = freeDays(periodId);
	if (dataUntil !== undefined && (days || periodId.startsWith("last-"))) return "part";
	if (!days) return periodId;
	return days.first.getTime() === days.last.getTime() ? "day" : "free";
}

/** Less than this before is too little for a comparison: listening time in ms, and plays. */
const MIN_TIME = 30 * 60_000;
export const MIN_PLAYS = 10;
/** From three times on, "18 times as much" says more than "1,700% more". */
const TIMES_FROM = 3;

/** Whether a plain "x% more" says something: enough to compare with, and not several times as much. */
export const percentFits = (current: number, previous: number) =>
	previous >= MIN_TIME && current < previous * TIMES_FROM;

/**
 * "12% more than this point last week", or null when there's nothing to compare.
 * `min` is the smallest earlier value worth comparing with (listening time by default).
 */
export function formatDelta(
	current: number,
	previous: number | undefined,
	periodId: string,
	min = MIN_TIME,
): { text: string; up: boolean; flat?: boolean } | null {
	const than = PREVIOUS_LABEL[periodId];
	if (previous === undefined || !than) return null;
	if (previous <= 0) return current > 0 ? { text: NOTHING_BEFORE[periodId], up: true, flat: true } : null;
	if (previous < min) return null;
	const change = (current - previous) / previous;
	if (Math.abs(change) < 0.01) return { text: t("about the same as {than}", { than }), up: true, flat: true };
	if (current >= previous * TIMES_FROM)
		return { text: t("{n} times as much as {than}", { n: formatNumber(current / previous), than }), up: true };
	const p = formatPercent(Math.abs(change));
	return {
		text: change > 0 ? t("{p} more than {than}", { p, than }) : t("{p} less than {than}", { p, than }),
		up: change > 0,
	};
}
