/**
 * The languages of languages.ts, with English as the source text.
 *
 * `t("Top artists")` returns the line of the page's language (de.ts, es.ts, ...),
 * and the English text when there is none, so a missing translation
 * shows English instead of a key. Placeholders are {name}: t("{n} plays",
 * { n: "12" }). The language is fixed for a page load; switching it in
 * Sources reloads the page, so labels built at import time follow too.
 * Each language is a file of its own: src/web/main.tsx fetches only the one the page is in.
 * scripts/check-i18n.mjs fails CI when a text passed to t() has no line in one of them.
 */
import { IS_WEB } from "../constants/env";
import { getSetting } from "../settings/registry";
import { LANGUAGES, type Lang, pickLang } from "./languages";

function detect(): Lang {
	// The Spotify desktop app (Listening Stats code) stays English: only the web UI is translated.
	if (!IS_WEB) return "en";
	const s = getSetting("language");
	return s === "auto" ? browserLang() : s;
}

/** What "Automatic" means in this browser. */
export function browserLang(): Lang {
	if (typeof navigator === "undefined") return "en";
	return pickLang([navigator.language || "", ...(navigator.languages ?? [])]);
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
	LANG === "en"
		? englishLocale((IS_WEB && typeof navigator !== "undefined" && navigator.languages) || [])
		: LANGUAGES[LANG].locale;
/** Only English and Spanish are read with "9:26 pm" as well. */
export const ALWAYS_24H = LANG !== "en" && LANG !== "es";

let lines: Record<string, string> = {};
/** The lines of the page's language. Called before any other module loads, because labels are built when modules load. */
export function setLines(translated: Record<string, string>): void {
	lines = translated;
}

/**
 * Polish counts "2 utwory" but "5 utworów": {n:utwory|utworów} becomes the form that goes with {n}.
 * A fraction takes the first ("2,5 odtworzenia"). `n` is a finished text like "12 345" or "2,5".
 */
function form(n: string | number, few: string, many: string): string {
	const rule = new Intl.PluralRules(LOCALE).select(Number(String(n).replace(/\s/g, "").replace(",", ".")));
	return rule === "few" || rule === "other" ? few : many;
}

export function t(text: string, vars?: Record<string, string | number>): string {
	const s = lines[text] ?? text;
	return vars
		? s.replace(/\{(\w+)(?::([^|}]*)\|([^}]*))?\}/g, (m, k: string, few?: string, many = "") =>
				k in vars ? (few === undefined ? String(vars[k]) : form(vars[k], few, many)) : m,
			)
		: s;
}

/** "1 play" / "12 plays": one and other are English source texts with {n}. */
export function tn(n: number, one: string, other: string, nText: string = String(n)): string {
	return t(n === 1 ? one : other, { n: nText });
}

/** A name inside a sentence: "sample data" in English, but a German noun keeps its capital. Periods: src/web/ui/period-words.ts. */
export const midSentence = (label: string): string => (LANG === "de" ? label : label.toLowerCase());
