/** The page area: load bar, sample-data banner, the page itself, scroll cue and footer. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { LANG, t } from "../../../shared/i18n/i18n";
import { LANGS, LANGUAGES } from "../../../shared/i18n/languages";
import { setDemo } from "../../../shared/providers/demo/demo-provider";
import { periodLabel } from "../../../shared/providers/periods";
import { setSetting } from "../../../shared/settings/registry";
import { BRAND } from "../../brand";
import { announce, focusHeading } from "../a11y";
import { SrOnly } from "../components/basics";
import { Icon } from "../components/icons";
import { useAnyBusy } from "../data";
import { hasNews } from "../news-seen";
import { ReportDetails } from "../report";
import { type LinkNote, navigate, openedLink, type Route, useWaiting } from "../route";
import { ServiceNote } from "../service-note";
import { ImportNotice } from "../sources/import-report";
import { StatusLine } from "../status-line";
import { TimeRuler } from "../timeline";
import { hasAnySource } from "./active-source";
import { languageHeld, useUpdateHeld } from "./hold-update";
import { enterPage } from "./page-change";
import { PageView } from "./pages";
import { NO_PERIOD, needsConnect } from "./routes";
import { returnTo, scrollPage } from "./scroll";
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
				className="btn-outline"
				onClick={() => {
					setDemo(false);
					navigate("#/");
					// On Home with another source connected neither page nor screen changes, only this button goes.
					requestAnimationFrame(() => focusHeading());
				}}
			>
				{t("Use my own listening")}
			</button>
		</section>
	);
}

/** Says in one sentence that a link asked for something that isn't there. Laid out like the sample data line. */
function LinkNotice({ note }: { note: LinkNote }) {
	const { provider, periodId } = useApp();
	const shown = periodLabel(periodId);
	const text =
		note.why === "page"
			? t("This link leads to a page that doesn't exist. You're on Home.")
			: note.why === "year"
				? t("There are no cards for {year} here. You're seeing “{shown}”.", { year: note.year, shown })
				: note.period
					? t("{source} doesn't have “{period}”. You're seeing “{shown}”.", {
							source: provider.name,
							period: periodLabel(note.period),
							shown,
						})
					: t("This link names a period that doesn't exist. You're seeing “{shown}”.", { shown });
	useEffect(() => announce(text), [text]);
	return <p className="notice demo-banner">{text}</p>;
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
 * A thin bar along the top of the page while data or the next page is on its way. It waits
 * 300 ms before showing, so quick loads don't flash it.
 */
function LoadBar() {
	const data = useAnyBusy();
	const busy = useWaiting() || data;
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

/** The other languages, for whoever lands here in the wrong one; with a source it is in Settings. */
function LanguageLinks() {
	const held = useUpdateHeld();
	return (
		<div className="footer-langs">
			{LANGS.filter((lang) => lang !== LANG).map((lang) => (
				<button
					key={lang}
					type="button"
					className="link"
					lang={lang}
					disabled={held}
					onClick={() => {
						setSetting("language", lang);
						// As in Settings: every text is picked once at start.
						location.reload();
					}}
				>
					{LANGUAGES[lang].name}
				</button>
			))}
			{held && <span>{languageHeld()}</span>}
		</div>
	);
}

interface MainProps {
	route: Route;
	count: number | null;
	dataEnd: number | null;
	/** The Data trail page, filled by an export without music: it opens although there is no source. */
	trailOnly: boolean;
}

/** Drawn again with every page change, so the mark goes once Settings has shown the news. */
function NewsLink() {
	const fresh = hasNews();
	return (
		<a href="#/settings?show=news">
			{t("What's new")}
			{fresh && (
				<>
					<i className="news-dot" aria-hidden="true" />
					<SrOnly>{t(" (not seen yet)")}</SrOnly>
				</>
			)}
		</a>
	);
}

export function Main({ route, count, dataEnd, trailOnly }: MainProps) {
	const { providerId } = useApp();
	const ref = useRef<HTMLElement>(null);
	const first = useRef(true);
	// After navigating, start at the top and put focus on the new page's
	// heading, so keyboard and screen-reader users land where the page starts.
	// Back and Forward return to where the page was left, on the link that was opened there.
	// Before the browser paints: the new page never shows at the old scroll position.
	// biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
	useLayoutEffect(() => {
		const { place } = route;
		const reload = first.current;
		first.current = false;
		// A reload keeps the place too, but opening the app never takes the focus.
		const refocus = () => {
			const link = place && openedLink(place);
			if (link) link.focus({ preventScroll: true });
			else focusHeading();
		};
		if (!place) scrollPage(0);
		const stop = place
			? returnTo(place.top, () => {
					// The list came in after the page: the focus is still on the heading.
					if (!reload && document.activeElement?.tagName === "H1") refocus();
				})
			: undefined;
		if (!reload) {
			refocus();
			// Once the page has its final layout (a shelf first has to count its columns), still before the paint.
			queueMicrotask(() => ref.current && enterPage(ref.current, (place && openedLink(place)) || undefined));
		}
		return stop;
	}, [route.visit]);
	// The connect screen stays up after a successful connect until its trail
	// has run home, so the success is seen before the stats replace it.
	const [holding, setHolding] = useState(false);
	const connected = count !== null && hasAnySource(count);
	const welcome = needsConnect(route.page) && count !== null && !trailOnly && (!connected || holding);
	// To and from the connect screen (after an import far down on a phone, or into the sample
	// data and back): start at the top, on the heading, because the pressed button is gone.
	const wasWelcome = useRef(welcome);
	useLayoutEffect(() => {
		if (wasWelcome.current !== welcome) {
			scrollPage(0);
			focusHeading();
		}
		wasWelcome.current = welcome;
	}, [welcome]);
	// The bar is there on every page, so titles stay in one place and the source can be switched
	// anywhere. Sources and Settings open without a source too, and then there is nothing to switch.
	const showBar =
		!welcome &&
		!trailOnly &&
		(count === null || hasAnySource(count) || (route.page !== "sources" && route.page !== "settings"));
	return (
		<main ref={ref} id="main" className="panel main" tabIndex={-1}>
			<LoadBar />
			{!welcome && <DemoBanner />}
			{!welcome && <ImportNotice page={route.page} />}
			{showBar && <TopBar count={count} dataEnd={dataEnd} />}
			{/* With another source chosen, a note about what the one before doesn't have is no longer true. */}
			{!welcome && route.note && (route.note.why === "page" || route.noteSource === providerId) && (
				<LinkNotice note={route.note} />
			)}
			{!welcome && <StatusLine page={route.page} />}
			{!welcome && <ServiceNote page={route.page} />}
			{!welcome && !NO_PERIOD.has(route.page) && <TimeRuler />}
			<PageView
				key={welcome ? "welcome" : "page"}
				page={welcome ? "connect" : route.page}
				route={route}
				connected={connected}
				onBusy={setHolding}
			/>
			<ScrollHint reset={route.visit} />
			{/* Beta notice on every page: what it is, and where problems go. */}
			<div className="beta-note">
				<strong>{t("Soundtrail is in beta.")}</strong> {t("Things can be wrong or break. If something looks off,")}{" "}
				<a href={`https://github.com/${BRAND.repo}/issues/new/choose`} target="_blank" rel="noreferrer noopener">
					{t("report it on GitHub")}
					<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
				</a>
				{t(". It takes a minute and helps a lot.")}
				<ReportDetails />
			</div>
			<footer className="footer">
				<span>
					{BRAND.name} {BRAND.version} {t("is built on")}{" "}
					<NewTabLink href="https://github.com/Xndr2/listening-stats">Listening Stats</NewTabLink> {t("by")}{" "}
					<NewTabLink href="https://github.com/Xndr2">Xndr</NewTabLink>{" "}
					{t("(MIT). Thanks for the groundwork. Not affiliated with Spotify.")}
				</span>
				{welcome ? <LanguageLinks /> : <NewsLink />}
				<a className="footer-code" href={`https://github.com/${BRAND.repo}`} target="_blank" rel="noreferrer noopener">
					{t("Code on GitHub")}
					<Icon name="external" size={14} />
					<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
				</a>
			</footer>
		</main>
	);
}
