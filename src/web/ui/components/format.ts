/** Numbers, durations and dates as text, in the UI language. */
import { comparisonId, formatDelta, formatHour, MIN_PLAYS, percentFits } from "../../../app/format";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";

// Numbers follow the UI language, not the browser locale, so "1,660" never mixes with German text or "1.660" with English.
const nf = new Intl.NumberFormat(LOCALE);
export const num = (n: number) => nf.format(Math.round(n));

/** "45 min", "3 hr 12 min", "2 days 4 hr": the largest two units, like a person would say it. */
export function duration(ms: number): string {
	const min = Math.round(ms / 60_000);
	if (min < 60) return t("{m} min", { m: min });
	const h = Math.floor(min / 60);
	if (h < 48) return min % 60 ? t("{h} hr {m} min", { h, m: min % 60 }) : t("{h} hr", { h });
	const d = Math.floor(h / 24);
	return h % 24 ? t("{d} days {h} hr", { d: num(d), h: h % 24 }) : tn(d, "{n} day", "{n} days", num(d));
}

/** Table cells need one short unit so the column stays narrow: "45 min", "12.8 hr". */
export function shortDuration(ms: number): string {
	const min = ms / 60_000;
	if (min < 60) return t("{m} min", { m: Math.round(min) });
	// One decimal under ten hours, and none when it is zero: "2.3 hr", "2 hr", "14 hr".
	const one = Math.round(min / 6) / 10 < 10;
	return t("{h} hr", {
		h: (min / 60).toLocaleString(LOCALE, { maximumFractionDigits: one ? 1 : 0 }),
	});
}

// Long form: the short English one writes "hr." while every other duration here says "hr".
const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto", style: "long" });

export function ago(time: number): string {
	// A play stamped ahead of this device's clock still happened: never "in 14 min".
	const s = Math.min(0, Math.round((time - Date.now()) / 1000));
	const abs = Math.abs(s);
	if (abs < 60) return t("just now");
	if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
	if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
	if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
	return new Date(time).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

export { comparisonId, formatDelta, formatHour, MIN_PLAYS, percentFits };

/** "Up to December 4": the day the data ends, with the year when it isn't this one. */
export function upTo(time: number): string {
	const d = new Date(time);
	const year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
	return t("Up to {date}", { date: d.toLocaleDateString(LOCALE, { day: "numeric", month: "long", year }) });
}

export const plays = (n: number) => (n === 1 ? t("1 play") : t("{n} plays", { n: num(n) }));
