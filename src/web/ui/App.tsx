/**
 * App shell: sidebar, top bar with period and source, page, footer, and the
 * phone tab bar. Interaction patterns follow WAI-ARIA APG (radio group, menu
 * button, modal dialog) and Material 3 / Apple HIG navigation; the reasons
 * are commented where the decision is made.
 */
import { type KeyboardEvent, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { setDemo } from "../../shared/providers/demo/demo-provider";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../shared/providers/listenbrainz/client";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import { isConnected, PROVIDERS } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { ProviderId } from "../../shared/settings/registry";
import { BRAND } from "../brand";
import { ArtistView } from "./artist";
import { CompareView } from "./compare";
import { Choice, Icon, type IconName, Lockup, SrOnly } from "./components";
import { Connect } from "./connect";
import { DATA_CHANGED, useAnyBusy, useArtRefresh, useLiveRefresh } from "./data";
import { DataTrailView } from "./datatrail";
import { haptic, isLite, probeFrames, useMotion } from "./fx";
import { ShareView } from "./share";
import { SettingsView, SourcesView, usePlayCount } from "./sources";
import { AlbumsView, ArtistsView, GenresView, HistoryView, HomeView, TimesView, TracksView } from "./views";
import { YearView } from "./year";

/** One name per page, the same in the sidebar, the tab bar and the browser tab. */
const PAGES = {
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
type Page = keyof typeof PAGES;

/** The navigation entry a page belongs to: an artist's page sits under Artists. */
const navPage = (page: Page): Page => (page === "artist" ? "artists" : page);

/** Pages that show the same thing whatever the period: no period chips, no period in the link or the tab title. */
const NO_PERIOD = new Set<Page>(["sources", "settings", "history", "year", "datatrail"]);

interface Route {
	page: Page;
	params: URLSearchParams;
}

function readRoute(): Route {
	const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
	return { page: (Object.hasOwn(PAGES, path) ? path : "") as Page, params: new URLSearchParams(query) };
}

function useRoute(): Route {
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
function writePeriodToUrl(p: PeriodId): void {
	const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
	const params = new URLSearchParams(query);
	params.set("period", p);
	history.replaceState(null, "", `#/${path}?${params}`);
}

/** Short chip labels; the page heading carries the full name ("Last 4 weeks"). */
const CHIP: Record<PeriodId, string> = {
	today: t("Today"),
	"this-week": t("This week"),
	"this-month": t("This month"),
	"last-month": t("Last month"),
	"last-4-weeks": t("4 weeks"),
	"last-6-months": t("6 months"),
	"this-year": t("This year"),
	"all-time": t("All time"),
};

const SOURCE_IDS: ProviderId[] = ["listenbrainz", "statsfm", "lastfm", "local", "demo"];

export function sourceName(id: ProviderId): string {
	return id === "local" ? t("Spotify export") : PROVIDERS[id].name;
}

function sourceDetail(id: ProviderId, count: number | null): string {
	if (id === "statsfm") return `@${readStatsFmConfig()?.username ?? ""}`;
	if (id === "lastfm") return `@${readLastFmConfig()?.username ?? ""}`;
	if (id === "listenbrainz") return `@${readListenBrainzConfig()?.username ?? ""}`;
	if (id === "demo") return t("Made-up listening");
	return tn(count ?? 0, "{n} play imported", "{n} plays imported", (count ?? 0).toLocaleString(LOCALE));
}

function available(id: ProviderId, count: number | null): boolean {
	return id === "local" ? (count ?? 0) > 0 : isConnected(id);
}

/* ---------------- Sidebar ---------------- */

/**
 * Choosing the active source is a single choice among options, not
 * navigation: radio buttons with a dot (Apple HIG lists: options get a
 * selection mark, navigation gets a highlight).
 */
function SourceList({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<div className="library">
			<div className="library-head">
				<h2 id="sources-title">{t("Sources")}</h2>
				{/* Leads to the Sources page, so it's a "go to" chevron, not a "create here" plus. */}
				<a className="text-link" href="#/sources">
					{t("Manage")}
					<SrOnly>{t(" sources")}</SrOnly>
					<Icon name="chevron" size={16} />
				</a>
			</div>
			{ids.length === 0 ? (
				<p className="note">{t("No source yet.")}</p>
			) : (
				<fieldset className="radio-list">
					<legend className="sr-only">{t("Show stats from")}</legend>
					{ids.map((id) => (
						<label key={id} className="radio-row">
							<input type="radio" name="active-source" checked={providerId === id} onChange={() => setProvider(id)} />
							<span className="radio-text">
								<span className="radio-name">{sourceName(id)}</span>
								<span className="radio-sub">{sourceDetail(id, count)}</span>
							</span>
						</label>
					))}
				</fieldset>
			)}
		</div>
	);
}

const NAV: Page[] = [
	"",
	"year",
	"tracks",
	"artists",
	"albums",
	"genres",
	"times",
	"history",
	"compare",
	"datatrail",
	"settings",
];

/**
 * All pages stay in the navigation for every source (Apple: don't hide tabs
 * when content is unavailable); a page the source can't fill explains why.
 */
function Sidebar({ route, count }: { route: Route; count: number | null }) {
	return (
		<aside className="sidebar">
			<nav className="panel nav" aria-label={t("Pages")}>
				<a className="brand" href="#/">
					<Lockup />
					<SrOnly>{t("{brand} home", { brand: BRAND.name })}</SrOnly>
				</a>
				{NAV.map((p) => {
					const current = navPage(route.page) === p;
					return (
						<a
							key={p}
							className="nav-item"
							aria-current={current ? (route.page === p ? "page" : "true") : undefined}
							href={`#/${p}`}
						>
							<Icon name={PAGES[p].icon} filled={current} />
							<span>{PAGES[p].label}</span>
						</a>
					);
				})}
			</nav>
			<div className="panel grow">
				<SourceList count={count} />
			</div>
		</aside>
	);
}

/* ---------------- Top bar ---------------- */

/**
 * Source switcher: a menu button (APG). The chevron points down because the
 * menu opens below; the menu aligns to the button's right edge so it opens
 * into the page. Keyboard: Enter/Space/↓ open and focus the checked item,
 * ↑↓ Home End move, Enter/Space choose, Escape and Tab close and return focus.
 * On phones the same menu sits at the bottom edge, where the thumb is.
 */
function SourceSwitch({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const [open, setOpen] = useState(false);
	const wrap = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const ids = SOURCE_IDS.filter((id) => available(id, count));

	const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];
	const close = (refocus: boolean) => {
		setOpen(false);
		if (refocus) button.current?.focus();
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: items() reads the menu that just rendered
	useEffect(() => {
		if (!open) return;
		const all = items();
		(all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
		const outside = (e: Event) => {
			if (!wrap.current?.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [open]);

	const onMenuKey = (e: KeyboardEvent) => {
		const all = items();
		const i = all.indexOf(document.activeElement as HTMLElement);
		const go = (n: number) => {
			e.preventDefault();
			all[(n + all.length) % all.length]?.focus();
		};
		if (e.key === "ArrowDown") go(i + 1);
		else if (e.key === "ArrowUp") go(i - 1);
		else if (e.key === "Home") go(0);
		else if (e.key === "End") go(all.length - 1);
		else if (e.key === "Escape") {
			e.preventDefault();
			close(true);
		} else if (e.key === "Tab") setOpen(false);
	};

	return (
		<div className="switch-wrap" ref={wrap}>
			<button
				ref={button}
				type="button"
				className="source-btn"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown" || e.key === "ArrowUp") {
						e.preventDefault();
						setOpen(true);
					}
				}}
			>
				<span className="source-btn-label">{t("Source")}</span>
				{sourceName(providerId)}
				<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
					<path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				</svg>
			</button>
			{open && (
				<div className="menu" role="menu" aria-label={t("Show stats from")} ref={menu} onKeyDown={onMenuKey}>
					{ids.map((id) => (
						<button
							key={id}
							type="button"
							role="menuitemradio"
							aria-checked={providerId === id}
							tabIndex={-1}
							className="menu-item"
							onClick={() => {
								setProvider(id);
								close(true);
							}}
						>
							{/* Leading check, as in Apple and web menus; empty slot keeps names aligned. */}
							<span className="menu-check" aria-hidden="true">
								{providerId === id && <Icon name="check" size={16} />}
							</span>
							<span className="menu-text">
								<span className="menu-name">{sourceName(id)}</span>
								<span className="menu-sub">{sourceDetail(id, count)}</span>
							</span>
						</button>
					))}
					<hr className="menu-sep" />
					<button
						type="button"
						role="menuitem"
						tabIndex={-1}
						className="menu-item is-link"
						onClick={() => {
							close(false);
							location.hash = "#/sources";
						}}
					>
						<span className="menu-check" aria-hidden="true" />
						<span className="menu-text">{t("Manage sources")}</span>
						<Icon name="chevron" size={16} />
					</button>
				</div>
			)}
		</div>
	);
}

/**
 * Period: one choice out of eight, filtering the same page. Material 3 calls
 * this a single-select filter chip row (segmented buttons stop at five
 * options); underneath it is a radio group: one tab stop, arrow keys choose.
 */
function TopBar({ count }: { count: number | null }) {
	const { provider, periodId, setPeriod } = useApp();
	const bar = useRef<HTMLDivElement>(null);
	// On a phone the row scrolls; keep the chosen period in view.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the period changes
	useLayoutEffect(() => {
		bar.current
			?.querySelector<HTMLElement>("input:checked")
			?.closest("label")
			?.scrollIntoView({ inline: "center", block: "nearest" });
	}, [periodId]);
	// When the row is wider than the bar, a solid arrow at each cut edge says
	// there is more, and moves the row along by a few chips.
	const [edges, setEdges] = useState({ left: false, right: false });
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new source can bring other periods, a new period another chosen chip
	useEffect(() => {
		const row = bar.current?.querySelector<HTMLElement>(".chips .choice-options");
		if (!row) return;
		const measure = () => {
			const left = row.scrollLeft > 2;
			const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 2;
			setEdges((was) => (was.left === left && was.right === right ? was : { left, right }));
			// Only whole chips are shown: one cut by an edge or sitting under an
			// arrow is hidden until the row moves, so no half word is ever visible.
			const box = row.getBoundingClientRect();
			const from = box.left + (left ? 36 : 0) - 1;
			const to = box.right - (right ? 36 : 0) + 1;
			for (const chip of row.querySelectorAll<HTMLElement>(".choice-opt")) {
				const r = chip.getBoundingClientRect();
				// The chosen period always stays, even where the row is narrower than it.
				const chosen = chip.querySelector("input:checked") !== null;
				chip.classList.toggle("is-clipped", !chosen && (r.left < from || r.right > to));
			}
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(row);
		row.addEventListener("scroll", measure, { passive: true });
		return () => {
			ro.disconnect();
			row.removeEventListener("scroll", measure);
		};
	}, [provider.id, periodId]);
	const nudge = (dir: 1 | -1) => {
		const row = bar.current?.querySelector<HTMLElement>(".chips .choice-options");
		row?.scrollBy({ left: dir * row.clientWidth * 0.6, behavior: "smooth" });
	};
	return (
		<div className={`topbar${edges.left ? " is-cut-left" : ""}${edges.right ? " is-cut-right" : ""}`} ref={bar}>
			<div className="chips-wrap">
				{/* Pointer helpers only: keyboard users move through the chips with the arrow keys. */}
				<button type="button" className="chips-edge is-left" tabIndex={-1} aria-hidden="true" onClick={() => nudge(-1)}>
					<Icon name="back" size={16} />
				</button>
				<button type="button" className="chips-edge is-right" tabIndex={-1} aria-hidden="true" onClick={() => nudge(1)}>
					<Icon name="chevron" size={16} />
				</button>
				<Choice
					variant="chips"
					legend={t("Period")}
					hideLegend
					className="chips"
					value={periodId}
					onChange={(p) => {
						setPeriod(p);
					}}
					options={provider.periods.map((p) => ({ value: p, label: CHIP[p] }))}
				/>
			</div>
			{/* Share sits with the period it will show, left of the source. */}
			<a className="btn-outline is-small topbar-share" href="#/share">
				<Icon name="share" size={16} />
				{t("Share")}
			</a>
			<SourceSwitch count={count} />
		</div>
	);
}

/* ---------------- Main ---------------- */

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

function hasAnySource(count: number | null): boolean {
	return SOURCE_IDS.some((id) => available(id, count));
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

function Main({ route, count }: { route: Route; count: number | null }) {
	const ref = useRef<HTMLElement>(null);
	const first = useRef(true);
	const key = `${route.page}?${route.params}`;
	// After navigating, start at the top and put focus on the new page's
	// heading, so keyboard and screen-reader users land where the page starts.
	// biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
	useEffect(() => {
		ref.current?.scrollTo({ top: 0 });
		window.scrollTo({ top: 0 });
		if (first.current) {
			first.current = false;
			return;
		}
		const h1 = ref.current?.querySelector<HTMLElement>("h1");
		if (h1) {
			h1.tabIndex = -1;
			h1.focus({ preventScroll: true });
		}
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
	// Leaving the connect screen (after an import far down on a phone) starts the stats at the top.
	const wasWelcome = useRef(welcome);
	useEffect(() => {
		if (wasWelcome.current && !welcome) {
			ref.current?.scrollTo({ top: 0 });
			window.scrollTo({ top: 0 });
		}
		wasWelcome.current = welcome;
	}, [welcome]);
	// Pages that don't depend on the period (Sources, History) hide the period bar.
	const showBar = !welcome && !NO_PERIOD.has(route.page);
	return (
		<main ref={ref} id="main" className="panel main" tabIndex={-1}>
			<LoadBar />
			{!welcome && <DemoBanner />}
			{showBar && <TopBar count={count} />}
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

/* ---------------- Phone tab bar ---------------- */

/**
 * Four destinations in a thumb-width bar (Material 3: three to five); the
 * rest sit behind "More". "More" opens a modal sheet from the bottom edge it
 * belongs to: a native <dialog>, so Escape closes it, focus stays inside
 * and returns to "More" afterwards. The label stays "More"; the filled icon
 * on a Mint pill says one of its pages is open.
 */
function BottomNav({ route }: { route: Route }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const main: Page[] = ["", "tracks", "artists"];
	const rest: Page[] = [
		"year",
		"compare",
		"albums",
		"genres",
		"times",
		"history",
		"datatrail",
		"share",
		"sources",
		"settings",
	];
	const inRest = rest.includes(route.page);
	// biome-ignore lint/correctness/useExhaustiveDependencies: close the sheet after navigating
	useEffect(() => dialog.current?.close(), [route.page]);
	return (
		<>
			<dialog
				ref={dialog}
				className="sheet"
				aria-labelledby="more-title"
				// A click on the backdrop lands on the dialog element itself.
				onClick={(e) => e.target === dialog.current && dialog.current?.close()}
			>
				<div className="sheet-head">
					<h2 id="more-title">{t("More pages")}</h2>
					<button type="button" className="icon-btn" aria-label={t("Close")} onClick={() => dialog.current?.close()}>
						<Icon name="close" size={20} />
					</button>
				</div>
				<nav aria-label={t("More pages")}>
					{rest.map((p) => {
						const current = navPage(route.page) === p;
						return (
							<a
								key={p}
								className="sheet-item"
								aria-current={current ? (route.page === p ? "page" : "true") : undefined}
								href={`#/${p}`}
								// The open page (or one whose link only differs in ?period=) doesn't change
								// route.page, so the effect below wouldn't close the sheet.
								onClick={() => dialog.current?.close()}
							>
								<Icon name={PAGES[p].icon} filled={current} />
								{PAGES[p].label}
							</a>
						);
					})}
				</nav>
			</dialog>
			<nav className="bottom-nav" aria-label={t("Pages")}>
				{main.map((p) => {
					const current = navPage(route.page) === p;
					return (
						<a key={p} aria-current={current ? (route.page === p ? "page" : "true") : undefined} href={`#/${p}`}>
							<span className="nav-pill">
								<Icon name={PAGES[p].icon} filled={current} />
							</span>
							<span>{PAGES[p].label}</span>
						</a>
					);
				})}
				<button
					type="button"
					aria-haspopup="dialog"
					data-active={inRest || undefined}
					onClick={() => dialog.current?.showModal()}
				>
					<span className="nav-pill">
						<Icon name="more" filled={inRest} />
					</span>
					<span>{t("More")}</span>
					{inRest && <SrOnly>{t(", {page} is open", { page: PAGES[route.page].label })}</SrOnly>}
				</button>
			</nav>
		</>
	);
}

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
	return (
		<div className="shell">
			{/* A button, not a "#main" link: the hash is the router here. */}
			<button type="button" className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
				{t("Skip to content")}
			</button>
			<Sidebar route={route} count={count} />
			<Main route={route} count={count} />
			<BottomNav route={route} />
		</div>
	);
}

export function WebApp() {
	return (
		<AppStateProvider>
			<Shell />
		</AppStateProvider>
	);
}
