/** The page area: load bar, sample-data banner, the page itself, scroll cue and footer. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { setDemo } from "../../../shared/providers/demo/demo-provider";
import { BRAND } from "../../brand";
import { focusHeading } from "../a11y";
import { ArtistView } from "../artist";
import { CompareView } from "../compare";
import { SrOnly } from "../components/basics";
import { Icon } from "../components/icons";
import { Connect } from "../connect";
import { useAnyBusy } from "../data";
import { DataTrailView } from "../datatrail";
import { ShareView } from "../share/view";
import { ImportNotice } from "../sources/import-report";
import { SourcesView } from "../sources/page";
import { SettingsView } from "../sources/settings";
import { StatusLine } from "../status-line";
import { AlbumsView } from "../views/albums";
import { ArtistsView } from "../views/artists";
import { GenresView } from "../views/genres";
import { HistoryView } from "../views/history";
import { HomeView } from "../views/home";
import { TimesView } from "../views/times";
import { TracksView } from "../views/tracks";
import { YearView } from "../year";
import { hasAnySource } from "./active-source";
import { enterPage } from "./page-change";
import { NO_PERIOD, type Route } from "./routes";
import { TopBar } from "./topbar";

/** While the sample data is on, say so on every page and offer the way out. */
function DemoBanner() {
	const { providerId } = useApp();
	if (providerId !== "demo") return null;
	return (
		<section className="notice demo-banner" aria-label={t("Sample data")}>
			<span>
				<strong>{t("You're looking at sample data.")}</strong> {t("Every artist here is made up.")}
			</span>
			<button
				type="button"
				className="btn"
				onClick={() => {
					setDemo(false);
					location.hash = "#/";
					// On Home with another source connected neither page nor screen changes, only this button goes.
					requestAnimationFrame(() => focusHeading());
				}}
			>
				{t("Use my own listening")}
			</button>
		</section>
	);
}

function PageView({ route, connected }: { route: Route; connected: boolean }) {
	switch (route.page) {
		case "artist":
			return <ArtistView name={route.params.get("name") ?? ""} />;
		case "compare":
			return <CompareView key={route.params.get("t") ?? ""} connected={connected} code={route.params.get("t")} />;
		case "tracks":
			return <TracksView />;
		case "artists":
			return <ArtistsView genre={route.params.get("genre") ?? undefined} />;
		case "albums":
			return <AlbumsView />;
		case "genres":
			return <GenresView />;
		case "times":
			return <TimesView />;
		case "history":
			return <HistoryView />;
		case "share":
			return <ShareView />;
		case "year":
			return <YearView />;
		case "datatrail":
			return <DataTrailView />;
		case "sources":
			return <SourcesView focus={route.params.get("add") ?? undefined} />;
		case "settings":
			return <SettingsView />;
		default:
			return <HomeView />;
	}
}

function NewTabLink({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<a href={href} target="_blank" rel="noreferrer noopener">
			{children}
			<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
		</a>
	);
}

/**
 * A thin bar along the top of the page while data is on its way. It waits
 * 300 ms before showing, so quick loads don't flash it.
 */
function LoadBar() {
	const busy = useAnyBusy();
	const [show, setShow] = useState(false);
	useEffect(() => {
		if (!busy) return setShow(false);
		const t = setTimeout(() => setShow(true), 300);
		return () => clearTimeout(t);
	}, [busy]);
	return (
		<div className="load-bar" hidden={!show} role="progressbar" aria-label={t("Loading your stats")}>
			<span />
		</div>
	);
}

/**
 * On phones the first sections run under the tab bar, so the page looks cut
 * off. This cue says there is more below; it goes away after the first scroll
 * and never appears on a page that fits. CSS shows it on small screens only.
 */
function ScrollHint({ reset }: { reset: string }) {
	const [show, setShow] = useState(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-arm the cue on navigation
	useEffect(() => {
		const main = document.getElementById("main");
		let over = false;
		const measure = () => {
			if (over) return;
			const top = Math.max(window.scrollY, main?.scrollTop ?? 0);
			const more =
				document.documentElement.scrollHeight > window.innerHeight + 80 ||
				(main !== null && main.scrollHeight > main.clientHeight + 80);
			setShow(more && top < 24);
		};
		setShow(true);
		measure();
		// A cue, not a fixture: it would otherwise sit on top of content until the first scroll.
		const done = window.setTimeout(() => {
			over = true;
			setShow(false);
		}, 4000);
		const ro = new ResizeObserver(measure);
		if (main) ro.observe(main);
		window.addEventListener("scroll", measure, { passive: true });
		main?.addEventListener("scroll", measure, { passive: true });
		return () => {
			window.clearTimeout(done);
			ro.disconnect();
			window.removeEventListener("scroll", measure);
			main?.removeEventListener("scroll", measure);
		};
	}, [reset]);
	return (
		<div className="scroll-hint" hidden={!show} aria-hidden="true">
			{t("Scroll for more")}
			<Icon name="chevronDown" size={14} />
		</div>
	);
}

export function Main({ route, count }: { route: Route; count: number | null }) {
	const ref = useRef<HTMLElement>(null);
	const first = useRef(true);
	const key = `${route.page}?${route.params}`;
	// After navigating, start at the top and put focus on the new page's
	// heading, so keyboard and screen-reader users land where the page starts.
	// Before the browser paints: the new page never shows at the old scroll position.
	// biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
	useLayoutEffect(() => {
		ref.current?.scrollTo({ top: 0 });
		window.scrollTo({ top: 0 });
		if (first.current) {
			first.current = false;
			return;
		}
		focusHeading();
		if (ref.current) enterPage(ref.current);
	}, [key]);
	// The connect screen stays up after a successful connect until its trail
	// has run home, so the success is seen before the stats replace it.
	const [holding, setHolding] = useState(false);
	// Without any source every page shows the connect screen (Sources and Settings stay
	// reachable), so nothing leads to an empty page.
	// Compare explains itself: a friend's link must not vanish behind the welcome.
	const welcome =
		route.page !== "sources" &&
		route.page !== "settings" &&
		route.page !== "compare" &&
		count !== null &&
		(!hasAnySource(count) || holding);
	// To and from the connect screen (after an import far down on a phone, or into the sample
	// data and back): start at the top, on the heading, because the pressed button is gone.
	const wasWelcome = useRef(welcome);
	useLayoutEffect(() => {
		if (wasWelcome.current !== welcome) {
			ref.current?.scrollTo({ top: 0 });
			window.scrollTo({ top: 0 });
			focusHeading();
		}
		wasWelcome.current = welcome;
	}, [welcome]);
	// Pages that don't depend on the period (Sources, History) hide the period bar.
	const showBar = !welcome && !NO_PERIOD.has(route.page);
	return (
		<main ref={ref} id="main" className="panel main" tabIndex={-1}>
			<LoadBar />
			{!welcome && <DemoBanner />}
			{!welcome && <ImportNotice page={route.page} />}
			{showBar && <TopBar count={count} />}
			{!welcome && <StatusLine page={route.page} />}
			{welcome ? (
				<Connect onBusy={setHolding} />
			) : (
				<PageView route={route} connected={count !== null && hasAnySource(count)} />
			)}
			<ScrollHint reset={key} />
			{/* Beta notice on every page: what it is, and where problems go. */}
			<p className="beta-note">
				<strong>{t("Soundtrail is in beta.")}</strong> {t("Things can be wrong or break. If something looks off,")}{" "}
				<a href={`https://github.com/${BRAND.repo}/issues/new/choose`} target="_blank" rel="noreferrer noopener">
					{t("report it on GitHub")}
					<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
				</a>
				{t(". It takes a minute and helps a lot.")}
			</p>
			<footer className="footer">
				<span>
					{BRAND.name} {BRAND.version} {t("is built on")}{" "}
					<NewTabLink href="https://github.com/Xndr2/listening-stats">Listening Stats</NewTabLink> {t("by")}{" "}
					<NewTabLink href="https://github.com/Xndr2">Xndr</NewTabLink>{" "}
					{t("(MIT). Thanks for the groundwork. Not affiliated with Spotify.")}
				</span>
				<a className="footer-code" href={`https://github.com/${BRAND.repo}`} target="_blank" rel="noreferrer noopener">
					{t("Code on GitHub")}
					<Icon name="external" size={14} />
					<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
				</a>
			</footer>
		</main>
	);
}
