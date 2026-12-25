/** The pages: their names and icons, and which of them depend on the period. The address is read in ../route.ts. */
import { genreTitle } from "../../../app/format";
import { t } from "../../../shared/i18n/i18n";
import type { IconName } from "../components/icons";

/** One name per page, the same in the sidebar, the tab bar and the browser tab. */
export const PAGES = {
	"": { label: t("Home"), icon: "home" },
	year: { label: t("Your year"), icon: "year" },
	tracks: { label: t("Tracks"), icon: "tracks" },
	track: { label: t("Track"), icon: "tracks" },
	artists: { label: t("Artists"), icon: "artists" },
	artist: { label: t("Artist"), icon: "artists" },
	albums: { label: t("Albums"), icon: "albums" },
	album: { label: t("Album"), icon: "albums" },
	genres: { label: t("Genres"), icon: "genres" },
	genre: { label: t("Genre"), icon: "genres" },
	charts: { label: t("World charts"), icon: "charts" },
	compare: { label: t("Compare"), icon: "compare" },
	times: { label: t("Listening times"), icon: "rhythm" },
	history: { label: t("History"), icon: "history" },
	datatrail: { label: t("Data trail"), icon: "datatrail" },
	share: { label: t("Share"), icon: "share" },
	sources: { label: t("Sources"), icon: "sources" },
	settings: { label: t("Settings"), icon: "settings" },
} satisfies Record<string, { label: string; icon: IconName }>;
export type Page = keyof typeof PAGES;

/** The list each detail page belongs to. */
export const LIST_OF: Partial<Record<Page, Page>> = {
	artist: "artists",
	album: "albums",
	track: "tracks",
	genre: "genres",
};

/** What a detail page is about, as its heading writes it. */
export function itemOf(page: Page, params: URLSearchParams): string | null {
	const name = LIST_OF[page] ? params.get("name") : null;
	return name && page === "genre" ? genreTitle(name) : name;
}

/** The navigation entry a page belongs to: an artist's page sits under Artists. */
export const navPage = (page: Page): Page => LIST_OF[page] ?? page;

/** Pages that show the same thing whatever the period: no period chips, no period in the link or the tab title. */
export const NO_PERIOD = new Set<Page>(["sources", "settings", "history", "year", "datatrail", "charts"]);

/**
 * Without any source these pages show the connect screen, so nothing leads to an empty page.
 * Sources and Settings stay reachable, and Compare explains itself: a friend's link must not
 * vanish behind the welcome.
 */
export const needsConnect = (page: Page): boolean => page !== "sources" && page !== "settings" && page !== "compare";
