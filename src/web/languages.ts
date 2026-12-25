/** The lines of each language, a file of its own that only its readers load. English is in the code. */
import type { Lang } from "../shared/i18n/languages";

export const LINES: Record<Exclude<Lang, "en">, () => Promise<Record<string, string>>> = {
	de: async () => (await import("../shared/i18n/de")).DE,
	es: async () => (await import("../shared/i18n/es")).ES,
	fr: async () => (await import("../shared/i18n/fr")).FR,
	it: async () => (await import("../shared/i18n/it")).IT,
	nl: async () => (await import("../shared/i18n/nl")).NL,
	pl: async () => (await import("../shared/i18n/pl")).PL,
	pt: async () => (await import("../shared/i18n/pt")).PT,
};
