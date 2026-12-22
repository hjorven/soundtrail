/** Pages and the address: which page is open, its parameters, and the period in the link. */
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { t } from "../../../shared/i18n/i18n";
import type { PeriodId } from "../../../shared/providers/periods";
import type { IconName } from "../components/icons";
import { haptic, isLite } from "../fx/motion";

/** One name per page, the same in the sidebar, the tab bar and the browser tab. */
export const PAGES = {
	"": { label: t("Home"), icon: "home" },
	year: { label: t("Your year"), icon: "year" },
	tracks: { label: t("Tracks"), icon: "tracks" },
	artists: { label: t("Artists"), icon: "artists" },
	artist: { label: t("Artist"), icon: "artists" },
	albums: { label: t("Albums"), icon: "albums" },
	genres: { label: t("Genres"), icon: "genres" },
	compare: { label: t("Compare"), icon: "compare" },
	times: { label: t("Listening times"), icon: "rhythm" },
	history: { label: t("History"), icon: "history" },
	datatrail: { label: t("Data trail"), icon: "datatrail" },
	share: { label: t("Share"), icon: "share" },
	sources: { label: t("Sources"), icon: "sources" },
	settings: { label: t("Settings"), icon: "settings" },
} satisfies Record<string, { label: string; icon: IconName }>;
export type Page = keyof typeof PAGES;

/** The navigation entry a page belongs to: an artist's page sits under Artists. */
export const navPage = (page: Page): Page => (page === "artist" ? "artists" : page);

/** Pages that show the same thing whatever the period: no period chips, no period in the link or the tab title. */
export const NO_PERIOD = new Set<Page>(["sources", "settings", "history", "year", "datatrail"]);

export interface Route {
	page: Page;
	params: URLSearchParams;
}

function readRoute(): Route {
	const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
	return { page: (Object.hasOwn(PAGES, path) ? path : "") as Page, params: new URLSearchParams(query) };
}

export function useRoute(): Route {
	const [route, setRoute] = useState<Route>(readRoute);
	const current = useRef(route.page);
	current.current = route.page;
	useEffect(() => {
		// A short crossfade between pages where the browser can (View Transitions,
		// baseline since 2025). Only with motion on; otherwise the page just swaps.
		const on = () => {
			if (readRoute().page !== current.current) haptic();
			const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
			const motion =
				document.documentElement.dataset.motion === "on" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
			if (motion && !isLite() && typeof doc.startViewTransition === "function")
				doc.startViewTransition(() => flushSync(() => setRoute(readRoute())));
			else setRoute(readRoute());
		};
		window.addEventListener("hashchange", on);
		return () => window.removeEventListener("hashchange", on);
	}, []);
	return route;
}

/**
 * The period lives in the URL too (#/tracks?period=last-4-weeks), so a link
 * or a reload shows the same thing. replaceState: changing the period isn't
 * a new page, so Back still leaves the page instead of undoing chips.
 */
export function writePeriodToUrl(p: PeriodId): void {
	const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
	const params = new URLSearchParams(query);
	params.set("period", p);
	history.replaceState(null, "", `#/${path}?${params}`);
}
