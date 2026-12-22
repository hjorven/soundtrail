/**
 * App shell: sidebar, top bar with period and source, page, footer, and the
 * phone tab bar. Interaction patterns follow WAI-ARIA APG (radio group, menu
 * button, modal dialog) and Material 3 / Apple HIG navigation; the reasons
 * are commented where the decision is made. The parts live in shell/.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { t } from "../../shared/i18n/i18n";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import { BRAND } from "../brand";
import { ANNOUNCER_ID } from "./a11y";
import { DATA_CHANGED, useArtRefresh, useLiveRefresh } from "./data";
import { probeFrames, useMotion } from "./fx/motion";
import { hasAnySource } from "./shell/active-source";
import { dropBootLogo, keepBootLogo } from "./shell/boot-logo";
import { Main } from "./shell/main";
import { BottomNav, Sidebar } from "./shell/navigation";
import { NO_PERIOD, PAGES, type Route, useRoute, writePeriodToUrl } from "./shell/routes";
import { UpdateNotice } from "./shell/update";
import { usePlayCount } from "./sources/import";

function Shell() {
	const route = useRoute();
	const { periodId } = useApp();
	const [count, recount] = usePlayCount();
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
	useEffect(() => {
		window.addEventListener(DATA_CHANGED, recount);
		return () => window.removeEventListener(DATA_CHANGED, recount);
	}, [recount]);
	// A period in the link wins over the remembered one, if this source has it.
	// Once per navigation: afterwards the chips (and any other setPeriod) own the
	// period, and the effect below writes it back into the link.
	const { provider, setPeriod } = useApp();
	const appliedFor = useRef<Route | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: periodId is read, not watched; see above
	useEffect(() => {
		if (appliedFor.current === route) return;
		appliedFor.current = route;
		const linked = route.params.get("period");
		if (linked && linked !== periodId && (provider.periods as string[]).includes(linked)) setPeriod(linked as PeriodId);
	}, [route, provider.id]);
	useEffect(() => {
		if (NO_PERIOD.has(route.page)) return;
		if (new URLSearchParams(location.hash.split("?")[1] ?? "").get("period") !== periodId) writePeriodToUrl(periodId);
	}, [route, periodId]);
	// Browser tab: the specific part first, the site last (WCAG G88).
	useEffect(() => {
		const page = PAGES[route.page].label;
		const genre = route.params.get("genre");
		const period = NO_PERIOD.has(route.page) ? "" : ` – ${PERIOD_LABELS[periodId]}`;
		const artist = route.page === "artist" ? route.params.get("name") : null;
		document.title = artist
			? `${artist} · ${BRAND.name}`
			: genre
				? `${t("{genre} artists", { genre })}${period} · ${BRAND.name}`
				: `${page}${period} · ${BRAND.name}`;
	}, [route, periodId]);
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
			<Sidebar route={route} count={count} />
			<Main route={route} count={count} />
			<BottomNav route={route} />
			<UpdateNotice />
			<div id={ANNOUNCER_ID} className="sr-only" role="status" />
		</div>
	);
}

export function WebApp() {
	// Runs before the first commit, which empties the element the logo stands in.
	useState(keepBootLogo);
	return (
		<AppStateProvider>
			<Shell />
		</AppStateProvider>
	);
}
