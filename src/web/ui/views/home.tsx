/** Home. */
import { type ReactNode, useRef } from "react";
import { genreTitle } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { t, tn } from "../../../shared/i18n/i18n";
import { playThreshold } from "../../../shared/io/import";
import { PERIOD_LABELS, type PeriodId } from "../../../shared/providers/periods";
import type { Buckets, Summary, TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import { Loaded, NEW_TAB, NoteSlot, Shelf, SrOnly, useNoteSlot, useUpdateNote } from "../components/basics";
import { Art } from "../components/cards";
import { duration, formatDelta, formatHour, MIN_PLAYS, num, percentFits, upTo } from "../components/format";
import { spotifyHref, useStat, useSupports } from "../data";
import { shareText } from "../fx/ink-genres";
import { homeInsights, listenerPersona } from "../insights";
import { OnThisDay } from "../onthisday";
import { soleWinner } from "../winner";
import { AlbumGrid } from "./albums";
import { ArtistGrid } from "./artists";
import { GenreGrid } from "./genres";
import { RecentList } from "./history";
import { MonthNotice, YearNotice } from "./home-notices";
import { EmptyPeriod, moreIf, RankSwitch, SHELF, Tile, useShownKey, useShownSummary } from "./shared";
import { HourChart, RhythmNote, WeekdayChart } from "./times";
import { TrackList } from "./tracks";

/** Same wording as the listening-time tile, when the source knows the period before. */
function playsDelta(now: number, before: number | undefined, periodId: string): { sub?: string; tone?: "up" | "down" } {
	const d = formatDelta(now, before, periodId, MIN_PLAYS);
	if (!d) return {};
	if (d.flat) return { sub: d.text };
	return { sub: `${d.up ? "↑" : "↓"} ${d.text}`, tone: d.up ? "up" : "down" };
}

/** One or two plain sentences about the period, under the hero. */
function Insights() {
	const { window: win } = useApp();
	const { q: summary, comparedId } = useShownSummary();
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	// The same hours as the "Busiest hour" tile below, so the sentence can't contradict it.
	const hours = useStat<Buckets>("hourly", { window: win });
	// Hours from only a part of the period say nothing about all of it.
	const hourly = hours.data?.partial ? { ...hours, data: undefined, status: "error" } : hours;
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10 });
	// Only once every input is in, so the type doesn't flip while the page loads.
	const ready = [artists, hourly, genres].every((q) => !q.supported || q.data !== undefined || q.status === "error");
	const persona = ready ? listenerPersona(summary.data, artists.data?.[0], hourly.data, genres.data?.length) : null;
	// One type per screen: when the listener type below is not about the hours,
	// the hours sentence ("You're an evening listener") would read as a second one.
	const s = summary.data;
	const than = percentFits(s?.durationMs ?? 0, s?.previousDurationMs ?? 0) ? comparedId : "";
	const fresh = { lines: homeInsights(s, persona && !persona.fromHours ? undefined : hourly.data, than), persona };
	// The answers for a new period come in one by one. A sentence made of both periods would be
	// wrong for either, so the old ones stay, dimmed, until all are in.
	const inputs = [summary, artists, hours, genres].filter((q) => q.supported);
	const late = inputs.find((q) => q.old);
	const whole = useRef(fresh);
	if (!late) whole.current = fresh;
	const { note, dim } = useUpdateNote({ refreshing: !!late, error: undefined, old: late?.old });
	return (
		<>
			{note}
			<Sentences {...whole.current} dim={dim} />
		</>
	);
}

function Sentences({
	lines,
	persona,
	dim,
}: {
	lines: string[];
	persona: ReturnType<typeof listenerPersona>;
	dim: boolean;
}) {
	if (!lines.length && !persona) return null;
	return (
		<div className={dim ? "insights is-old" : "insights"}>
			{lines.map((l) => (
				<p key={l}>{l}</p>
			))}
			{persona && !persona.fromHours && (
				<p className="insights-type">
					{t("Your type:")} <strong>{persona.name}</strong>.{" "}
					<a className="text-link" href="#/share?what=persona">
						{t("Make it a card")}
					</a>
				</p>
			)}
		</div>
	);
}

/** Two queries on screen for the same period; while a new one loads they can differ for a moment. */
const together = (a: { old?: { of?: string } }, b: { old?: { of?: string } }) =>
	!!a.old === !!b.old && a.old?.of === b.old?.of;

function Hero({ slot }: { slot: ReactNode }) {
	const { periodId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	const summary = useStat<Summary>("summary");
	const top = artists.data?.[0];
	const plays = summary.data?.plays;
	// One fact the tiles below don't repeat: how big #1 is in your listening.
	const share =
		top?.count !== undefined && plays && together(artists, summary) ? Math.round((top.count / plays) * 100) : undefined;
	if (!top && artists.status !== "loading") return null;
	return (
		<header className="hero">
			{top ? (
				<a className="hero-art" href={spotifyHref(top.uri, top.name)} target="_blank" rel="noreferrer noopener">
					<Art src={top.image} name={top.name} round />
					<SrOnly>
						{top.name}
						{NEW_TAB}
					</SrOnly>
				</a>
			) : (
				<span className="hero-art skeleton is-round" />
			)}
			<div className="hero-text">
				<h1 className="hero-title">
					<span className="kicker">
						{/* The period the name is from: while a new one loads, that is still the old one. */}
						{t("Top artist")} · {PERIOD_LABELS[(artists.old?.of as PeriodId) ?? periodId]}
						<SrOnly>: </SrOnly>
						{slot}
					</span>
					{top?.name ?? " "}
				</h1>
				{top && (
					<p className="hero-meta">
						{top.count !== undefined ? tn(top.count, "{n} play", "{n} plays", num(top.count)) : t("#1 of your artists")}
						{share !== undefined && share > 0 && ` · ${t("{n}% of everything you played", { n: share })}`}
						{top.genres?.length ? ` · ${top.genres.slice(0, 2).join(", ")}` : ""}
					</p>
				)}
			</div>
		</header>
	);
}

/**
 * The numbers for the period. A tile only appears when the source knows the
 * value: a made-up zero would be wrong, not empty.
 */
function StatTiles() {
	const { window: win, providerId, rank } = useApp();
	const [h24] = useSetting("use24HourTime");
	const { q: summary, comparedId } = useShownSummary();
	const byTime = useShownKey(summary, rank) === "minutes";
	// Busiest hour uses the real period, unlike the rhythm charts.
	const hourly = useStat<Buckets>("hourly", { window: win });
	return (
		<Loaded
			q={summary}
			empty={(s) => s.plays === 0}
			emptyText={<EmptyPeriod />}
			skeleton={
				<div className="stats">
					{[0, 1, 2, 3].map((i) => (
						<div key={i} className="stat skeleton" />
					))}
				</div>
			}
		>
			{(s) => {
				const delta = s.durationMs !== undefined ? formatDelta(s.durationMs, s.previousDurationMs, comparedId) : null;
				const until = s.dataUntil ? upTo(s.dataUntil) : undefined;
				const counts = hourly.data?.partial ? undefined : hourly.data?.counts;
				const peak = counts ? soleWinner(counts) : -1;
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
							note={until}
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
							(s.skipRate !== undefined && providerId !== "demo" && playThreshold() > 0
								? t("each {s} s or longer", { s: String(Math.round(playThreshold() / 1000)) })
								: undefined)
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
							sub={s.newArtists ? t("{n} heard for the first time", { n: num(s.newArtists) }) : undefined}
						/>,
					);
				if (s.uniqueTracks !== undefined)
					tiles.push(<Tile key="tracks" label={t("Tracks")} value={num(s.uniqueTracks)} />);
				if (s.activeDays !== undefined && s.windowDays > 1)
					tiles.push(
						<Tile
							key="days"
							label={t("Active days")}
							value={t("{n} of {total}", { n: num(s.activeDays), total: num(s.windowDays) })}
							note={until}
						/>,
					);
				if (s.streak !== undefined && s.streak >= 1)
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
							value={together(hourly, summary) ? formatHour(peak, h24) : "–"}
						/>,
					);
				if (s.topGenre)
					tiles.push(
						<Tile
							key="genre"
							label={t("Top genre")}
							value={genreTitle(s.topGenre.name)}
							sub={shareText(s.topGenre.share, byTime)}
						/>,
					);
				if (s.skipRate !== undefined && s.plays > 0)
					tiles.push(
						<Tile
							key="skipped"
							label={t("Skipped")}
							value={t("{n}%", { n: Math.round(s.skipRate * 100) })}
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
		</Shelf>
	);
}

export function HomeView() {
	const hasRhythm = useSupports("hourly");
	const summary = useStat<Summary>("summary");
	const [slot, slotEl] = useNoteSlot();
	const nothing = summary.data?.plays === 0 && !summary.refreshing;
	return (
		<>
			<div className="notice-slot">
				{/* December: the year. January: the year just finished, else "December is done". */}
				{new Date().getMonth() === 11 ? (
					<YearNotice />
				) : new Date().getMonth() === 0 ? (
					<YearNotice fallback={<MonthNotice />} />
				) : (
					<MonthNotice />
				)}
			</div>
			<NoteSlot.Provider value={slotEl}>
				<Hero slot={slot} />
				<Insights />
			</NoteSlot.Provider>
			<div className="content">
				<NoteSlot.Provider value={slotEl}>
					<StatTiles />
				</NoteSlot.Provider>
				{/* A period without plays says so once (in the tiles), not again in every list. */}
				{!nothing && <HomeArtists />}
				{!nothing && <HomeTracks />}
				<OnThisDay />
				{!nothing && <HomeAlbums />}
				{!nothing && <HomeGenres />}
				{hasRhythm && (
					// "Show all" here leads to the page that adds the 26-week calendar.
					<Shelf title={t("Listening times")} more="#/times">
						<RhythmNote />
						<div className="two-col">
							<HourChart />
							<WeekdayChart />
						</div>
					</Shelf>
				)}
				<Shelf title={t("History")} more="#/history">
					<RecentList limit={5} />
				</Shelf>
			</div>
		</>
	);
}
