/**
 * App shell: sidebar, top bar with period and source, page, footer, and the
 * phone tab bar. Placement decisions are commented where they're made.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import { isConnected, PROVIDERS } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import { supports } from "../../shared/providers/types";
import type { ProviderId } from "../../shared/settings/registry";
import { BRAND } from "../brand";
import { Icon, type IconName, Lockup, Logo } from "./components";
import { DATA_CHANGED, useLiveRefresh } from "./data";
import { SourcesView, usePlayCount } from "./sources";
import { AlbumsView, ArtistsView, GenresView, HistoryView, HomeView, TimesView, TracksView } from "./views";

/** One name per page, the same in the sidebar, the tab bar and the title. */
const PAGES = {
	"": { label: "Home", icon: "home" },
	tracks: { label: "Tracks", icon: "tracks" },
	artists: { label: "Artists", icon: "artists" },
	albums: { label: "Albums", icon: "albums" },
	genres: { label: "Genres", icon: "genres" },
	times: { label: "Listening times", icon: "rhythm" },
	history: { label: "History", icon: "history" },
	sources: { label: "Sources", icon: "sources" },
} satisfies Record<string, { label: string; icon: IconName }>;
type Page = keyof typeof PAGES;

interface Route {
	page: Page;
	params: URLSearchParams;
}

function readRoute(): Route {
	const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
	return { page: (path in PAGES ? path : "") as Page, params: new URLSearchParams(query) };
}

function useRoute(): Route {
	const [route, setRoute] = useState<Route>(readRoute);
	useEffect(() => {
		const on = () => setRoute(readRoute());
		window.addEventListener("hashchange", on);
		return () => window.removeEventListener("hashchange", on);
	}, []);
	return route;
}

/** Short chip labels; the full name is in the tooltip and the page kicker. */
const CHIP: Record<PeriodId, string> = {
	today: "Today",
	"this-week": "This week",
	"this-month": "This month",
	"last-month": "Last month",
	"last-4-weeks": "4 weeks",
	"last-6-months": "6 months",
	"this-year": "This year",
	"all-time": "All time",
};

const SOURCE_IDS: ProviderId[] = ["statsfm", "lastfm", "local"];

export function sourceName(id: ProviderId): string {
	return id === "local" ? "Spotify export" : PROVIDERS[id].name;
}

function sourceDetail(id: ProviderId, count: number | null): string {
	if (id === "statsfm") return `@${readStatsFmConfig()?.username ?? ""}`;
	if (id === "lastfm") return `@${readLastFmConfig()?.username ?? ""}`;
	return `${(count ?? 0).toLocaleString("en")} plays imported`;
}

function available(id: ProviderId, count: number | null): boolean {
	return id === "local" ? (count ?? 0) > 0 : isConnected(id);
}

/* ---------------- Sidebar ---------------- */

function SourceList({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<div className="library">
			<div className="library-head">
				<span>Sources</span>
				{/* Leads to the Sources page, so it's a "go to" chevron, not a "create here" plus. */}
				<a className="text-link" href="#/sources">
					Manage
					<Icon name="chevron" size={16} />
				</a>
			</div>
			{ids.length === 0 ? (
				<p className="note">No source yet.</p>
			) : (
				<ul>
					{ids.map((id) => (
						<li key={id}>
							<button
								type="button"
								className="library-item"
								aria-pressed={providerId === id}
								onClick={() => setProvider(id)}
							>
								{/* Sources aren't data: a neutral glyph, not a data colour. */}
								<span className="library-glyph" aria-hidden="true">
									{sourceName(id).charAt(0)}
								</span>
								<span className="library-text">
									<span className="library-name">{sourceName(id)}</span>
									<span className="library-sub">{sourceDetail(id, count)}</span>
								</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

const NAV: Page[] = ["", "tracks", "artists", "albums", "genres", "times", "history"];

function useNavPages(): Page[] {
	const { provider } = useApp();
	// A page the source can't fill isn't offered (Last.fm has no genres).
	return NAV.filter(
		(p) =>
			(p !== "genres" || supports(provider, "topGenres")) &&
			(p !== "albums" || supports(provider, "topAlbums")) &&
			(p !== "times" || supports(provider, "hourly")),
	);
}

function Sidebar({ route, count }: { route: Route; count: number | null }) {
	const pages = useNavPages();
	return (
		<aside className="sidebar">
			<nav className="panel nav" aria-label="Pages">
				<a className="brand" href="#/" aria-label={`${BRAND.name} home`}>
					<Lockup />
				</a>
				{pages.map((p) => (
					<a key={p} className="nav-item" aria-current={route.page === p ? "page" : undefined} href={`#/${p}`}>
						<Icon name={PAGES[p].icon} />
						<span>{PAGES[p].label}</span>
					</a>
				))}
			</nav>
			<div className="panel grow">
				<SourceList count={count} />
			</div>
		</aside>
	);
}

/* ---------------- Top bar ---------------- */

/**
 * Source switcher at the right end of the top bar. Its menu drops down and
 * aligns to the trigger's right edge, so it opens into the page instead of
 * past the window. On phones the same list comes up as a sheet from the
 * bottom, where the thumb is.
 */
function SourceSwitch({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) return;
		const close = (e: Event) => {
			if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", close);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", close);
		};
	}, [open]);
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<div className="switch-wrap" ref={ref}>
			<button
				type="button"
				className="source-btn"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				<span className="source-btn-label">Source</span>
				{sourceName(providerId)}
				{/* Points down: the menu opens below the button. */}
				<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
					<path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				</svg>
			</button>
			{open && (
				<div className="menu" role="menu">
					{ids.map((id) => (
						<button
							key={id}
							type="button"
							role="menuitemradio"
							aria-checked={providerId === id}
							className="menu-item"
							onClick={() => {
								setProvider(id);
								setOpen(false);
							}}
						>
							<span>
								<span className="menu-name">{sourceName(id)}</span>
								<span className="menu-sub">{sourceDetail(id, count)}</span>
							</span>
							{providerId === id && <span className="menu-check">✓</span>}
						</button>
					))}
					<button
						type="button"
						role="menuitem"
						className="menu-item is-link"
						onClick={() => {
							setOpen(false);
							location.hash = "#/sources";
						}}
					>
						Manage sources
						<Icon name="chevron" size={16} />
					</button>
				</div>
			)}
		</div>
	);
}

function TopBar({ count }: { count: number | null }) {
	const { provider, periodId, setPeriod } = useApp();
	const chips = useRef<HTMLFieldSetElement>(null);
	// On a phone the row scrolls; keep the chosen period in view.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the period changes
	useLayoutEffect(() => {
		chips.current
			?.querySelector<HTMLElement>("[aria-pressed='true']")
			?.scrollIntoView({ inline: "center", block: "nearest" });
	}, [periodId]);
	return (
		<div className="topbar">
			<fieldset className="chips" aria-label="Period" ref={chips}>
				{provider.periods.map((p) => (
					<button
						key={p}
						type="button"
						aria-pressed={p === periodId}
						className="chip"
						title={PERIOD_LABELS[p]}
						onClick={() => setPeriod(p)}
					>
						{CHIP[p]}
					</button>
				))}
			</fieldset>
			<SourceSwitch count={count} />
		</div>
	);
}

/* ---------------- Welcome ---------------- */

function Welcome() {
	// Each card opens its own form, so the three choices really are three.
	const cards: { add: string; title: string; text: string }[] = [
		{ add: "statsfm", title: "stats.fm", text: "Connect with your username. Full history, listening time and covers." },
		{ add: "lastfm", title: "Last.fm", text: "Your username and a Last.fm API key. Counts plays, not time." },
		{ add: "import", title: "Spotify export", text: "Import the history Spotify sends you. No account needed." },
	];
	return (
		<div className="welcome">
			<Logo size={72} />
			<h1 className="wordmark">{BRAND.wordmark}</h1>
			<p className="welcome-tag">{BRAND.tagline}</p>
			<p className="lead">
				See what you've really been listening to. Pick a source below. Everything stays in your browser.
			</p>
			<div className="welcome-cards">
				{cards.map((c) => (
					<a key={c.add} className="welcome-card" href={`#/sources?add=${c.add}`}>
						<strong>{c.title}</strong>
						<span>{c.text}</span>
						<span className="welcome-go">
							{c.add === "import" ? "Import" : "Connect"}
							<Icon name="chevron" size={16} />
						</span>
					</a>
				))}
			</div>
			<p className="note">
				Built on{" "}
				<a className="credit" href="https://github.com/Xndr2/listening-stats" target="_blank" rel="noreferrer noopener">
					Listening Stats by Xndr
				</a>
				.
			</p>
		</div>
	);
}

/* ---------------- Main ---------------- */

function PageView({ route }: { route: Route }) {
	switch (route.page) {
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
		case "sources":
			return <SourcesView focus={route.params.get("add") ?? undefined} />;
		default:
			return <HomeView />;
	}
}

function hasAnySource(count: number | null): boolean {
	return SOURCE_IDS.some((id) => available(id, count));
}

function Main({ route, count }: { route: Route; count: number | null }) {
	const ref = useRef<HTMLElement>(null);
	const key = `${route.page}?${route.params}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll to top on navigation
	useEffect(() => {
		ref.current?.scrollTo({ top: 0 });
		window.scrollTo({ top: 0 });
	}, [key]);
	const welcome = route.page === "" && count !== null && !hasAnySource(count);
	// Pages that don't depend on the period (Sources, History) hide the period bar.
	const showBar = !welcome && route.page !== "sources" && route.page !== "history";
	return (
		<main ref={ref} className="panel main">
			{showBar && <TopBar count={count} />}
			{welcome ? <Welcome /> : <PageView route={route} />}
			<footer className="footer">
				<span>
					{BRAND.name} is built on{" "}
					<a href="https://github.com/Xndr2/listening-stats" target="_blank" rel="noreferrer noopener">
						Listening Stats
					</a>{" "}
					by{" "}
					<a href="https://github.com/Xndr2" target="_blank" rel="noreferrer noopener">
						Xndr
					</a>{" "}
					(MIT). Thanks for the groundwork. Not affiliated with Spotify.
				</span>
				<a href={`https://github.com/${BRAND.repo}`} target="_blank" rel="noreferrer noopener">
					Code on GitHub ↗
				</a>
			</footer>
		</main>
	);
}

/* ---------------- Phone tab bar ---------------- */

/**
 * Four destinations fit a thumb-width tab bar; the rest sit behind "More",
 * which opens as a sheet from the bottom edge it's attached to.
 */
function BottomNav({ route }: { route: Route }) {
	const pages = useNavPages();
	const [more, setMore] = useState(false);
	const main: Page[] = ["", "tracks", "artists"];
	const rest = [...pages.filter((p) => !main.includes(p)), "sources" as Page];
	const inRest = rest.includes(route.page);
	// biome-ignore lint/correctness/useExhaustiveDependencies: close the sheet after navigating
	useEffect(() => setMore(false), [route.page]);
	return (
		<>
			{more && (
				<div className="sheet-backdrop" onClick={() => setMore(false)} aria-hidden="true">
					<nav className="sheet" aria-label="More pages" onClick={(e) => e.stopPropagation()}>
						{rest.map((p) => (
							<a key={p} className="sheet-item" aria-current={route.page === p ? "page" : undefined} href={`#/${p}`}>
								<Icon name={PAGES[p].icon} />
								{PAGES[p].label}
							</a>
						))}
					</nav>
				</div>
			)}
			<nav className="bottom-nav" aria-label="Pages">
				{main.map((p) => (
					<a key={p} aria-current={route.page === p ? "page" : undefined} href={`#/${p}`}>
						<Icon name={PAGES[p].icon} />
						<span>{PAGES[p].label}</span>
					</a>
				))}
				<button
					type="button"
					aria-expanded={more}
					aria-current={inRest ? "page" : undefined}
					onClick={() => setMore(!more)}
				>
					<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
						<circle cx="5" cy="12" r="2" fill="currentColor" />
						<circle cx="12" cy="12" r="2" fill="currentColor" />
						<circle cx="19" cy="12" r="2" fill="currentColor" />
					</svg>
					<span>{inRest ? PAGES[route.page].label : "More"}</span>
				</button>
			</nav>
		</>
	);
}

function Shell() {
	const route = useRoute();
	const [count, recount] = usePlayCount();
	useLiveRefresh();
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
	useEffect(() => {
		document.title = route.page === "" ? BRAND.name : `${PAGES[route.page].label} · ${BRAND.name}`;
	}, [route.page]);
	return (
		<div className="shell">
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
