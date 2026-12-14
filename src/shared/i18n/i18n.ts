/**
 * Two languages, English and German, with English as the source text.
 *
 * `t("Top artists")` returns the German line from de.ts when the page
 * is in German, and the English text otherwise, so a missing translation
 * shows English instead of a key. Placeholders are {name}: t("{n} plays",
 * { n: "12" }). The language is fixed for a page load; switching it in
 * Sources reloads the page, so labels built at import time follow too.
 * scripts/check-i18n.mjs fails CI when a text passed to t() has no German line.
 */
import { IS_WEB } from "../constants/env";
import { getSetting } from "../settings/registry";
import { DE } from "./de";

export type Lang = "en" | "de";

function detect(): Lang {
	// The Spotify desktop app (Listening Stats code) stays English: only the web UI is translated.
	if (!IS_WEB) return "en";
	const s = getSetting("language");
	if (s === "en" || s === "de") return s;
	const nav = typeof navigator === "undefined" ? "" : navigator.language || "";
	return nav.toLowerCase().startsWith("de") ? "de" : "en";
}

export const LANG: Lang = detect();
/** For Intl: German numbers (1.660) and dates go with German text, English with English. */
export const LOCALE = LANG === "de" ? "de-DE" : "en";

export function t(text: string, vars?: Record<string, string | number>): string {
	const s = LANG === "de" ? (DE[text] ?? text) : text;
	return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** "1 play" / "12 plays": one and other are English source texts with {n}. */
export function tn(n: number, one: string, other: string, nText: string = String(n)): string {
	return t(n === 1 ? one : other, { n: nText });
}

/** A label inside a sentence: "this month" in English, but German nouns keep their capital ("Dieser Monat"). */
export function midSentence(label: string): string {
	return LANG === "de" ? label : label.toLowerCase();
}
