/**
 * Dates as text, in the language of the page. The one place that decides how a day, a month or a
 * stretch of days is written: short ("Sept 7, 2026") in charts, tables and labels, long
 * ("September 7, 2026") in sentences. Times of day are in src/app/format.ts, the names of the
 * periods in src/web/ui/period-words.ts.
 */
import { LOCALE, t } from "./i18n";

/** Each date stays in one piece when the line breaks. */
export const solid = (text: string) => text.replace(/\s+/g, "\u00a0");

type At = number | Date;
type Length = "short" | "long";
interface More {
	/** Which years are written: "other" leaves out the one that is running. */
	year?: "always" | "other" | "never";
	weekday?: Length;
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** A format is slow to build and quick to use: each one is built once. */
function format(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	const key = JSON.stringify(options);
	let f = formats.get(key);
	if (!f) {
		f = new Intl.DateTimeFormat(LOCALE, options);
		formats.set(key, f);
	}
	return f;
}

function date(month: Length, at: At, { year = "always", weekday }: More): string {
	const numbered = year === "always" || (year === "other" && new Date(at).getFullYear() !== new Date().getFullYear());
	return format({ weekday, day: "numeric", month, year: numbered ? "numeric" : undefined }).format(at);
}
/** "Dec 4, 2026", "4. Dez. 2026" */
export const shortDate = (at: At, more: More = {}) => date("short", at, more);
/** "December 4, 2026", "4. Dezember 2026" */
export const longDate = (at: At, more: More = {}) => date("long", at, more);

const MONTH = { short: { month: "short", year: "numeric" }, long: { month: "long", year: "numeric" } } as const;
/** "Sept. 2026", or "September 2026" */
export const monthYear = (at: At, length: Length = "short") => format(MONTH[length]).format(at);
/**
 * The month without its year. Cut out of "Sept. 2026", because on its own German shortens it to
 * "Sep", and then one chart would show both.
 */
export const monthName = (at: At, length: Length = "short") =>
	format(MONTH[length])
		.formatToParts(at)
		.find((p) => p.type === "month")?.value ?? "";
/** "Sept. 26", for a row of months over more than one year. */
export const monthMark = (at: At) => format({ month: "short", year: "2-digit" }).format(at);
/** "Monday" */
export const weekdayName = (at: At, length: Length = "long") => format({ weekday: length }).format(at);

/** The browser leaves out what both ends share ("Dec 1 – 22, 2026"); a word reads better than the dash. */
function range(f: Intl.DateTimeFormat, first: At, last: At): string {
	const [from, to] = f.formatRange
		? f.formatRange(first, last).split(/\s*[–-]\s*/)
		: [...new Set([f.format(first), f.format(last)])];
	return to ? t("{from} to {to}", { from: solid(from), to: solid(to) }) : solid(from);
}
/** "Dec 1 to 22, 2026" */
export const dateRange = (first: At, last: At) =>
	range(format({ day: "numeric", month: "short", year: "numeric" }), first, last);
/** "Jul to Sept 2026" */
export const monthRange = (first: At, last: At) => range(format(MONTH.short), first, last);
