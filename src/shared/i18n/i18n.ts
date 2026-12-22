/**
 * Two languages, English and German, with English as the source text.
 *
 * `t("Top artists")` returns the German line from de.ts when the page
 * is in German, and the English text otherwise, so a missing translation
 * shows English instead of a key. Placeholders are {name}: t("{n} plays",
 * { n: "12" }). The language is fixed for a page load; switching it in
 * Sources reloads the page, so labels built at import time follow too.
 * The German lines are a file of their own: src/web/main.tsx fetches them for German pages only.
 * scripts/check-i18n.mjs fails CI when a text passed to t() has no German line.
 */
import { IS_WEB } from "../constants/env";
import { getSetting } from "../settings/registry";

export type Lang = "en" | "de";

function detect(): Lang {
	// The Spotify desktop app (Listening Stats code) stays English: only the web UI is translated.
	if (!IS_WEB) return "en";
	const s = getSetting("language");
	if (s === "en" || s === "de") return s;
	return browserLang();
}

/** What "Automatic" means in this browser. */
export function browserLang(): Lang {
	const nav = typeof navigator === "undefined" ? "" : navigator.language || "";
	return nav.toLowerCase().startsWith("de") ? "de" : "en";
}

/** English by region: "22 Dec 2025" for en-GB, "Dec 22, 2025" for en-US. "en" when the browser names none. */
export function englishLocale(languages: readonly string[]): string {
	for (const tag of languages) {
		const m = /^en-(?:[a-z]{4}-)?([a-z]{2})\b/i.exec(tag);
		if (m) return `en-${m[1].toUpperCase()}`;
	}
	return "en";
}

export const LANG: Lang = detect();
/** For Intl: German numbers (1.660) and dates go with German text, English with English (the user's own kind of it). */
export const LOCALE =
	LANG === "de" ? "de-DE" : englishLocale((IS_WEB && typeof navigator !== "undefined" && navigator.languages) || []);

let german: Record<string, string> = {};
/** The German lines. Called before any other module loads, because labels are built when modules load. */
export function setGerman(lines: Record<string, string>): void {
	german = lines;
}

export function t(text: string, vars?: Record<string, string | number>): string {
	const s = LANG === "de" ? (german[text] ?? text) : text;
	return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** "1 play" / "12 plays": one and other are English source texts with {n}. */
export function tn(n: number, one: string, other: string, nText: string = String(n)): string {
	return t(n === 1 ? one : other, { n: nText });
}

/** A label inside a sentence: "this month" in English, but German nouns keep their capital ("Dieser Monat"). */
export function midSentence(label: string): string {
	return LANG === "de" || /\d{4}/.test(label) ? label : label.toLowerCase();
}
