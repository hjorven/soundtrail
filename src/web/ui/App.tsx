import { useEffect, useReducer, useRef, useState } from "react";
import { AppStateProvider, useApp } from "../../app/state";
import { EVENTS, listen } from "../../shared/constants/events";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import { isConnected, PROVIDERS } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { TopArtist } from "../../shared/providers/types";
import type { ProviderId } from "../../shared/settings/registry";
import { BRAND, TONES } from "../brand";
import { Icon, Lockup, Logo } from "./components";
import { DATA_CHANGED, toneOf, useStat } from "./data";
import { hasAnySource, SourcesView, usePlayCount } from "./sources";
import { AlbumsView, ArtistsView, GenresView, HistoryView, HomeView, RhythmView, TracksView } from "./views";

const ROUTES = {
	"": { label: "Home", icon: "home", view: HomeView },
	tracks: { label: "Top tracks", icon: "tracks", view: TracksView },
	artists: { label: "Top artists", icon: "artists", view: ArtistsView },
	albums: { label: "Top albums", icon: "albums", view: AlbumsView },
	genres: { label: "Genres", icon: "genres", view: GenresView },
	rhythm: { label: "When you listen", icon: "rhythm", view: RhythmView },
	history: { label: "Recently played", icon: "history", view: HistoryView },
	sources: { label: "Sources", icon: "sources", view: SourcesView },
} as const;
type Route = keyof typeof ROUTES;

/** Shorter labels for the filter chips. */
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

function read(): Route {
	const r = location.hash.replace(/^#\/?/, "");
	return (r in ROUTES ? r : "") as Route;
}

function useRoute(): Route {
	const [route, setRoute] = useState<Route>(read);
	useEffect(() => {
		const on = () => setRoute(read());
		window.addEventListener("hashchange", on);
		return () => window.removeEventListener("hashchange", on);
	}, []);
	return route;
}

function accountLabel(id: ProviderId): string | undefined {
	if (id === "statsfm") return readStatsFmConfig()?.username;
	if (id === "lastfm") return readLastFmConfig()?.username;
	return undefined;
}

function SourceList({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids: ProviderId[] = ["statsfm", "lastfm", "local"];
	return (
		<div className="library">
			<div className="library-head">
				<span>Your sources</span>
				<a className="icon-btn" href="#/sources" aria-label="Add a source" title="Add a source">
					<Icon name="plus" />
				</a>
			</div>
			<ul>
				{ids
					.filter((id) => (id === "local" ? (count ?? 0) > 0 : isConnected(id)))
					.map((id) => (
						<li key={id}>
							<button
								type="button"
								className={`library-item${providerId === id ? " is-active" : ""}`}
								onClick={() => setProvider(id)}
							>
								<span className="library-art" style={{ background: toneOf(id) }}>
									{PROVIDERS[id].name.charAt(0)}
								</span>
								<span className="library-text">
									<span className="library-name">{id === "local" ? "Imported history" : PROVIDERS[id].name}</span>
									<span className="library-sub">
										{id === "local" ? `${count ?? 0} plays` : `Profile · ${accountLabel(id) ?? ""}`}
									</span>
								</span>
							</button>
						</li>
					))}
			</ul>
		</div>
	);
}

function Sidebar({ route, count }: { route: Route; count: number | null }) {
	return (
		<aside className="sidebar">
			<nav className="panel nav">
				<a className="brand" href="#/" aria-label={BRAND.name}>
					<Lockup />
				</a>
				{(Object.keys(ROUTES) as Route[])
					.filter((r) => r !== "sources")
					.map((r) => (
						<a key={r} className={`nav-item${route === r ? " is-active" : ""}`} href={`#/${r}`}>
							<Icon name={ROUTES[r].icon} />
							<span>{ROUTES[r].label}</span>
						</a>
					))}
			</nav>
			<div className="panel grow">
				<SourceList count={count} />
			</div>
		</aside>
	);
}

function TopBar({ route }: { route: Route }) {
	const { provider, periodId, setPeriod, providerId } = useApp();
	if (route === "sources" || route === "history") return null;
	return (
		<div className="topbar">
			<fieldset className="chips" aria-label="Period">
				{provider.periods.map((p) => (
					<button
						key={p}
						type="button"
						aria-pressed={p === periodId}
						className={`chip${p === periodId ? " is-on" : ""}`}
						title={PERIOD_LABELS[p]}
						onClick={() => setPeriod(p)}
					>
						{CHIP[p]}
					</button>
				))}
			</fieldset>
			<a className="source-pill" href="#/sources" title="Change source">
				<span className="dot" />
				{providerId === "local" ? "Imported" : provider.name}
			</a>
		</div>
	);
}

function Welcome() {
	return (
		<div className="welcome">
			<Logo size={72} />
			<h1 className="wordmark">{BRAND.wordmark}</h1>
			<p className="welcome-tag">{BRAND.tagline}</p>
			<p className="lead">
				See what you've really been listening to. Pick where your stats come from; everything stays in your browser.
			</p>
			<p className="muted small">
				Built on{" "}
				<a className="credit" href="https://github.com/Xndr2/listening-stats" target="_blank" rel="noreferrer noopener">
					Listening Stats by Xndr
				</a>
				.
			</p>
			<div className="welcome-cards">
				<a className="welcome-card" href="#/sources" style={{ background: TONES[1] }}>
					<strong>stats.fm</strong>
					<span>Just your username. Full history, minutes and covers.</span>
				</a>
				<a className="welcome-card" href="#/sources" style={{ background: TONES[4] }}>
					<strong>Last.fm</strong>
					<span>Username and your API key.</span>
				</a>
				<a className="welcome-card" href="#/sources" style={{ background: TONES[5] }}>
					<strong>Spotify data</strong>
					<span>Import the streaming history Spotify sends you. No account needed.</span>
				</a>
			</div>
		</div>
	);
}

/** Header gradient follows the top artist, like Spotify's artist pages. */
function useAccent(): string {
	const artists = useStat<TopArtist[]>("topArtists", { limit: 6 });
	return artists.data?.[0]?.name ? toneOf(artists.data[0].name) : "#2ce5a0";
}

function Main({ route, count }: { route: Route; count: number | null }) {
	const ref = useRef<HTMLElement>(null);
	const hue = useAccent();
	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll to top on navigation
	useEffect(() => {
		ref.current?.scrollTo({ top: 0 });
	}, [route]);
	const View = ROUTES[route].view;
	const welcome = route === "" && !hasAnySource(count);
	return (
		<main ref={ref} className="panel main" style={{ "--tone": hue } as React.CSSProperties}>
			<div className="main-bg" />
			{welcome ? (
				<Welcome />
			) : (
				<>
					<TopBar route={route} />
					<View />
				</>
			)}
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
					Source
				</a>
			</footer>
		</main>
	);
}

const SHORT: Partial<Record<Route, string>> = {
	"": "Home",
	tracks: "Tracks",
	artists: "Artists",
	rhythm: "Rhythm",
	sources: "Sources",
};

function BottomNav({ route }: { route: Route }) {
	const items: Route[] = ["", "tracks", "artists", "rhythm", "sources"];
	return (
		<nav className="bottom-nav" aria-label="Main">
			{items.map((r) => (
				<a key={r} className={route === r ? "is-active" : ""} href={`#/${r}`}>
					<Icon name={ROUTES[r].icon} />
					<span>{SHORT[r]}</span>
				</a>
			))}
		</nav>
	);
}

function Shell() {
	const route = useRoute();
	const [count, recount] = usePlayCount();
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
		document.title = route === "" ? BRAND.name : `${ROUTES[route].label} · ${BRAND.name}`;
	}, [route]);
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
