/** Genres page and grid. */
import { useState } from "react";
import { useApp } from "../../../app/state";
import { enrichArtists, statsFmGenresAllowed } from "../../../shared/enrichment/artists";
import { t, tn } from "../../../shared/i18n/i18n";
import type { TopGenre } from "../../../shared/providers/types";
import { setSetting } from "../../../shared/settings/registry";
import { Loaded } from "../components/basics";
import { GenreTile } from "../components/cards";
import { num } from "../components/format";
import { genreTones, refreshAll, useStat, useSupports } from "../data";
import { InkGenres } from "../fx/ink-genres";
import { isEmpty, Page, Unavailable, useGridColumns } from "./shared";

/** Imported history has no genres until its artists are looked up; offer that instead of an empty box. */
function GenresMissing() {
	const { providerId } = useApp();
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<string | null>(null);
	if (providerId !== "local") return <span>{t("No genres for this period.")}</span>;
	const allowed = statsFmGenresAllowed();
	return (
		<span>
			{allowed
				? t("Genres come from looking up your artists. ")
				: t("Genres come from looking up your artists through stats.fm's public search. Only artist names are sent. ")}
			<button
				type="button"
				className="link"
				disabled={busy}
				onClick={async () => {
					setBusy(true);
					try {
						// The button names stats.fm and what is sent: pressing it is the go-ahead.
						if (!allowed) setSetting("genresViaStatsFm", true);
						const n = await enrichArtists(undefined, undefined, undefined, { failLoudly: true });
						setMsg(
							n
								? tn(n, "Found genres for {n} artist.", "Found genres for {n} artists.", num(n))
								: t("No new genres found."),
						);
						refreshAll();
					} catch {
						setMsg(t("The lookup didn't finish. Try again later."));
					} finally {
						setBusy(false);
					}
				}}
			>
				{busy ? t("Looking up…") : allowed ? t("Look up genres now") : t("Look up with stats.fm")}
			</button>
			{msg && <span className="block">{msg}</span>}
		</span>
	);
}

export function GenreGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopGenre[]>("topGenres", { limit });
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<GenresMissing />} skeleton={<div className="genres skeleton-row" />}>
			{(d) => {
				const tones = genreTones(d.map((g) => g.name));
				// On Home, whole rows only: eight tiles in seven columns left one alone.
				const list = shelf ? d.slice(0, Math.max(cols, Math.min(d.length, cols * Math.floor(d.length / cols)))) : d;
				return (
					<ol className="genres" ref={shelf ? gridRef : undefined}>
						{list.map((g, i) => (
							<GenreTile key={g.name} g={g} tone={tones[i]} />
						))}
					</ol>
				);
			}}
		</Loaded>
	);
}

/** The Genres page's one showpiece: the top six as ink you can pour together. */
function InkPanel() {
	const q = useStat<TopGenre[]>("topGenres", { limit: 50 });
	const list = q.data?.slice(0, 6) ?? [];
	if (list.length < 2) return null;
	// Six drops, eight colours: each drop gets its own, and the same one as its tile below.
	const tones = genreTones(list.map((g) => g.name));
	return <InkGenres items={list.map((g, i) => ({ name: g.name, share: g.share, tone: tones[i] }))} />;
}

/** Only points at the tiles when there are tiles to pick. */
function GenreHint() {
	const q = useStat<TopGenre[]>("topGenres", { limit: 50 });
	if (!q.data?.length) return null;
	return <p className="note">{t("Pick a genre to see its artists.")}</p>;
}

export function GenresView() {
	const ok = useSupports("topGenres");
	return (
		<Page title={t("Genres")}>
			{ok ? (
				<>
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
