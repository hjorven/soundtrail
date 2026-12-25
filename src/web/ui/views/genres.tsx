/** Genres page and grid. */
import { useEffect, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../../app/format";
import { useApp } from "../../../app/state";
import { clearLookupResult } from "../../../shared/enrichment/artists";
import { t } from "../../../shared/i18n/i18n";
import type { TopGenre } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { GenreTile } from "../components/cards";
import { num } from "../components/format";
import { ALL_GENRES } from "../components/genre-artists";
import { GenreLookup, useGenresDuringLookup, useLookup } from "../components/genre-lookup";
import { GenreShapes, StageShapes } from "../components/shapes";
import { genreTones, useStat, useSupports } from "../data";
import { INK_HINT, InkGenres } from "../fx/ink-genres";
import { ListTools } from "./copy-list";
import { isEmpty, Page, Unavailable, useGridColumns, useShownKey } from "./shared";

/** So many show at first. */
const FIRST = 50;

export function GenreGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopGenre[]>("topGenres", { limit });
	const byTime = useShownKey(q, useApp().rank) === "minutes";
	const [all, setAll] = useState(false);
	const box = useRef<HTMLOListElement>(null);
	const showAll = () => {
		setAll(true);
		// The button goes away: the first new tile takes the focus.
		requestAnimationFrame(() => box.current?.children[FIRST]?.querySelector("a")?.focus({ preventScroll: true }));
	};
	const grid = (
		<Loaded
			q={q}
			empty={isEmpty}
			emptyText={t("No genres for this period.")}
			skeleton={<GenreShapes n={shelf ? 8 : 24} />}
		>
			{(d) => {
				const tones = genreTones(d.map((g) => g.name));
				// On Home, whole rows only: eight tiles in seven columns left one alone.
				const list = shelf
					? d.slice(0, Math.max(cols, Math.min(d.length, cols * Math.floor(d.length / cols))))
					: all
						? d
						: d.slice(0, FIRST);
				return (
					<>
						<ol className="genres" ref={shelf ? gridRef : box}>
							{list.map((g, i) => (
								<GenreTile key={g.name} g={g} tone={tones[i]} byTime={byTime} />
							))}
						</ol>
						{!shelf && list.length < d.length && (
							<p className="note genres-rest">
								{t("The first {n} of {total} genres.", { n: FIRST, total: num(d.length) })}{" "}
								<button type="button" className="link" onClick={showAll}>
									{t("Show all {n}", { n: num(d.length) })}
								</button>
							</p>
						)}
					</>
				);
			}}
		</Loaded>
	);
	// The Genres page has its own, above the grid.
	return (
		<>
			{grid}
			{shelf && q.data?.length === 0 && <GenreLookup />}
		</>
	);
}

/** Where the drops of the placeholder lie. */
const DROPS: [number, number, number][] = [
	[24, 26, 26],
	[72, 25, 25],
	[15, 60, 22],
	[50, 55, 22],
	[36, 86, 21],
	[80, 82, 21],
];

/** The Genres page's one showpiece: the top six as ink you can pour together. */
function InkPanel() {
	const q = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES });
	const { window, rank, provider } = useApp();
	const byTime = useShownKey(q, rank) === "minutes";
	const { running } = useLookup();
	// While artists are looked up the tiles fill in below; the drops keep still until the numbers have settled.
	const settled = useRef<{ period: string; genres: TopGenre[] }>(undefined);
	if (!running && q.data) settled.current = { period: window.id, genres: q.data };
	const list = (settled.current?.period === window.id ? settled.current.genres : []).slice(0, 6);
	// stats.fm without Plus gives no play counts: there is nothing to add up, so no place is kept for it.
	if (q.data === undefined && q.status === "loading" && !running && provider.perItemCounts())
		return <StageShapes title={t("Mix your genres")} aside={INK_HINT} stage="ink-stage" discs={DROPS} />;
	const items = list.flatMap(({ name, share, both }) => (share === undefined ? [] : [{ name, share, both }]));
	if (list.length < 2 || items.length < list.length) return null;
	// Six drops, eight colours: each drop gets its own, and the same one as its tile below.
	const tones = genreTones(list.map((g) => g.name));
	return <InkGenres byTime={byTime} items={items.map((g, i) => ({ ...g, tone: tones[i] }))} />;
}

/** Only points at the tiles when there are tiles to pick. */
function GenreHint() {
	const q = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES });
	const waiting = q.data === undefined && q.status === "loading";
	if (!q.data?.length && !waiting) return null;
	return (
		<p className={`note genre-hint${waiting ? " is-waiting" : ""}`} aria-hidden={waiting}>
			{t("Pick a genre to see its songs and artists.")}
			{q.data?.[0]?.share === undefined && !waiting && ` ${t("stats.fm gives only the order here, no play counts.")}`}
		</p>
	);
}

export function GenresView() {
	const ok = useSupports("topGenres");
	const q = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES });
	const { running } = useLookup();
	useGenresDuringLookup();
	useEffect(() => clearLookupResult, []);
	return (
		<Page
			title={t("Genres")}
			aside={
				ok && (
					<ListTools
						q={q}
						// While artists are looked up the shares still change.
						list={running ? undefined : q.data?.slice(0, FIRST).map((g) => ({ ...g, name: genreTitle(g.name) }))}
						title={t("Genres")}
						value={(g) => (g.share === undefined ? null : formatShare(g.share))}
					/>
				)
			}
		>
			{ok ? (
				<>
					<InkPanel />
					{/* Under the drops: how many artists are looked up is known last and would push them down. */}
					<GenreLookup />
					<GenreHint />
					<GenreGrid limit={ALL_GENRES} />
				</>
			) : (
				<Unavailable what={t("genres")} />
			)}
		</Page>
	);
}
