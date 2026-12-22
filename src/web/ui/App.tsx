/**
 * App shell: sidebar, top bar with period and source, page, footer, and the
 * phone tab bar. Interaction patterns follow WAI-ARIA APG (radio group, menu
 * button, modal dialog) and Material 3 / Apple HIG navigation; the reasons
 * are commented where the decision is made. The parts live in shell/.
 */
import { useEffect, useLayoutEffect, useReducer, useState } from "react";
import { genreTitle } from "../../app/format";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { t } from "../../shared/i18n/i18n";
import { periodLabel } from "../../shared/providers/periods";
import { BRAND } from "../brand";
import { ANNOUNCER_ID } from "./a11y";
import { useArtRefresh, useLiveRefresh } from "./data";
import { DropZone } from "./drop-zone";
import { probeFrames, useMotion } from "./fx/motion";
import { setParams, shareYear, startRoute, useRoute } from "./route";
import { hasAnySource } from "./shell/active-source";
import { dropBootLogo, keepBootLogo } from "./shell/boot-logo";
import { useDataEnd } from "./shell/data-end";
import { Main } from "./shell/main";
import { BottomNav, Sidebar } from "./shell/navigation";
import { LIST_OF, NO_PERIOD, PAGES } from "./shell/routes";
import { UpdateNotice } from "./shell/update";
import { usePlayCount } from "./sources/import";

function Shell() {
	const route = useRoute();
	const { periodId, trying, providerId } = useApp();
	const [count, recount] = usePlayCount();
	const dataEnd = useDataEnd(count);
	useLiveRefresh();
	useArtRefresh();
	// CSS-only motion (the "Updating" dots) follows the same switch.
	const motion = useMotion();
	useEffect(() => {
		document.documentElement.dataset.motion = motion ? "on" : "off";
	}, [motion]);
	// Weak devices: decided from the hardware at once, or from a sample of frames after start.
	useEffect(() => (motion ? probeFrames() : undefined), [motion]);
	// Connections are stored outside React; re-render when they change.
	const [, bump] = useReducer((n: number) => n + 1, 0);
	useEffect(
		() =>
			listen(EVENTS.SETTINGS_CHANGED, () => {
				bump();
				recount();
			}),
		[recount],
	);
	// The address follows the period (and drops a year this source can't show). Before there is
	// a source the period is only a default: writing it down would turn it into a choice.
	const connected = hasAnySource(count);
	const year = shareYear(route, providerId);
	useEffect(() => {
		if (!connected || trying || NO_PERIOD.has(route.page)) return;
		setParams(year === null ? { period: periodId, ...(route.page === "share" && { year: null }) } : { period: null });
	}, [route, periodId, trying, connected, year]);
	// Browser tab: the specific part first, the site last (WCAG G88).
	useEffect(() => {
		const { page, params } = route;
		// Without a source every other page shows the connect screen.
		if (count !== null && !connected && page !== "sources" && page !== "settings" && page !== "compare") {
			document.title = BRAND.name;
			return;
		}
		const item = LIST_OF[page] ? params.get("name") : null;
		const genre = page === "artists" ? params.get("genre") : null;
		const name = item || (genre ? t("{genre} artists", { genre: genreTitle(genre) }) : PAGES[page].label);
		const span = NO_PERIOD.has(page) ? "" : ` – ${year ?? periodLabel(periodId)}`;
		document.title = `${name}${span} · ${BRAND.name}`;
	}, [route, periodId, count, connected, year]);
	// Until the stored plays are counted, nobody knows whether this is the connect screen or the
	// stats: the start logo stays instead of empty stats. A connected account needs no count.
	const [waited, stopWaiting] = useReducer(() => true, false);
	const undecided = count === null && !waited && !hasAnySource(null);
	useEffect(() => {
		// A blocked database must not lock anyone out of Settings.
		const timeout = setTimeout(stopWaiting, 4000);
		return () => clearTimeout(timeout);
	}, []);
	useLayoutEffect(() => {
		if (!undecided) dropBootLogo();
	}, [undecided]);
	if (undecided) return null;
	return (
		<div className="shell">
			{/* A button, not a "#main" link: the hash is the router here. */}
			<button type="button" className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
				{t("Skip to content")}
			</button>
			<Sidebar route={route} count={count} dataEnd={dataEnd} />
			<Main route={route} count={count} dataEnd={dataEnd} />
			<BottomNav route={route} />
			<UpdateNotice />
			<DropZone />
			<div id={ANNOUNCER_ID} className="sr-only" role="status" />
		</div>
	);
}

export function WebApp() {
	// Runs before the first commit, which empties the element the logo stands in.
	useState(keepBootLogo);
	// Before the app state reads its period and source: a link can name both.
	useState(startRoute);
	return (
		<AppStateProvider>
			<Shell />
		</AppStateProvider>
	);
}
