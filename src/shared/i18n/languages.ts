/**
 * The languages of the web app, English first and German second. Another one needs a line here, a
 * file like es.ts and a line in src/web/languages.ts; scripts/check-i18n.mjs then says what is missing.
 */
export const LANGUAGES = {
	// The locale of English is the reader's own kind of it, see i18n.ts.
	en: { name: "English", locale: "en", quotes: "“”" },
	de: { name: "Deutsch", locale: "de-DE", quotes: "„“" },
	es: { name: "Español", locale: "es-ES", quotes: "«»" },
	fr: { name: "Français", locale: "fr-FR", quotes: "«\u00a0\u00a0»" },
	it: { name: "Italiano", locale: "it-IT", quotes: "«»" },
	nl: { name: "Nederlands", locale: "nl-NL", quotes: "‘’" },
	pl: { name: "Polski", locale: "pl-PL", quotes: "„”" },
	pt: { name: "Português", locale: "pt-BR", quotes: "“”" },
} as const;

export type Lang = keyof typeof LANGUAGES;
export const LANGS = Object.keys(LANGUAGES) as Lang[];

/** The first language in the browser's list that the app speaks, English if there is none. */
export function pickLang(wanted: readonly string[]): Lang {
	for (const tag of wanted) {
		const lang = LANGS.find((l) => l === tag.toLowerCase().split("-")[0]);
		if (lang) return lang;
	}
	return "en";
}
