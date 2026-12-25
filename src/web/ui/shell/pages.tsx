/**
 * The code of each page, fetched when it is first needed, so opening the app loads one page and
 * not all of them. What isn't needed yet follows while the browser is idle: a page change then
 * waits for nothing. The service worker stores every part with the release, so all of them open
 * offline too.
 */
import { type ReactNode, useEffect, useReducer, useState } from "react";
import { t } from "../../../shared/i18n/i18n";
import { focusHeading } from "../a11y";
import type { Route } from "../route";
import type { Page } from "./routes";

interface PageProps {
	route: Route;
	/** There is a source with plays. */
	connected: boolean;
	/** Connect only: its success is still on screen, so the stats have to wait. */
	onBusy: (busy: boolean) => void;
}
type Draw = (props: PageProps) => ReactNode;
export type PageCode = Page | "connect";

const LOAD: Record<PageCode, () => Promise<Draw>> = {
	"": () => import("../views/home").then((m) => () => <m.HomeView />),
	connect: () => import("../connect").then((m) => (p) => <m.Connect onBusy={p.onBusy} />),
	tracks: () => import("../views/tracks").then((m) => () => <m.TracksView />),
	artists: () => import("../views/artists").then((m) => () => <m.ArtistsView />),
	albums: () => import("../views/albums").then((m) => () => <m.AlbumsView />),
	genres: () => import("../views/genres").then((m) => () => <m.GenresView />),
	genre: () => import("../genre").then((m) => (p) => <m.GenreView name={p.route.params.get("name") ?? ""} />),
	times: () => import("../views/times").then((m) => () => <m.TimesView />),
	history: () => import("../views/history").then((m) => () => <m.HistoryView />),
	artist: () =>
		import("../artist").then((m) => ({ route: { params } }) => (
			<m.ArtistView name={params.get("name") ?? ""} id={params.get("id") ?? undefined} />
		)),
	track: () =>
		import("../track").then((m) => ({ route: { params } }) => (
			<m.TrackView name={params.get("name") ?? ""} artist={params.get("artist") ?? ""} />
		)),
	album: () =>
		import("../album").then((m) => ({ route: { params } }) => (
			<m.AlbumView
				name={params.get("name") ?? ""}
				artist={params.get("artist") ?? ""}
				id={params.get("id") ?? undefined}
			/>
		)),
	year: () => import("../year").then((m) => () => <m.YearView />),
	share: () => import("../share/view").then((m) => () => <m.ShareView />),
	charts: () => import("../views/charts").then((m) => () => <m.ChartsView />),
	compare: () =>
		import("../compare").then((m) => ({ route: { params }, connected }) => (
			<m.CompareView key={params.get("t") ?? ""} connected={connected} code={params.get("t")} />
		)),
	datatrail: () => import("../datatrail").then((m) => () => <m.DataTrailView />),
	sources: () =>
		import("../sources/page").then((m) => (p) => <m.SourcesView focus={p.route.params.get("add") ?? undefined} />),
	settings: () => import("../sources/settings").then((m) => () => <m.SettingsView />),
};

const ready = new Map<PageCode, Draw>();
const loading = new Map<PageCode, Promise<void>>();

export const isPageReady = (page: PageCode): boolean => ready.has(page);

/** Fails when the part can't be fetched; the next call tries again. */
export function loadPage(page: PageCode): Promise<void> {
	let p = loading.get(page);
	if (!p) {
		p = LOAD[page]().then((draw) => {
			ready.set(page, draw);
		});
		loading.set(page, p);
		p.catch(() => loading.delete(page));
	}
	return p;
}

const idle = () =>
	new Promise<void>((done) => {
		// Safari has no requestIdleCallback.
		if (typeof requestIdleCallback === "function") requestIdleCallback(() => done(), { timeout: 5000 });
		else setTimeout(done, 300);
	});

/** Fetches the other pages one by one, between everything else. Gives up at the first that fails. */
export async function loadOtherPages(): Promise<void> {
	for (const page of Object.keys(LOAD) as PageCode[]) {
		await idle();
		await loadPage(page);
	}
}

/** Draws a page. Usually its code is there by now (route.ts waits for it); if not, it appears once it is. */
export function PageView({ page, ...props }: PageProps & { page: PageCode }) {
	const [, arrived] = useReducer((n: number) => n + 1, 0);
	const [failed, setFailed] = useState<PageCode | null>(null);
	const draw = ready.get(page);
	useEffect(() => {
		if (ready.has(page)) return;
		let gone = false;
		loadPage(page).then(
			() => {
				if (gone) return;
				arrived();
				// Whatever was focused left with the page before.
				if (document.activeElement === document.body) requestAnimationFrame(() => focusHeading());
			},
			() => !gone && setFailed(page),
		);
		return () => {
			gone = true;
		};
	}, [page]);
	if (draw) return <>{draw(props)}</>;
	if (failed !== page) return null;
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">{t("This page couldn't be loaded.")}</h1>
			</header>
			<div className="content">
				<div className="empty-page">
					<p>{t("Check your internet connection, then load it again.")}</p>
					<button type="button" className="btn-outline is-small" onClick={() => location.reload()}>
						{t("Reload")}
					</button>
				</div>
			</div>
		</>
	);
}
