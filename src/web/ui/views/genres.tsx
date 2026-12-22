/** Genres page and grid. */
import { useEffect, useRef } from "react";
import { useApp } from "../../../app/state";
import { clearLookupResult } from "../../../shared/enrichment/artists";
import { t } from "../../../shared/i18n/i18n";
import type { TopGenre } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { GenreTile } from "../components/cards";
import { GenreLookup, useGenresDuringLookup, useLookup } from "../components/genre-lookup";
import { genreTones, useStat, useSupports } from "../data";
import { InkGenres } from "../fx/ink-genres";
import { isEmpty, Page, RankSwitch, Unavailable, useGridColumns, useShownKey } from "./shared";

export function GenreGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopGenre[]>("topGenres", { limit });
	const byTime = useShownKey(q, useApp().rank) === "minutes";
	const grid = (
		<Loaded
			q={q}
			empty={isEmpty}
			emptyText={t("No genres for this period.")}
			skeleton={<div className="genres skeleton-row" />}
		>
			{(d) => {
				const tones = genreTones(d.map((g) => g.name));
				// On Home, whole rows only: eight tiles in seven columns left one alone.
				const list = shelf ? d.slice(0, Math.max(cols, Math.min(d.length, cols * Math.floor(d.length / cols)))) : d;
				return (
					<ol className="genres" ref={shelf ? gridRef : undefined}>
						{list.map((g, i) => (
							<GenreTile key={g.name} g={g} tone={tones[i]} byTime={byTime} />
						))}
					</ol>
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

/** The Genres page's one showpiece: the top six as ink you can pour together. */
function InkPanel() {
	const q = useStat<TopGenre[]>("topGenres", { limit: 50 });
	const { window, rank } = useApp();
	const byTime = useShownKey(q, rank) === "minutes";
	const { running } = useLookup();
	// While artists are looked up the tiles fill in below; the drops keep still until the numbers have settled.
	const settled = useRef<{ period: string; genres: TopGenre[] }>(undefined);
	if (!running && q.data) settled.current = { period: window.id, genres: q.data };
	const list = (settled.current?.period === window.id ? settled.current.genres : []).slice(0, 6);
	if (list.length < 2) return null;
	// Six drops, eight colours: each drop gets its own, and the same one as its tile below.
	const tones = genreTones(list.map((g) => g.name));
	return (
		<InkGenres
			byTime={byTime}
			items={list.map((g, i) => ({ name: g.name, share: g.share, both: g.both, tone: tones[i] }))}
		/>
	);
}

/** Only points at the tiles when there are tiles to pick. */
function GenreHint() {
	const q = useStat<TopGenre[]>("topGenres", { limit: 50 });
	if (!q.data?.length) return null;
	return <p className="note genre-hint">{t("Pick a genre to see its artists.")}</p>;
}

export function GenresView() {
	const ok = useSupports("topGenres");
	useGenresDuringLookup();
	useEffect(() => clearLookupResult, []);
	return (
		<Page title={t("Genres")} aside={ok && <RankSwitch />}>
			{ok ? (
				<>
					<GenreLookup />
					<InkPanel />
					<GenreHint />
					<GenreGrid limit={50} />
				</>
			) : (
				<Unavailable what={t("genres")} />
			)}
		</Page>
	);
}
