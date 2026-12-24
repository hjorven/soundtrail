/** Display formatting. Plain functions, locale-aware through Intl. */
import { IS_WEB } from "../shared/constants/env";
import { weekdayName } from "../shared/i18n/dates";
import { LANG, LOCALE, t } from "../shared/i18n/i18n";
import { endsMidDay, freeDays, isOver, type PeriodWindow, windowDays } from "../shared/providers/periods";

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

/** Two digits in the 24-hour clock ("09:26"), as few as possible in the other ("9:26 am"). */
const two = (n: number) => String(n).padStart(2, "0");
// German has no am/pm: the 24-hour clock is the only natural reading there.
const counts24 = (use24h: boolean) => use24h || LANG === "de";
const half = (hour: number) => (hour < 12 ? "am" : "pm");

/** A whole hour: "09:00", "9 am". */
export function formatHour(hour: number, use24h: boolean): string {
	return counts24(use24h) ? `${two(hour)}:00` : `${hour % 12 || 12} ${half(hour)}`;
}

/** The time of day of one moment: "09:26", "9:26 am"; to the second "09:26:03". */
export function formatClock(at: number | Date, use24h: boolean, seconds = false): string {
	const d = new Date(at);
	const h = d.getHours();
	const rest = `:${two(d.getMinutes())}${seconds ? `:${two(d.getSeconds())}` : ""}`;
	return counts24(use24h) ? two(h) + rest : `${h % 12 || 12}${rest}\u00a0${half(h)}`;
}

// Monday first. 1 January 2024 was a Monday.
const weekdays = (weekday: "short" | "long") =>
	Array.from({ length: 7 }, (_, i) => weekdayName(new Date(2024, 0, 1 + i), weekday));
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
const PREVIOUS_LABEL: Record<string, string> = {
	today: t("this time yesterday"),
	"this-week": t("this point last week"),
	"this-month": t("this point last month"),
	"last-month": t("the month before"),
	"last-4-weeks": t("the 4 weeks before, up to this time of day"),
	"last-6-months": t("the 6 months before"),
	"this-year": t("this point last year"),
	part: t("the matching days before"),
	"part-today": t("the same part of yesterday"),
	"part-day": t("the same part of the day before"),
	day: t("the day before"),
	"day-so-far": t("the day before, up to this time of day"),
};

/** Instead of a comparison, when nothing was played back then. */
const NOTHING_BEFORE: Record<string, string> = {
	today: t("nothing by this time yesterday"),
	"this-week": t("nothing by this point last week"),
	"this-month": t("nothing by this point last month"),
	"last-month": t("nothing the month before"),
	"last-4-weeks": t("nothing in the 4 weeks before, up to this time of day"),
	"last-6-months": t("nothing in the 6 months before"),
	"this-year": t("nothing by this point last year"),
	part: t("nothing on the matching days before"),
	"part-today": t("nothing in the same part of yesterday"),
	"part-day": t("nothing in the same part of the day before"),
	day: t("nothing the day before"),
	"day-so-far": t("nothing the day before, up to this time of day"),
};

/** A free period of several days carries their number in its key: "days-7", "days-7-so-far". */
const FREE_KEY = /^days-(\d+)(-so-far)?$/;

function previousLabel(key: string): string | undefined {
	const free = FREE_KEY.exec(key);
	if (!free) return PREVIOUS_LABEL[key];
	const n = formatNumber(Number(free[1]));
	return free[2] ? t("the {n} days before, up to this time of day", { n }) : t("the {n} days before", { n });
}

function nothingBefore(key: string): string {
	const free = FREE_KEY.exec(key);
	if (!free) return NOTHING_BEFORE[key];
	const n = formatNumber(Number(free[1]));
	return free[2]
		? t("nothing in the {n} days before, up to this time of day", { n })
		: t("nothing in the {n} days before", { n });
}

/** An imported history that ends this little before a period does reaches as good as to its end. */
const NEARLY_NOW = 3_600_000;

/** Whether the data ends clearly before `end`, so "this time yesterday" would name another time than the one counted to. */
export const endsBefore = (lastEntryAt: number | undefined, end: number): lastEntryAt is number =>
	lastEntryAt !== undefined && end - lastEntryAt > NEARLY_NOW;

/**
 * How the comparison of a period is named. When the data ends inside a period with a
 * fixed length, only that part is compared, so it can't be called "the 4 weeks before".
 * Days that were still running at `now` are compared up to the same time of day, and that is said.
 * `lastEntryAt`: as in Summary, for data that ends on the period's last day or the one before.
 */
export function comparisonId(periodId: string, dataUntil?: number, now = Date.now(), lastEntryAt?: number): string {
	const days = freeDays(periodId);
	if (dataUntil === undefined && endsBefore(lastEntryAt, now)) {
		if (periodId === "today") return "part-today";
		return days && days.first.getTime() === days.last.getTime() ? "part-day" : "part";
	}
	if (dataUntil !== undefined && (days || periodId.startsWith("last-"))) return "part";
	if (!days) return periodId;
	// A link can name days that are still to come: only those until now are counted, and compared.
	const start = days.first.getTime();
	const n = windowDays({ id: "today", start, end: Math.max(start + 1, Math.min(days.last.getTime() + 1, now)) });
	return (n === 1 ? "day" : `days-${n}`) + (isOver(periodId, now) ? "" : "-so-far");
}

/**
 * Where the ranks before come from, as part of a sentence: "in the period before". A period that is
 * still running is compared up to the same point: November up to the 22nd, not all of it.
 */
export function periodBefore(w: PeriodWindow, dataUntil?: number, lastEntryAt?: number): string {
	if (dataUntil !== undefined || endsBefore(lastEntryAt, w.end)) return t("on the matching days before");
	return w.previous && endsMidDay(w.previous)
		? t("in the period before, up to the same point")
		: t("in the period before");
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
	const than = previousLabel(periodId);
	if (previous === undefined || !than) return null;
	if (previous <= 0) return current > 0 ? { text: nothingBefore(periodId), up: true, flat: true } : null;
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
