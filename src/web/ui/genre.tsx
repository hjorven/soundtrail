/**
 * One genre's page (#/genre?name=...): how much of the chosen period it is, when you heard it, its
 * songs and its artists.
 *
 * The line over the months is the page's showpiece. It is about everything you heard, the chosen
 * period is its Mint stretch, as on an artist's page. Only sources that keep the plays can draw
 * it; the others say so, and show what their top lists know.
 */
import { type CSSProperties, useEffect } from "react";
import { formatShare, genreTitle } from "../../app/format";
import { useApp } from "../../app/state";
import { clearLookupResult } from "../../shared/enrichment/artists";
import { monthYear } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import { periodLabel } from "../../shared/providers/periods";
import type { GenreDetail, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { RankMode } from "../../shared/settings/registry";
import { isBy, stretchOf, trailOf } from "./artist-core";
import { Line, openEnd, soFar, stepName, useGlide } from "./artist-trail";
import { Loaded, Shelf } from "./components/basics";
import { type Columns, genreHref, RowHeader, TrackRow, tiedForFirst } from "./components/cards";
import { ChartFigure } from "./components/charts";
import { duration, num, plays, upTo } from "./components/format";
import { ALL_GENRES, hasGenre, relatedGenres, useGenreArtists } from "./components/genre-artists";
import { GenreLookup, useGenresDuringLookup, useLookup } from "./components/genre-lookup";
import { rowKeys } from "./components/row-keys";
import { CardShapes, SongShapes, TileShapes } from "./components/shapes";
import { genreTones, toneOf, tonesFor, useGenreDetail, useShownDays, useStat, useSupports } from "./data";
import { BackLink, NothingPicked } from "./detail";
import { Enter, useFlip, useMotion } from "./fx/motion";
import { allPlaysOf } from "./genre-core";
import { RankedCards } from "./views/ranked-artists";
import { EmptyPeriod, Page, RankSwitch, Tile, Unavailable, useShownKey } from "./views/shared";
import { soleWinner } from "./winner";

const ARTISTS = 50;
const SONGS = 10;

export function GenreView({ name }: { name: string }) {
	// Genres are written small; an address typed by hand may not be.
	const genre = name.trim().toLowerCase();
	if (!genre) return <NothingPicked title={t("Genre")}>{t("No genre picked. Open one from Genres.")}</NothingPicked>;
	return <GenrePage key={genre} genre={genre} />;
}

function GenrePage({ genre }: { genre: string }) {
	const { periodId } = useApp();
	const ok = useSupports("topGenres");
	const days = useShownDays();
	useGenresDuringLookup();
	useEffect(() => clearLookupResult, []);
	return (
		<Page
			title={genreTitle(genre)}
			kicker={`${t("Genre")} · ${periodLabel(periodId)}${days}`}
			titleIsName
			aside={ok && <RankSwitch />}
		>
			<BackLink list="genres" />
			{ok ? <Story genre={genre} /> : <Unavailable what={t("genres")} />}
		</Page>
	);
}

function Story({ genre }: { genre: string }) {
	const { provider } = useApp();
	const detail = useGenreDetail(genre);
	const { running } = useLookup();
	const { q: artists, whole } = useGenreArtists();
	const title = genreTitle(genre);
	const tagged = hasGenre(genre);
	// Nothing of it at all: a link from someone else, or its artists aren't looked up yet.
	// A running lookup counts again and again; the page doesn't change to and fro with it.
	const nothing = detail.data === null && (!detail.refreshing || running);
	const none = !!artists.data && !artists.old && !artists.data.some(tagged);
	return (
		<>
			{nothing ? (
				<p className="note">{t("None of your artists are tagged {genre}.", { genre: title })}</p>
			) : (
				<Numbers genre={genre} artists={whole ? artists.data?.filter(tagged).length : undefined} />
			)}
			{/* In one place on both pages, so its button keeps the focus when the first artist is found. */}
			<GenreLookup below={!nothing} />
			{!nothing && none && (
				<p className="note detail-note">
					{artists.data?.length === 0 ? (
						<EmptyPeriod />
					) : whole ? (
						t("None of your artists in this period are tagged {genre}.", { genre: title })
					) : (
						t("None of your top artists in this period are tagged {genre}.", { genre: title })
					)}
				</p>
			)}
			{nothing ? null : detail.supported ? (
				<section className="shelf">
					<Loaded q={detail} skeleton={<div className="skeleton is-rest" aria-hidden="true" />}>
						{(d) => d && <Months d={d} />}
					</Loaded>
				</section>
			) : (
				<p className="note detail-note">
					{t("{source} doesn't say when you heard a genre. A Spotify export shows it month by month.", {
						source: provider.name,
					})}
				</p>
			)}
			{!nothing && !none && (
				<>
					<Songs genre={genre} artists={artists.data?.filter(tagged)} />
					<Artists genre={genre} />
				</>
			)}
		</>
	);
}

/** What the chosen period says about it. */
function Numbers({ genre, artists }: { genre: string; artists?: number }) {
	const q = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES });
	const byTime = useShownKey(q, useApp().rank) === "minutes";
	return (
		<Loaded q={q} empty={(d) => !d.some((g) => g.name === genre)} emptyText="" skeleton={<TileShapes n={4} equal />}>
			{(d) => {
				const at = d.findIndex((g) => g.name === genre);
				const g = d[at];
				const tone = genreTones(d.map((x) => x.name))[at] ?? toneOf(genre);
				const rank = t("Rank {n} of {total} genres", { n: num(g.rank), total: num(d.length) });
				return (
					<div className="artist-page">
						<div className="stats genre-stats" style={{ "--tone": tone.bg, "--ink": tone.ink } as CSSProperties}>
							{g.share === undefined ? (
								<Tile label={t("Rank among your genres")} value={num(g.rank)} />
							) : (
								<Tile
									label={byTime ? t("Of all your listening time") : t("Of all your plays")}
									value={formatShare(g.share)}
									sub={rank}
								/>
							)}
							{g.count !== undefined && <Tile label={t("Plays")} value={num(g.count)} />}
							{!!g.durationMs && <Tile label={t("Listening time")} value={duration(g.durationMs)} />}
							{!!artists && <Tile label={t("Artists")} value={num(artists)} />}
						</div>
					</div>
				);
			}}
		</Loaded>
	);
}

/** The line over the months, from the first play of the genre to now. */
function Months({ d }: { d: GenreDetail }) {
	const { window: win } = useApp();
	const motion = useMotion();
	const trail = trailOf(d);
	const all = allPlaysOf(d);
	const open = openEnd(d, trail);
	const peak = soleWinner(trail.counts);
	const end = Math.max(d.dataUntil ?? Date.now(), d.lastPlayAt);
	const stretch = useGlide(stretchOf(trail, win, d.firstPlayAt, end), motion);
	const said = (count: number, of: number, isOpen: boolean) =>
		count
			? t("{plays}, {share} of all", { plays: soFar(plays(count), isOpen), share: formatShare(count / of) })
			: plays(0);
	const step = (i: number) => `${stepName(trail, i)}: ${said(trail.counts[i], all[i], i === open.step)}`;
	const most =
		peak < 0
			? undefined
			: trail.size === 1
				? t("Most in {month}", { month: stepName(trail, peak) })
				: t("Most in the quarter {months}", { months: stepName(trail, peak) });
	return (
		<ChartFigure
			level={2}
			title={trail.size === 1 ? t("Plays per month") : t("Plays per quarter")}
			summary={[most, d.dataUntil !== undefined && upTo(d.dataUntil)].filter(Boolean).join(" · ") || undefined}
			head={[t("Month"), t("Plays")]}
			rows={d.months.map((m, i) => [monthYear(new Date(`${m.key}-01T00:00`)), said(m.count, m.of, i === open.month)])}
		>
			{trail.counts.length > 1 ? (
				<Enter hold={2000}>
					<Line trail={trail} stretch={stretch} peak={peak} tip={step} />
				</Enter>
			) : (
				// One month is no line.
				<p className="note">{step(0)}</p>
			)}
		</ChartFigure>
	);
}

/** Its songs in the period. Sources without the plays only know which of the top songs are by its artists. */
function Songs({ genre, artists }: { genre: string; artists?: TopArtist[] }) {
	const { provider, rank } = useApp();
	const own = useSupports("genreDetail");
	const q = useStat<TopTrack[]>("topTracks", own ? { limit: SONGS, genre } : { limit: 100 });
	const byTime = useShownKey(q, rank) === "minutes";
	const theirs = (d: TopTrack[]) => (own ? d : d.filter((x) => artists?.some((a) => isBy(x, a))).slice(0, SONGS));
	if (q.data && !theirs(q.data).length) return null;
	return (
		<Shelf title={own ? t("Most played songs") : t("Songs by these artists in your top 100")}>
			<Loaded q={q} skeleton={<SongShapes n={SONGS} />}>
				{(d) => {
					const list = theirs(d);
					const hasTime = list.some((x) => x.durationMs);
					const cols: Columns = {
						album: list.some((x) => x.albumName),
						plays: provider.perItemCounts() && list.some((x) => x.count !== undefined),
						time: hasTime,
						by: byTime && hasTime ? "time" : "plays",
					};
					const measure = (x: TopTrack) => (byTime ? x.durationMs : x.count) ?? 0;
					const top = Math.max(...list.map(measure));
					const tied = tiedForFirst(list.map(measure));
					const tones = tonesFor(list.map((x) => x.name));
					const keys = rowKeys(list);
					return (
						<div className={`rank-list${cols.by === "time" ? " is-by-time" : ""}`}>
							<RowHeader cols={cols} />
							<ol className="rows">
								{list.map((x, i) => (
									<TrackRow
										key={keys[i]}
										t={{ ...x, rank: i + 1 }}
										cols={cols}
										tone={tones[i]}
										tied={tied}
										// Without counts (stats.fm Free) the bars step down by position.
										share={top > 0 ? measure(x) / top : 1 - i / list.length}
									/>
								))}
							</ol>
						</div>
					);
				}}
			</Loaded>
		</Shelf>
	);
}

/** Every artist with this genre, ranked among themselves, after what else they are. */
function Artists({ genre }: { genre: string }) {
	const { q, whole } = useGenreArtists();
	const rank = useShownKey(q, useApp().rank) as RankMode;
	const flip = useFlip<HTMLDivElement>(q.data);
	const tagged = hasGenre(genre);
	return (
		<Loaded q={q} empty={(d) => !d.some(tagged)} emptyText="" skeleton={<CardShapes n={12} round bar />}>
			{(d) => {
				const all = d.filter(tagged);
				const list = all.slice(0, ARTISTS).map((a, i) => ({ ...a, rank: i + 1 }));
				const related = whole ? relatedGenres(all, genre, rank === "minutes") : [];
				return (
					<>
						{related.length > 0 && (
							<Shelf title={t("Often together with")}>
								<p className="note gone-note">
									{t("Other genres of these artists. The number says how much of this genre is also that one.")}
								</p>
								<ul className="genre-with">
									{related.map((g) => (
										<li key={g.name}>
											<a href={genreHref(g.name)}>
												{genreTitle(g.name)} <span className="muted">{formatShare(g.share ?? 0)}</span>
											</a>
										</li>
									))}
								</ul>
							</Shelf>
						)}
						<Shelf title={t("Artists")}>
							{!whole && <p className="note gone-note">{t("From your top {n} artists.", { n: num(d.length) })}</p>}
							{all.length > ARTISTS && (
								<p className="note gone-note">
									{t("The first {n} of {total} artists.", { n: ARTISTS, total: num(all.length) })}
								</p>
							)}
							<div ref={flip}>
								<RankedCards list={list} rank={rank} />
							</div>
						</Shelf>
					</>
				);
			}}
		</Loaded>
	);
}
