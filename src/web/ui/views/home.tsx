/** Home. */

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { genreTitle } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { t, tn } from "../../../shared/i18n/i18n";
import { isJoined } from "../../../shared/providers/local/listens";
import { forgetAnswers } from "../../../shared/providers/once";
import { isOver, type PeriodId, periodLabel } from "../../../shared/providers/periods";
import { forgetPlays } from "../../../shared/providers/play-log";
import type { Buckets, Summary, TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import { focusHeading } from "../a11y";
import { Loaded, NoteSlot, Shelf, SrOnly, useNoteSlot, useUpdateNote } from "../components/basics";
import { Art, artistHref } from "../components/cards";
import { duration, endsBefore, formatDelta, formatHour, MIN_PLAYS, num, upTo, upToTime } from "../components/format";
import { LookupNote, useLookupGap } from "../components/genre-lookup";
import { ShapeText, TileShapes } from "../components/shapes";
import { softName } from "../components/soft-name";
import { dataBeside, fitOf, refreshAll, useShownDays, useStat, useSupports } from "../data";
import { EveryPlay } from "../dots";
import { shareText } from "../fx/ink-genres";
import { Roll, useMotion } from "../fx/motion";
import { useKeepPlace } from "../keep-place";
import { OnThisDay } from "../onthisday";
import { usePlayLimit } from "../play-limit";
import { Waits } from "../timeline";
import { busiestHour, skipPercent } from "../winner";
import { AlbumGrid } from "./albums";
import { ArtistGrid } from "./artists";
import { GenreGrid } from "./genres";
import { RecentList } from "./history";
import { Insights } from "./home-insights";
import { MonthNotice, YearNotice } from "./home-notices";
import { EmptyPeriod, moreIf, RankSwitch, SHELF, Tile, useShownKey, useShownSummary, useWayOut } from "./shared";
import { HourChart, RhythmNote, WeekdayChart } from "./times";
import { TrackList } from "./tracks";

/** Same wording as the listening-time tile, when the source knows the period before. */
function playsDelta(now: number, before: number | undefined, periodId: string): { sub?: string; tone?: "up" | "down" } {
	const d = formatDelta(now, before, periodId, MIN_PLAYS);
	if (!d) return {};
	if (d.flat) return { sub: d.text };
	return { sub: `${d.up ? "↑" : "↓"} ${d.text}`, tone: d.up ? "up" : "down" };
}

/** Two queries on screen for the same period; while a new one loads they can differ for a moment. */
const together = (a: { old?: { of?: string } }, b: { old?: { of?: string } }) =>
	!!a.old === !!b.old && a.old?.of === b.old?.of;

/** The old picture's way out and the new one's way in, in ms (styles/page.css). */
const CHANGE_MS = 360;

/** The artist who was on top until this moment, for as long as the change is seen. */
function useDethroned(top: TopArtist | undefined): TopArtist | null {
	const motion = useMotion();
	const shown = useRef(top);
	const [gone, setGone] = useState<TopArtist | null>(null);
	// Before the paint, so the new picture never stands there first.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another name is the event, not another object
	useLayoutEffect(() => {
		const was = shown.current;
		shown.current = top;
		setGone(motion && was && top && was.name !== top.name ? was : null);
		const done = setTimeout(() => setGone(null), CHANGE_MS);
		return () => clearTimeout(done);
	}, [top?.name]);
	return gone;
}

/** Long names take a smaller step, so the numbers below stay in the first view. */
const nameSize = (name: string) => (name.length > 40 ? " is-longest" : name.length > 22 ? " is-long" : "");

/** The name beside it is the same link, with words; for a mouse or a finger the picture is a larger place to press. */
function HeroArt({ top, gone }: { top: TopArtist; gone: TopArtist | null }) {
	return (
		<span className="hero-link" aria-hidden="true">
			<a className="hero-art" href={artistHref(top.name, top.id)} tabIndex={-1} data-fly>
				{gone && (
					<span className="hero-gone">
						<Art src={gone.image} name={gone.name} round />
					</span>
				)}
				<Art key={top.name} src={top.image} name={top.name} round />
			</a>
		</span>
	);
}

/** The heading of the page in every state: the same h1 stays, so the focus on it does too. */
function Hero({ slot, none }: { slot: ReactNode; none: boolean }) {
	const { periodId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	const summary = useStat<Summary>("summary");
	const { note } = useUpdateNote(artists);
	// The name changes together with the numbers below: a new one beside "Still showing: this year"
	// would read as that year's.
	// So does one of the two that comes first after a long sleep.
	const both = artists.data !== undefined && summary.data !== undefined;
	const fits = together(artists, summary) && !(both && fitOf([artists, summary]) === "waiting");
	const now = {
		top: artists.data?.[0],
		// Kept answers can be from different times: the plays of one are no share of the other.
		plays: dataBeside(summary, artists)?.plays,
		of: artists.old?.of ?? periodId,
	};
	const held = useRef(now);
	if (fits) held.current = now;
	const { top, plays, of } = held.current;
	const gone = useDethroned(top);
	// One fact the tiles below don't repeat: how big #1 is in your listening.
	const share = top?.count !== undefined && plays ? Math.round((top.count / plays) * 100) : undefined;
	const loading = !top && artists.status === "loading";
	// In one go: the share comes from the summary, and would push the genres aside when it is later.
	const metaLoading = loading || (top?.count !== undefined && !summary.data && summary.status === "loading");
	const days = useShownDays();
	const period = `${periodLabel(of as PeriodId)}${of === periodId ? days : ""}`;
	return (
		<header className={`hero is-home${gone ? " is-changing" : ""}`}>
			<div className="hero-text">
				<h1 className={`hero-title${top ? nameSize(top.name) : ""}`}>
					<span className="kicker">
						{/* The period the name is from: while a new one loads, that is still the old one. */}
						{none ? t("Your stats") : top || loading ? `${t("Top artist")} · ${period}` : period}
						<SrOnly>: </SrOnly>
						{slot}
						{note}
					</span>
					{top ? (
						<a key={top.name} className="hero-name" href={artistHref(top.name, top.id)}>
							{softName(top.name)}
						</a>
					) : loading ? (
						<ShapeText width="80%" />
					) : artists.data ? (
						none ? (
							t("No plays yet")
						) : (
							t("No plays")
						)
					) : (
						t("Home")
					)}
				</h1>
				{metaLoading && (
					<p className="hero-meta is-waiting" aria-hidden="true">
						<ShapeText width="90%" />
						<ShapeText width="50%" />
					</p>
				)}
				{top && !metaLoading && (
					<p className="hero-meta">
						{top.count !== undefined ? (
							<Roll text={tn(top.count, "{n} play", "{n} plays", num(top.count))} />
						) : (
							t("#1 of your artists")
						)}
						{share !== undefined && share > 0 && ` · ${t("{n}% of everything you played", { n: share })}`}
						{top.genres?.length ? ` · ${top.genres.slice(0, 2).map(genreTitle).join(", ")}` : ""}
					</p>
				)}
			</div>
			{top ? <HeroArt top={top} gone={gone} /> : loading && <span className="hero-art skeleton is-round" />}
		</header>
	);
}

/** Where plays come from, for a source that is connected but has none yet. */
function firstStep(providerId: string): { text: string; href?: string; label?: string } {
	if (providerId === "listenbrainz")
		return {
			text: t("Connect Spotify in ListenBrainz, so it writes down what you play."),
			href: "https://listenbrainz.org/settings/music-services/details/",
			label: t("Open ListenBrainz settings"),
		};
	if (providerId === "lastfm")
		return {
			text: t("Connect Spotify in Last.fm, under Settings, Applications."),
			href: "https://www.last.fm/settings/applications",
			label: t("Open Last.fm settings"),
		};
	if (providerId === "statsfm") return { text: t("Open stats.fm and check that your Spotify account is connected.") };
	return { text: t("Check under Sources where your plays come from."), href: "#/sources", label: t("Sources") };
}

/** Home for an account without a single play: what to do, instead of empty blocks. */
function EmptyAccount() {
	const { providerId } = useApp();
	const summary = useStat<Summary>("summary");
	const [asked, setAsked] = useState(false);
	const first = firstStep(providerId);
	const outside = first.href?.startsWith("https:");
	return (
		<section className="empty-account" aria-labelledby="empty-title">
			<h2 id="empty-title">{t("Three steps to your first stats")}</h2>
			<ol>
				<li>
					<p>{first.text}</p>
					{first.href && (
						<a
							className="btn-outline is-small"
							href={first.href}
							{...(outside && { target: "_blank", rel: "noreferrer noopener" })}
						>
							{first.label}
							{outside && <SrOnly>{t(" (opens in a new tab)")}</SrOnly>}
						</a>
					)}
				</li>
				<li>
					<p>{t("Want your older plays too? Import your Spotify export here.")}</p>
					<a className="btn-outline is-small" href="#/sources?add=import">
						{t("Import export")}
					</a>
				</li>
				<li>
					<p>{t("Play a song, then check again.")}</p>
					<button
						type="button"
						className="btn is-small"
						aria-disabled={summary.refreshing}
						onClick={() => {
							if (summary.refreshing) return;
							setAsked(true);
							forgetAnswers();
							forgetPlays();
							refreshAll();
						}}
					>
						{t("Check again")}
					</button>
					<p className="empty-answer" role="status">
						{asked && !summary.refreshing && t("Still no plays. New ones can take a few minutes to arrive.")}
					</p>
				</li>
			</ol>
		</section>
	);
}

/** How many tiles a source usually fills, so their placeholders take the same rows. */
const TILES: Record<string, number> = { local: 9, demo: 9, statsfm: 7, listenbrainz: 4, lastfm: 2 };

/**
 * The numbers for the period. A tile only appears when the source knows the
 * value: a made-up zero would be wrong, not empty.
 */
function StatTiles() {
	const { window: win, providerId, rank, periodId } = useApp();
	const [h24] = useSetting("use24HourTime");
	const { q: summary, comparedId } = useShownSummary();
	const playLimit = usePlayLimit(providerId === "local");
	const byTime = useShownKey(summary, rank) === "minutes";
	const lookupGap = useLookupGap();
	// The page fills from the top: a long name coming in later would push the numbers down.
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	const early = artists.data === undefined && artists.status !== "error";
	// Busiest hour uses the real period, unlike the rhythm charts.
	const hourly = useStat<Buckets>("hourly", { window: win });
	return (
		<Loaded
			q={early ? { ...summary, data: undefined } : summary}
			empty={(s) => s.plays === 0}
			emptyText={<EmptyPeriod />}
			skeleton={<TileShapes n={providerId === "local" && isJoined() ? 7 : (TILES[providerId] ?? 9)} />}
		>
			{(s) => {
				const delta = s.durationMs !== undefined ? formatDelta(s.durationMs, s.previousDurationMs, comparedId) : null;
				const until = s.dataUntil ? upTo(s.dataUntil) : undefined;
				// The comparison ends there too, and nothing else on the page says when that was.
				const short =
					delta && endsBefore(s.lastEntryAt, summary.span?.end ?? win.end) ? upToTime(s.lastEntryAt, h24) : undefined;
				const peak = busiestHour(hourly.data);
				// Every tile is built first, so the last one can stretch over the
				// columns its row would leave empty (4 across, 3 on small laptops, 2 on phones).
				const tiles: React.ReactElement[] = [];
				if (s.durationMs !== undefined)
					tiles.push(
						<Tile
							key="time"
							main
							label={t("Listening time")}
							value={duration(s.durationMs)}
							sub={delta && (delta.flat ? delta.text : `${delta.up ? "↑" : "↓"} ${delta.text}`)}
							note={until ?? short}
							tone={delta && !delta.flat ? (delta.up ? "up" : "down") : undefined}
						/>,
					);
				// Where skips are known, a play is one that ran past the play threshold; say so
				// when there is room (no comparison line), so the count matches the import's wording.
				const pd = playsDelta(s.plays, s.previousPlays, comparedId);
				tiles.push(
					<Tile
						key="plays"
						label={t("Plays")}
						value={num(s.plays)}
						main={s.durationMs === undefined}
						sub={
							pd.sub ??
							(s.skipRate !== undefined && playLimit ? t("each {s} s or longer", { s: playLimit }) : undefined)
						}
						tone={pd.tone}
					/>,
				);
				if (s.uniqueArtists !== undefined)
					tiles.push(
						<Tile
							key="artists"
							label={t("Artists")}
							value={num(s.uniqueArtists)}
							href="#/artists"
							sub={s.newArtists ? t("{n} heard for the first time", { n: num(s.newArtists) }) : undefined}
						/>,
					);
				if (s.uniqueTracks !== undefined)
					tiles.push(<Tile key="tracks" href="#/tracks" label={t("Tracks")} value={num(s.uniqueTracks)} />);
				if (s.activeDays !== undefined && s.windowDays > 1)
					tiles.push(
						<Tile
							key="days"
							label={t("Active days")}
							href="#/times"
							value={t("{n} of {total}", { n: num(s.activeDays), total: num(s.windowDays) })}
							note={until}
						/>,
					);
				// The run of days up to now is no part of a period that is over.
				if (s.streak !== undefined && s.streak >= 1 && !isOver(summary.old?.of ?? periodId))
					tiles.push(
						<Tile
							key="streak"
							label={t("Current streak")}
							value={tn(s.streak, "{n} day", "{n} days", num(s.streak))}
							sub={
								s.streak > 1
									? s.streakToday === false
										? t("in a row, up to yesterday")
										: t("in a row, up to today")
									: s.streakToday === false
										? t("yesterday")
										: t("today")
							}
						/>,
					);
				if (peak >= 0)
					tiles.push(
						<Tile
							key="hour"
							label={t("Busiest hour")}
							href="#/times"
							value={together(hourly, summary) ? formatHour(peak, h24) : "–"}
						/>,
					);
				if (s.topGenre)
					tiles.push(
						<Tile
							key="genre"
							label={t("Top genre")}
							href="#/genres"
							value={genreTitle(s.topGenre.name)}
							sub={s.topGenre.share === undefined ? undefined : shareText(s.topGenre.share, byTime)}
							note={lookupGap}
						/>,
					);
				if (s.skipRate !== undefined && s.plays > 0)
					tiles.push(
						<Tile
							key="skipped"
							label={t("Skipped")}
							value={t("{n}%", { n: skipPercent(s.skipRate, s.plays) })}
							sub={t("of everything started")}
						/>,
					);
				const slots = tiles.length + 1; // the main tile spans two columns
				const fill4 = (4 - (slots % 4)) % 4;
				const fill3 = (3 - (slots % 3)) % 3;
				const fill2 = slots % 2;
				return <div className={`stats fill4-${fill4} fill3-${fill3} fill2-${fill2}`}>{tiles}</div>;
			}}
		</Loaded>
	);
}

function HomeArtists() {
	const q = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	return (
		<Shelf title={t("Artists")} more={moreIf(q.data, 4, "#/artists")}>
			<ArtistGrid limit={SHELF} shelf />
		</Shelf>
	);
}
function HomeTracks() {
	const q = useStat<TopTrack[]>("topTracks", { limit: 5 });
	return (
		<Shelf title={t("Tracks")} more={moreIf(q.data, 5, "#/tracks")} aside={<RankSwitch />}>
			<TrackList limit={5} compact />
		</Shelf>
	);
}
function HomeAlbums() {
	const q = useStat<TopAlbum[]>("topAlbums", { limit: SHELF });
	if (!q.supported) return null;
	return (
		<Shelf title={t("Albums")} more={moreIf(q.data, 4, "#/albums")}>
			<AlbumGrid limit={SHELF} shelf />
		</Shelf>
	);
}
function HomeGenres() {
	const q = useStat<TopGenre[]>("topGenres", { limit: 8 });
	if (!q.supported) return null;
	return (
		<Shelf title={t("Genres")} more={moreIf(q.data, 8, "#/genres")}>
			<GenreGrid limit={8} shelf />
			{!!q.data?.length && <LookupNote />}
		</Shelf>
	);
}

export function HomeView() {
	const { periodId, providerId } = useApp();
	useKeepPlace(periodId);
	// In this browser the sentences are ready a moment after the numbers; online they can take long.
	const own = providerId === "local" || providerId === "demo";
	const hasRhythm = useSupports("hourly");
	const summary = useStat<Summary>("summary");
	const [slot, slotEl] = useNoteSlot();
	const nothing = summary.data?.plays === 0 && !summary.old;
	const { none } = useWayOut(nothing);
	const wasNone = useRef(none);
	useLayoutEffect(() => {
		// The first plays are there: "Check again" went with the empty page.
		if (wasNone.current && !none) focusHeading();
		wasNone.current = none;
	}, [none]);
	if (none)
		return (
			<>
				<Hero slot={slot} none />
				<div className="content">
					<EmptyAccount />
				</div>
			</>
		);
	return (
		<>
			<div className={own ? "notice-slot is-own" : "notice-slot"}>
				{/* December: the year. January: the year just finished, else "December is done".
				    The sample data has a notice of its own at the top already. */}
				{providerId === "demo" ? null : new Date().getMonth() === 11 ? (
					<YearNotice />
				) : new Date().getMonth() === 0 ? (
					<YearNotice fallback={<MonthNotice />} />
				) : (
					<MonthNotice />
				)}
			</div>
			<NoteSlot.Provider value={slotEl}>
				<Hero slot={slot} none={false} />
			</NoteSlot.Provider>
			{/* What comes later than the name and the numbers is only dimmed: "Still showing: this year"
			    beside the new name would read as if that were the old one. */}
			<NoteSlot.Provider value={null}>
				{!nothing && (
					<Waits always>
						<div className={own ? "home-words is-own" : "home-words"}>
							<Insights />
						</div>
					</Waits>
				)}
			</NoteSlot.Provider>
			<div className={`content is-${providerId}`}>
				<NoteSlot.Provider value={slotEl}>
					<StatTiles />
				</NoteSlot.Provider>
				{!nothing && (
					<NoteSlot.Provider value={null}>
						<Waits always>
							<EveryPlay />
						</Waits>
					</NoteSlot.Provider>
				)}
				{/* A period without plays says so once (in the tiles), not again in every list. */}
				{!nothing && (
					<Waits>
						<HomeArtists />
					</Waits>
				)}
				{!nothing && (
					<Waits>
						<HomeTracks />
					</Waits>
				)}
				<OnThisDay />
				{!nothing && (
					<Waits>
						<HomeAlbums />
						<HomeGenres />
					</Waits>
				)}
				{hasRhythm && (
					// "Show all" here leads to the page that adds the 26-week calendar.
					<Waits>
						<Shelf title={t("Listening times")} more="#/times">
							<RhythmNote />
							<div className="two-col">
								<HourChart />
								<WeekdayChart />
							</div>
						</Shelf>
					</Waits>
				)}
				<Shelf title={t("History")} more="#/history">
					<RecentList limit={5} />
				</Shelf>
			</div>
		</>
	);
}
