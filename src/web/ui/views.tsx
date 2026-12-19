/**
 * Pages. Logic follows Listening Stats (what each number means, when it is
 * shown, how sources differ); layout and wording are Soundtrail's own.
 */
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { genreTitle, WEEKDAYS_LONG, WEEKDAYS_SHORT } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { enrichArtists, statsFmGenresAllowed } from "../../shared/enrichment/artists";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { playThreshold } from "../../shared/io/import";
import { ANY_WINDOW_SOURCES, PERIOD_LABELS, yearWindow } from "../../shared/providers/periods";
import type {
	Buckets,
	DayCount,
	RecentPlay,
	Summary,
	TopAlbum,
	TopArtist,
	TopGenre,
	TopTrack,
} from "../../shared/providers/types";
import { setSetting } from "../../shared/settings/registry";
import {
	AlbumCard,
	Art,
	ArtistCard,
	ago,
	Bars,
	ChartFigure,
	Choice,
	type Columns,
	duration,
	formatDelta,
	formatHour,
	GenreTile,
	HBars,
	Icon,
	Loaded,
	type Move,
	NEW_TAB,
	num,
	RowHeader,
	Shelf,
	SrOnly,
	TrackRow,
	TrailLine,
} from "./components";
import {
	calendarDays,
	genreTones,
	itemKey,
	refreshAll,
	rhythmWindow,
	spotifyHref,
	tonesFor,
	useDaily,
	useRecent,
	useStat,
	useSupports,
} from "./data";
import { ArtistOrbit, Enter, InkGenres, Roll, useFlip } from "./fx";
import { homeInsights, listenerPersona } from "./insights";
import { OnThisDay } from "./onthisday";

const isEmpty = (d: unknown[]) => d.length === 0;

/**
 * Where each item stood in the period right before this one, for the
 * "↑ 3" and "New" marks. Only for sources where that is one cheap query
 * (imported history, sample data, stats.fm's explicit windows); ListenBrainz
 * and Last.fm would have to page through raw plays for it.
 */
const MOVE_SOURCES = new Set(["local", "demo", "statsfm"]);
function usePreviousRanks(kind: "topTracks" | "topArtists", limit: number): Ranks | null {
	const { providerId, window: win } = useApp();
	const prevWin = win.previous && win.id !== "all-time" ? { id: win.id, ...win.previous } : undefined;
	const ok = MOVE_SOURCES.has(providerId) && !!prevWin;
	// Deep enough that "New" really means new, not "was 51st".
	const depth = Math.max(limit * 4, 200);
	const q = useStat<{ uri: string; name: string; artistName?: string; rank: number }[]>(kind, {
		limit: depth,
		window: prevWin,
		off: !ok,
	});
	return useMemo(() => {
		if (!ok || !q.data) return null;
		const m: Ranks = new Map<string, number>();
		for (const x of q.data) m.set(itemKey(x), x.rank);
		m.full = q.data.length >= depth;
		return m;
	}, [ok, q.data, depth]);
}

/** full: the previous list hit its limit, so a missing item may just have ranked lower. */
type Ranks = Map<string, number> & { full?: boolean };

function moveOf(prev: Ranks | null, uri: string, rank: number): Move {
	if (!prev) return undefined;
	const was = prev.get(uri);
	if (was === undefined) return prev.full ? undefined : "new";
	return was - rank;
}

/** "Show all" only when the shelf filled its limit, so the link leads somewhere new. */
function moreIf(list: unknown[] | undefined, limit: number, href: string): string | undefined {
	return list && list.length >= limit ? href : undefined;
}

/** Offers the next step when a period is empty: jump to all time. */
function EmptyPeriod() {
	const { setPeriod, provider, periodId } = useApp();
	// Early in the day "Today" is empty for everyone: point to the week, which has yesterday in it.
	if (periodId === "today" && provider.periods.includes("this-week"))
		return (
			<span>
				{t("Nothing played today yet.")}{" "}
				<button type="button" className="link" onClick={() => setPeriod("this-week")}>
					{t("Show this week")}
				</button>
			</span>
		);
	return (
		<span>
			{t("No plays in this period.")}{" "}
			{provider.periods.includes("all-time") && (
				<button type="button" className="link" onClick={() => setPeriod("all-time")}>
					{t("Show all time")}
				</button>
			)}
		</span>
	);
}

/* ---------------- Rank switch ---------------- */

/**
 * Plays vs. listening time, next to every ranked list it affects. When the
 * source can't rank by time, "Time" stays visible but unavailable and the
 * reason is written under it.
 */
export function RankSwitch() {
	const { rank, setRank, provider, providerId } = useApp();
	const reason = provider.rankByMinutes()
		? undefined
		: providerId === "statsfm"
			? t("Time needs stats.fm Plus")
			: t("{source} doesn't record time", { source: provider.name });
	return (
		<Choice
			variant="segmented"
			legend={t("Rank by")}
			value={rank}
			onChange={setRank}
			unavailable={reason ? { values: ["minutes"], reason } : undefined}
			options={[
				{ value: "streams", label: t("Plays") },
				{ value: "minutes", label: t("Time") },
			]}
		/>
	);
}

/* ---------------- Hero + stats ---------------- */

/** Same wording as the listening-time tile, when the source knows the period before. */
function playsDelta(now: number, before: number | undefined, periodId: string): { sub?: string; tone?: "up" | "down" } {
	const d = formatDelta(now, before, periodId);
	if (!d) return {};
	if (d.flat) return { sub: d.text };
	return { sub: `${d.up ? "↑" : "↓"} ${d.text}`, tone: d.up ? "up" : "down" };
}

/** One or two plain sentences about the period, under the hero. */
function Insights() {
	const { window: win, periodId } = useApp();
	const summary = useStat<Summary>("summary");
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	// The same hours as the "Busiest hour" tile below, so the sentence can't contradict it.
	const hourly = useStat<Buckets>("hourly", { window: win });
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10 });
	// Only once every input is in, so the type doesn't flip while the page loads.
	const ready = [artists, hourly, genres].every((q) => !q.supported || q.data !== undefined || q.status === "error");
	const persona = ready ? listenerPersona(summary.data, artists.data?.[0], hourly.data, genres.data?.length) : null;
	// One type per screen: when the listener type below is not about the hours,
	// the hours sentence ("You're an evening listener") would read as a second one.
	const lines = homeInsights(summary.data, persona && !persona.fromHours ? undefined : hourly.data, periodId);
	if (!lines.length && !persona) return null;
	return (
		<div className="insights">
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

function Hero() {
	const { periodId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	const summary = useStat<Summary>("summary");
	const top = artists.data?.[0];
	const plays = summary.data?.plays;
	// One fact the tiles below don't repeat: how big #1 is in your listening.
	const share = top?.count !== undefined && plays ? Math.round((top.count / plays) * 100) : undefined;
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
						{t("Top artist")} · {PERIOD_LABELS[periodId]}
						<SrOnly>: </SrOnly>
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

export function Tile({
	label,
	value,
	sub,
	tone,
	main,
}: {
	label: string;
	value: React.ReactNode;
	sub?: React.ReactNode;
	tone?: "up" | "down";
	main?: boolean;
}) {
	return (
		<div className={`stat${main ? " is-main" : ""}`}>
			<span className="stat-label">{label}</span>
			{/* Numbers roll to their new value when the period changes. */}
			<span className="stat-value">
				{typeof value === "string" && /\d/.test(value) ? <Roll text={value} /> : value}
			</span>
			{sub && <span className={`stat-sub${tone ? ` is-${tone}` : ""}`}>{sub}</span>}
		</div>
	);
}

/**
 * The numbers for the period. A tile only appears when the source knows the
 * value: a made-up zero would be wrong, not empty.
 */
function StatTiles() {
	const { periodId, window: win, providerId } = useApp();
	const [h24] = useSetting("use24HourTime");
	const summary = useStat<Summary>("summary");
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
				const delta = s.durationMs !== undefined ? formatDelta(s.durationMs, s.previousDurationMs, periodId) : null;
				const counts = hourly.data?.counts;
				const peak = counts?.some((c) => c > 0) ? counts.indexOf(Math.max(...counts)) : -1;
				// Every tile is built first, so the last one can stretch over the
				// columns its row would leave empty (4 across, 2 on phones).
				const tiles: React.ReactElement[] = [];
				if (s.durationMs !== undefined)
					tiles.push(
						<Tile
							key="time"
							main
							label={t("Listening time")}
							value={duration(s.durationMs)}
							sub={delta && (delta.flat ? delta.text : `${delta.up ? "↑" : "↓"} ${delta.text}`)}
							tone={delta && !delta.flat ? (delta.up ? "up" : "down") : undefined}
						/>,
					);
				// Where skips are known, a play is one that ran past the play threshold; say so
				// when there is room (no comparison line), so the count matches the import's wording.
				const pd = playsDelta(s.plays, s.previousPlays, periodId);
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
				if (peak >= 0) tiles.push(<Tile key="hour" label={t("Busiest hour")} value={formatHour(peak, h24)} />);
				if (s.topGenre)
					tiles.push(
						<Tile
							key="genre"
							label={t("Top genre")}
							value={genreTitle(s.topGenre.name)}
							sub={t("{n}% of plays", { n: Math.round(s.topGenre.share * 100) })}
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
				const fill2 = slots % 2;
				return <div className={`stats fill4-${fill4} fill2-${fill2}`}>{tiles}</div>;
			}}
		</Loaded>
	);
}

/* ---------------- Lists ---------------- */

/**
 * How many columns a card grid currently has. Home shelves use it to show
 * exactly one full row (two on phones, where a row holds three), so a wide
 * screen isn't half empty and a tablet doesn't leave one card on its own.
 */
function useGridColumns(): [number, (el: HTMLOListElement | null) => void] {
	const [cols, setCols] = useState(6);
	const ro = useRef<ResizeObserver | null>(null);
	const ref = (el: HTMLOListElement | null) => {
		ro.current?.disconnect();
		if (!el) return;
		const measure = () => {
			const n = getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length;
			if (n > 0) setCols(n);
		};
		ro.current = new ResizeObserver(measure);
		ro.current.observe(el);
		measure();
	};
	return [cols, ref];
}
const shelfCount = (cols: number) => (cols <= 3 ? cols * 2 : cols);
/** Enough for one row on the widest layout. */
const SHELF = 8;

function ArtistGrid({ limit, genre, shelf }: { limit: number; genre?: string; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopArtist[]>("topArtists", { limit: genre ? 50 : limit });
	const prev = usePreviousRanks("topArtists", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded
			q={q}
			empty={(d) => (genre ? !d.some((a) => a.genres?.includes(genre)) : d.length === 0)}
			emptyText={genre ? t("None of your top artists in this period are tagged {genre}.", { genre }) : <EmptyPeriod />}
			skeleton={<div className="grid skeleton-row" />}
		>
			{(d) => {
				const all = genre ? d.filter((a) => a.genres?.includes(genre)).map((a, i) => ({ ...a, rank: i + 1 })) : d;
				const list = shelf ? all.slice(0, shelfCount(cols)) : all;
				// Neighbours never share a colour (brand book), so tones are assigned per list.
				const tones = tonesFor(list.map((a) => a.name));
				return (
					<div ref={flip}>
						<ol className="grid" ref={shelf ? gridRef : undefined}>
							{list.map((a, i) => (
								<ArtistCard
									key={itemKey(a)}
									a={a}
									tone={tones[i]}
									move={genre ? undefined : moveOf(prev, itemKey(a), a.rank)}
								/>
							))}
						</ol>
					</div>
				);
			}}
		</Loaded>
	);
}

function AlbumGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopAlbum[]>("topAlbums", { limit });
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<div className="grid skeleton-row" />}>
			{(d) => {
				const list = shelf ? d.slice(0, shelfCount(cols)) : d;
				const tones = tonesFor(list.map((a) => a.name));
				return (
					<ol className="grid is-albums" ref={shelf ? gridRef : undefined}>
						{list.map((a, i) => (
							<AlbumCard key={a.uri + a.rank} a={a} tone={tones[i]} />
						))}
					</ol>
				);
			}}
		</Loaded>
	);
}

function TrackList({ limit, compact }: { limit: number; compact?: boolean }) {
	const { provider, rank } = useApp();
	const q = useStat<TopTrack[]>("topTracks", { limit });
	const prev = usePreviousRanks("topTracks", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<div className="skeleton tall" />}>
			{(d) => {
				// A column only exists when the source fills it.
				const cols: Columns = {
					album: !compact && d.some((t) => t.albumName),
					plays: provider.perItemCounts() && d.some((t) => t.count !== undefined),
					time: d.some((t) => t.durationMs),
				};
				const measure = (t: TopTrack) => (rank === "minutes" ? (t.durationMs ?? 0) : (t.count ?? 0));
				const top = Math.max(1, ...d.map(measure));
				const hasMeasure = d.some((t) => measure(t) > 0);
				const tones = tonesFor(d.map((t) => t.name));
				return (
					<div className="rank-list" ref={flip}>
						<RowHeader cols={cols} />
						<Enter as="ol" className="rows" hold={1100}>
							{d.map((t, i) => (
								<TrackRow
									key={itemKey(t)}
									t={t}
									cols={cols}
									tone={tones[i]}
									move={moveOf(prev, itemKey(t), t.rank)}
									// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
									share={hasMeasure ? measure(t) / top : 1 - i / Math.max(d.length, 1)}
								/>
							))}
						</Enter>
					</div>
				);
			}}
		</Loaded>
	);
}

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

function GenreGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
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

/* ---------------- Listening times ---------------- */

function useRhythm() {
	const { window: win } = useApp();
	return rhythmWindow(win);
}

/** Said once above both charts, not in each. */
function RhythmNote() {
	const { periodId } = useApp();
	const r = useRhythm();
	return (
		<p className="note">
			{r.widened
				? t("{period} is too short for a pattern. Showing the last 4 weeks instead.", {
						period: PERIOD_LABELS[periodId],
					})
				: t("{period}, counted in plays.", { period: PERIOD_LABELS[periodId] })}
		</p>
	);
}

const playsText = (n: number) => tn(n, "{n} play", "{n} plays", num(n));

/** level: 2 where the charts sit right under the page title, 3 under a shelf heading. */
function HourChart({ level = 3 }: { level?: 2 | 3 }) {
	const [h24] = useSetting("use24HourTime");
	const r = useRhythm();
	const q = useStat<Buckets>("hourly", { window: r.win });
	const b = q.data;
	const peak = b?.counts.some((v) => v > 0) ? b.counts.indexOf(Math.max(...b.counts)) : -1;
	const cell = (h: number) =>
		b ? `${playsText(b.counts[h])}${b.durationMs[h] ? `, ${duration(b.durationMs[h])}` : ""}` : "";
	return (
		<ChartFigure
			level={level}
			title={t("Time of day")}
			summary={peak >= 0 && t("Busiest at {hour}", { hour: formatHour(peak, h24) })}
			head={[t("Hour"), t("Plays")]}
			rows={b?.counts.map((_, h) => [formatHour(h, h24), cell(h)])}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<div className="skeleton chart" />}>
				{(d) => (
					<>
						<Bars
							values={d.counts}
							labels={d.counts.map((_, h) => formatHour(h, h24))}
							ticks={d.counts.map((_, h) => (h % 6 === 0 ? formatHour(h, h24) : ""))}
							tip={(h) => `${formatHour(h, h24)}: ${cell(h)}`}
						/>
						{d.partial && <p className="note">{t("Based on your most recent scrobbles only.")}</p>}
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
}

function WeekdayChart({ level = 3 }: { level?: 2 | 3 }) {
	const r = useRhythm();
	const q = useStat<Buckets>("weekday", { window: r.win });
	const b = q.data;
	const peak = b?.counts.some((v) => v > 0) ? b.counts.indexOf(Math.max(...b.counts)) : -1;
	const cell = (i: number) =>
		b ? `${playsText(b.counts[i])}${b.durationMs[i] ? `, ${duration(b.durationMs[i])}` : ""}` : "";
	return (
		<ChartFigure
			level={level}
			title={t("Day of the week")}
			summary={peak >= 0 && t("Busiest on {day}", { day: WEEKDAYS_LONG[peak] })}
			head={[t("Day"), t("Plays")]}
			rows={b?.counts.map((_, i) => [WEEKDAYS_LONG[i], cell(i)])}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<div className="skeleton chart" />}>
				{(d) => (
					<>
						<HBars
							values={d.counts}
							labels={WEEKDAYS_SHORT}
							value={(i) => num(d.counts[i])}
							tip={(i) => `${WEEKDAYS_LONG[i]}: ${cell(i)}`}
						/>
						{d.partial && <p className="note">{t("Based on your most recent scrobbles only.")}</p>}
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
}

/** Four fixed steps instead of opacity, so every cell is one of five solid colours. */
function level(count: number, max: number): number {
	if (count <= 0) return 0;
	return Math.min(4, Math.ceil((count / max) * 4));
}

/**
 * When the calendar is wider than the screen it scrolls, and it opens at the
 * newest week (right edge), so "now" is visible and you scroll back in time.
 */
function CalScroll({ children }: { children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	// Stays at the newest week while the layout settles (fonts, the facts wrapping), until you scroll it.
	const moved = useRef(false);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const toEnd = () => {
			if (!moved.current) el.scrollLeft = el.scrollWidth;
		};
		toEnd();
		const ro = new ResizeObserver(toEnd);
		ro.observe(el);
		if (el.firstElementChild) ro.observe(el.firstElementChild);
		return () => ro.disconnect();
	}, []);
	const touch = () => {
		moved.current = true;
	};
	return (
		<div className="cal-block" ref={ref} aria-hidden="true" onPointerDown={touch} onWheel={touch}>
			{children}
		</div>
	);
}

/** Longest run of consecutive days with music. */
function longestRun(days: DayCount[]): number {
	let best = 0;
	let run = 0;
	for (const d of days) {
		run = !d.unknown && d.count > 0 ? run + 1 : 0;
		best = Math.max(best, run);
	}
	return best;
}

const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions) =>
	new Date(`${date}T00:00`).toLocaleDateString(LOCALE, opts);

/**
 * 26 whole weeks, Monday on top, newest week on the right. Cells use the
 * shared 14 px mark, so the grid keeps its size and the facts beside it
 * use the rest of the width.
 */
function Calendar({ heading = 3 }: { heading?: 2 | 3 }) {
	const q = useDaily<DayCount[]>(calendarDays(26));
	const H = heading === 2 ? "h2" : "h3";
	return (
		<div className="panel">
			<div className="panel-head">
				<H>{t("Last 26 weeks")}</H>
			</div>
			<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
				{(days) => {
					const max = Math.max(1, ...days.map((d) => d.count));
					const unknown = days.filter((d) => d.unknown).length;
					const active = days.filter((d) => !d.unknown && d.count > 0).length;
					const best = days.reduce((a, d) => (d.count > a.count ? d : a), days[0]);
					// Month label over the first week column that starts in that month.
					const months: { col: number; label: string }[] = [];
					for (let i = 0; i < days.length; i += 7) {
						const date = new Date(`${days[i].date}T00:00`);
						if (i === 0 || date.getDate() <= 7)
							months.push({ col: i / 7, label: dayLabel(days[i].date, { month: "short" }) });
					}
					// The first month is usually cut short; drop its label when the next one follows closely.
					if (months.length > 1 && months[1].col < 3) months.shift();
					return (
						<div className="cal-layout is-weeks">
							<CalScroll>
								<div className="cal">
									<div className="cal-months" aria-hidden="true">
										{months.map((m) => (
											<span key={`${m.col}${m.label}`} style={{ gridColumn: m.col + 1 }}>
												{m.label}
											</span>
										))}
									</div>
									<div className="cal-days" aria-hidden="true">
										<span>{WEEKDAYS_SHORT[0]}</span>
										<span />
										<span>{WEEKDAYS_SHORT[2]}</span>
										<span />
										<span>{WEEKDAYS_SHORT[4]}</span>
										<span />
										<span />
									</div>
									{/* The grid soaks in from your biggest day outward, once. */}
									<Enter className="cal-grid" hold={1800} heavy>
										{days.map((d, i) => {
											const label = dayLabel(d.date, { weekday: "short", day: "numeric", month: "short" });
											const bi = days.indexOf(best);
											const dist = Math.hypot(Math.floor(i / 7) - Math.floor(bi / 7), (i % 7) - (bi % 7));
											return (
												<span
													key={d.date}
													className={`cal-cell${d.unknown ? " is-unknown" : ""}`}
													data-level={d.unknown ? undefined : level(d.count, max)}
													style={{ "--d": `${Math.round(dist * 32)}ms` } as React.CSSProperties}
													title={d.unknown ? t("{label}: not loaded", { label }) : `${label}: ${playsText(d.count)}`}
												/>
											);
										})}
									</Enter>
								</div>
								<span className="cal-legend" aria-hidden="true">
									{t("Less")}
									{[0, 1, 2, 3, 4].map((l) => (
										<span key={l} className="cal-cell" data-level={l} />
									))}
									{t("More")}
								</span>
							</CalScroll>
							<div className="cal-side">
								<p className="cal-side-head">{t("In these 26 weeks")}</p>
								<dl className="cal-facts">
									<div>
										<dt>{t("Days with music")}</dt>
										<dd>
											{num(active)} <small>{t("of {total}", { total: num(days.length - unknown) })}</small>
										</dd>
									</div>
									<div>
										<dt>{t("Longest run")}</dt>
										<dd>
											{num(longestRun(days))} <small>{t("days")}</small>
										</dd>
									</div>
									{best && best.count > 0 && (
										<div>
											<dt>{t("Biggest day")}</dt>
											<dd>
												{num(best.count)} <small>{t("plays")}</small>
											</dd>
											<dd className="cal-fact-sub">
												{dayLabel(best.date, { weekday: "long", day: "numeric", month: "long" })}
											</dd>
										</div>
									)}
								</dl>
								{unknown > 0 && (
									<p className="note">{t("The oldest {n} days aren't loaded from Last.fm.", { n: num(unknown) })}</p>
								)}
							</div>
						</div>
					);
				}}
			</Loaded>
		</div>
	);
}

/**
 * The same 26 weeks as the calendar, summed per week and drawn as a trail:
 * weeks before the chosen period are dots, the period is the solid line.
 * Shares the calendar's query, so it costs no extra request.
 */
function WeekTrail({ level = 3 }: { level?: 2 | 3 }) {
	const q = useDaily<DayCount[]>(calendarDays(26));
	const { window: win, periodId } = useApp();
	const [weekStart] = useSetting("weekStart");
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
			{(days) => {
				// Each day joins the week it belongs to by date (and the "Week starts on" setting), not by
				// its position, so a short or shifted list can't move every week.
				const first = weekStart === "sunday" ? 0 : 1;
				const weeks: { date: string; start: number; end: number; count: number | undefined }[] = [];
				for (const day of days) {
					const d = new Date(`${day.date}T00:00`);
					const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() - first + 7) % 7));
					const last = weeks[weeks.length - 1];
					const week =
						last && last.start === start.getTime()
							? last
							: {
									date: day.date,
									start: start.getTime(),
									// Calendar arithmetic, so a week with a clock change still ends at midnight.
									end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7).getTime(),
									count: undefined as number | undefined,
								};
					if (week !== last) weeks.push(week);
					if (!day.unknown) week.count = (week.count ?? 0) + day.count;
				}
				const nowWeek = weeks.length - 1;
				const weekLabel = (i: number) =>
					t("Week of {date}", { date: dayLabel(weeks[i].date, { day: "numeric", month: "short" }) });
				const cell = (i: number) => {
					const c = weeks[i].count;
					if (c === undefined) return t("not loaded");
					return i === nowWeek ? t("{plays} so far", { plays: playsText(c) }) : playsText(c);
				};
				// The solid stretch is every week that overlaps the chosen period.
				const inside = weeks.map((w) => w.start < win.end && w.end > win.start);
				let solidFrom = inside.indexOf(true);
				let solidTo = inside.lastIndexOf(true);
				if (solidFrom < 0) solidFrom = solidTo = nowWeek;
				const ticks = weeks.map((w, i) =>
					i === 0 || new Date(`${w.date}T00:00`).getDate() <= 7 ? dayLabel(w.date, { month: "short" }) : "",
				);
				// The first month is usually cut short; drop its label when the next one follows closely.
				if (ticks.slice(1, 4).some(Boolean)) ticks[0] = "";
				const peak = weeks.reduce((a, w, i) => ((w.count ?? -1) > (weeks[a].count ?? -1) ? i : a), 0);
				return (
					<ChartFigure
						level={level}
						title={t("Week by week")}
						summary={
							(weeks[peak].count ?? 0) > 0 &&
							t("Biggest week: {date}", { date: dayLabel(weeks[peak].date, { day: "numeric", month: "short" }) })
						}
						head={[t("Week"), t("Plays")]}
						rows={weeks.map((_, i) => [weekLabel(i), cell(i)])}
					>
						<TrailLine
							values={weeks.map((w) => w.count)}
							solidFrom={solidFrom}
							solidTo={solidTo}
							ticks={ticks}
							tip={(i) => `${weekLabel(i)}: ${cell(i)}`}
						/>
						<p className="note">
							{weeks.length > 0 && win.start < weeks[0].start
								? t("The last 26 weeks. {period} reaches further back, so all of them are in Mint.", {
										period: PERIOD_LABELS[periodId],
									})
								: solidFrom === solidTo
									? t("The last 26 weeks. The Mint point is the week of your chosen period ({period}).", {
											period: PERIOD_LABELS[periodId],
										})
									: t("The last 26 weeks. Mint marks the weeks of your chosen period ({period}).", {
											period: PERIOD_LABELS[periodId],
										})}
						</p>
					</ChartFigure>
				);
			}}
		</Loaded>
	);
}

/* ---------------- History ---------------- */

function RecentList({ limit }: { limit: number }) {
	const q = useRecent<RecentPlay[]>(limit);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={t("Nothing played yet.")} skeleton={<div className="skeleton tall" />}>
			{(d) => (
				<ol className="rows">
					{d.map((p) => (
						<li key={`${p.uri}${p.playedAt}`} className="row is-recent">
							<Art src={p.image} name={p.name} />
							<span className="row-main">
								<a
									className="row-title row-link"
									href={spotifyHref(p.uri, `${p.name} ${p.artistName}`)}
									target="_blank"
									rel="noreferrer noopener"
								>
									{p.name}
									<SrOnly>{NEW_TAB}</SrOnly>
								</a>
								<span className="row-sub">{p.artistName}</span>
							</span>
							<span className="row-cell">
								<SrOnly>{t("played ")}</SrOnly>
								{ago(p.playedAt)}
							</span>
						</li>
					))}
				</ol>
			)}
		</Loaded>
	);
}

/* ---------------- Notices ---------------- */

const RECAP_KEY = "soundtrail:recap-dismissed";

const YEAR_KEY = "soundtrail:year-dismissed";

/** December and early January: the year is (nearly) done, so offer it as a story. */
function YearNotice({ fallback = null }: { fallback?: ReactNode }) {
	const { provider, providerId } = useApp();
	const now = new Date();
	const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
	// In January "Your year" opens on the year just finished, where the source can show it.
	const season = now.getMonth() === 11 || (now.getMonth() === 0 && ANY_WINDOW_SOURCES.includes(providerId));
	const win = useMemo(() => yearWindow(year), [year]);
	// Only when there is a year to show: not while the source fails or has no plays for it.
	const summary = useStat<Summary>("summary", { window: win, off: !season });
	const [dismissed, setDismissed] = useState(() => {
		try {
			return localStorage.getItem(YEAR_KEY);
		} catch {
			return null;
		}
	});
	if (!season || dismissed === String(year) || !provider.periods.includes("this-year")) return fallback;
	// Still asking: nothing yet, so the slot doesn't flip from one notice to the other.
	if (summary.data === undefined && summary.status !== "error") return null;
	if (!summary.data || summary.data.plays === 0) return fallback;
	const close = () => {
		try {
			localStorage.setItem(YEAR_KEY, String(year));
		} catch {}
		setDismissed(String(year));
	};
	return (
		<section className="notice is-year" aria-labelledby="year-title">
			<span>
				<strong id="year-title">{t("Your {year} is ready.", { year })}</strong>{" "}
				{t("Walk your year as a trail, one slide at a time.")}
			</span>
			<span className="notice-actions">
				<a className="btn" href="#/year">
					{t("Show my year")}
				</a>
				<button type="button" className="icon-btn" aria-label={t("Dismiss")} onClick={close}>
					<Icon name="close" size={18} />
				</button>
			</span>
		</section>
	);
}

/** First week of a month: offer last month as a finished whole. */
function MonthNotice() {
	const { provider, periodId, setPeriod } = useApp();
	const [dismissed, setDismissed] = useState(() => {
		try {
			return localStorage.getItem(RECAP_KEY);
		} catch {
			return null;
		}
	});
	const now = new Date();
	const key = `${now.getFullYear()}-${now.getMonth()}`;
	if (now.getDate() > 7 || dismissed === key || periodId === "last-month" || !provider.periods.includes("last-month"))
		return null;
	const month = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString(LOCALE, { month: "long" });
	const close = () => {
		try {
			localStorage.setItem(RECAP_KEY, key);
		} catch {}
		setDismissed(key);
	};
	return (
		<section className="notice" aria-labelledby="recap-title">
			<span>
				<strong id="recap-title">{t("{month} is done.", { month })}</strong> {t("See what you played most.")}
			</span>
			<span className="notice-actions">
				<button
					type="button"
					className="btn"
					onClick={() => {
						setPeriod("last-month");
						close();
					}}
				>
					{t("Show {month}", { month })}
				</button>
				<button type="button" className="icon-btn" aria-label={t("Dismiss")} onClick={close}>
					<Icon name="close" size={18} />
				</button>
			</span>
		</section>
	);
}

/* ---------------- Pages ---------------- */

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
			<Hero />
			<Insights />
			<div className="content">
				<StatTiles />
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

function Page({
	title,
	kicker,
	aside,
	titleIsName,
	children,
}: {
	title: string;
	/** Genre names come lowercase from the sources; show them capitalised. */
	titleIsName?: boolean;
	kicker?: string;
	aside?: React.ReactNode;
	children: React.ReactNode;
}) {
	const { periodId } = useApp();
	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{kicker ?? PERIOD_LABELS[periodId]}
							<SrOnly>: </SrOnly>
						</span>
						<span className={titleIsName ? "is-genre" : undefined}>{title}</span>
					</h1>
				</div>
				{aside}
			</header>
			<div className="content">{children}</div>
		</>
	);
}

export const TracksView = () => (
	<Page title={t("Tracks")} aside={<RankSwitch />}>
		<TrackList limit={50} />
	</Page>
);

/** The Artists page's one showpiece: the top ten in orbit. Uses the list the grid already loaded. */
function OrbitPanel() {
	const q = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const list = q.data?.slice(0, 10) ?? [];
	if (list.length < 3) return null;
	return (
		<ArtistOrbit artists={list} tones={tonesFor(list.map((a) => a.name))} href={(a) => spotifyHref(a.uri, a.name)} />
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

export function ArtistsView({ genre }: { genre?: string }) {
	if (genre)
		return (
			<Page title={genre} kicker={t("Artists tagged")} titleIsName>
				<a className="back-link" href="#/artists">
					<Icon name="back" size={16} />
					{t("All artists")}
				</a>
				<ArtistGrid limit={50} genre={genre} />
			</Page>
		);
	return (
		<Page title={t("Artists")} aside={<RankSwitch />}>
			<OrbitPanel />
			<ArtistGrid limit={50} />
		</Page>
	);
}

/**
 * Pages stay in the navigation for every source; when the source can't fill
 * one, the page says so and offers the way out instead of disappearing.
 */
function Unavailable({ what }: { what: string }) {
	const { provider } = useApp();
	return (
		<div className="empty-page">
			<p>{t("{source} doesn't share {what}.", { source: provider.name, what })}</p>
			<a className="btn-outline is-small" href="#/sources">
				{t("Choose another source")}
			</a>
		</div>
	);
}

export function AlbumsView() {
	const ok = useSupports("topAlbums");
	return (
		<Page title={t("Albums")} aside={ok && <RankSwitch />}>
			{ok ? <AlbumGrid limit={50} /> : <Unavailable what={t("albums")} />}
		</Page>
	);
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

export function TimesView() {
	const ok = useSupports("hourly");
	return (
		<Page title={t("Listening times")}>
			{ok ? (
				<>
					<RhythmNote />
					<div className="two-col">
						<HourChart level={2} />
						<WeekdayChart level={2} />
					</div>
					<Calendar heading={2} />
					<WeekTrail level={2} />
				</>
			) : (
				<Unavailable what={t("listening times")} />
			)}
		</Page>
	);
}

export const HistoryView = () => (
	<Page title={t("History")} kicker={t("Latest first")}>
		<RecentList limit={50} />
	</Page>
);
