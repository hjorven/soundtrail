/**
 * App shell: sidebar, top bar with period and source, page, footer, and the
 * phone tab bar. Interaction patterns follow WAI-ARIA APG (radio group, menu
 * button, modal dialog) and Material 3 / Apple HIG navigation; the reasons
 * are commented where the decision is made. The parts live in shell/.
 */
import { useEffect, useLayoutEffect, useReducer, useState } from "react";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { shortDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import { periodLabel } from "../../shared/providers/periods";
import { loadDataTrail } from "../../shared/storage/data-trail";
import { lastWriteAt } from "../../shared/storage/play-events";
import { BRAND } from "../brand";
import { ANNOUNCER_ID } from "./a11y";
import { DATA_CHANGED, useArtRefresh, useLiveRefresh } from "./data";
import { DropZone } from "./drop-zone";
import { probeFrames, useMotion } from "./fx/motion";
import { currentRoute, setParams, shareDay, shareYear, startRoute, useRoute, waitForPages } from "./route";
import { hasAnySource } from "./shell/active-source";
import { dropBootLogo, keepBootLogo } from "./shell/boot-logo";
import { useDataEnd } from "./shell/data-end";
import { Main } from "./shell/main";
import { BottomNav, Sidebar } from "./shell/navigation";
import { isPageReady, loadOtherPages, loadPage, type PageCode } from "./shell/pages";
import { itemOf, NO_PERIOD, needsConnect, PAGES } from "./shell/routes";
import { UpdateNotice } from "./shell/update";
import { useFreshListens } from "./sources/join";
import { usePlayCount } from "./sources/play-count";

/** True once the code of the first page is there, or can't be had. From then on route.ts waits for the next ones. */
function useFirstPage(page: PageCode | null): boolean {
	const [done, setDone] = useReducer(() => true, false);
	useEffect(() => {
		if (page !== null && !done) loadPage(page).then(setDone, setDone);
	}, [page, done]);
	return done || (page !== null && isPageReady(page));
}

/** Before anything is drawn: the page that will most likely come first is fetched while the plays are counted. */
function startPages(): void {
	startRoute();
	waitForPages((page) => (isPageReady(page) ? null : loadPage(page)));
	const { page } = currentRoute();
	const likely = needsConnect(page) && !hasAnySource(null) && !lastWriteAt() ? "connect" : page;
	loadPage(likely).catch(() => {});
}

/**
 * Whether a data trail is stored; null until that is known. An export with only podcasts has one
 * and no plays. Asked only while there is no source, false otherwise.
 */
function useStoredTrail(ask: boolean): boolean | null {
	const [stored, setStored] = useState<boolean | null>(null);
	useEffect(() => {
		if (!ask) return;
		let live = true;
		const answer = (is: boolean) => live && setStored(is);
		const read = () =>
			void loadDataTrail().then(
				(trail) => answer(trail !== null),
				() => answer(false),
			);
		read();
		window.addEventListener(DATA_CHANGED, read);
		return () => {
			live = false;
			window.removeEventListener(DATA_CHANGED, read);
		};
	}, [ask]);
	return ask ? stored : false;
}

function Shell() {
	const route = useRoute();
	const { periodId, trying, providerId } = useApp();
	const [count, recount] = usePlayCount();
	const dataEnd = useDataEnd(count);
	useLiveRefresh();
	useFreshListens();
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
	const storedTrail = useStoredTrail(count !== null && !connected);
	const trailOnly = route.page === "datatrail" && !connected && storedTrail === true;
	// Without a source every other page shows the connect screen.
	const welcome = count !== null && !connected && !trailOnly && needsConnect(route.page);
	const year = shareYear(route, providerId);
	const day = route.params.get("what") === "memory" ? shareDay(route, providerId) : null;
	useEffect(() => {
		if (!connected || trying || NO_PERIOD.has(route.page)) return;
		setParams(year === null ? { period: periodId, ...(route.page === "share" && { year: null }) } : { period: null });
	}, [route, periodId, trying, connected, year]);
	// Browser tab: the specific part first, the site last (WCAG G88).
	useEffect(() => {
		const { page, params } = route;
		if (welcome) {
			document.title = BRAND.name;
			return;
		}
		const name = itemOf(page, params) || PAGES[page].label;
		const span = NO_PERIOD.has(page) ? "" : ` – ${year ?? (day !== null ? shortDate(day) : periodLabel(periodId))}`;
		document.title = `${name}${span} · ${BRAND.name}`;
	}, [route, periodId, welcome, year, day]);
	// Until the stored plays are counted, nobody knows whether this is the connect screen or the
	// stats: the start logo stays instead of empty stats. A connected account needs no count.
	const [waited, stopWaiting] = useReducer(() => true, false);
	const unknown = count === null || (route.page === "datatrail" && storedTrail === null);
	const undecided = unknown && !waited && !hasAnySource(null);
	const page = welcome ? "connect" : route.page;
	const started = useFirstPage(undecided ? null : page) || waited;
	useEffect(() => {
		// A blocked database must not lock anyone out of Settings.
		const timeout = setTimeout(stopWaiting, 4000);
		return () => clearTimeout(timeout);
	}, []);
	useLayoutEffect(() => {
		if (started) dropBootLogo();
	}, [started]);
	useEffect(() => {
		// Without a network the pages come from the service worker, or say themselves what is missing.
		if (started) loadOtherPages().catch(() => {});
	}, [started]);
	if (!started) return null;
	return (
		<div className="shell">
			{/* A button, not a "#main" link: the hash is the router here. */}
			<button type="button" className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
				{t("Skip to content")}
			</button>
			<Sidebar route={route} count={count} dataEnd={dataEnd} />
			<Main route={route} count={count} dataEnd={dataEnd} trailOnly={trailOnly} />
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
	useState(startPages);
	return (
		<AppStateProvider>
			<Shell />
		</AppStateProvider>
	);
}
