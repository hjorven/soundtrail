import { useApp } from "../../app/state";
import { PERIOD_LABELS } from "../../shared/providers/periods";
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
import {
	AlbumCard,
	Art,
	ArtistCard,
	ago,
	Bars,
	duration,
	GenreTile,
	Loaded,
	num,
	Shelf,
	TrackHeader,
	TrackRow,
} from "./components";
import { rhythmWindow, spotifyHref, useDaily, useRecent, useStat } from "./data";

const isEmpty = (d: unknown[]) => d.length === 0;

function Hero() {
	const { periodId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: 6 });
	const summary = useStat<Summary>("summary");
	const top = artists.data?.[0];
	const s = summary.data;
	return (
		<header className="hero">
			<div className="hero-art">
				<Art src={top?.image} name={top?.name ?? "?"} round />
			</div>
			<div className="hero-text">
				<span className="hero-kicker">Your top artist · {PERIOD_LABELS[periodId]}</span>
				<h1 className="hero-title">{top?.name ?? (artists.status === "loading" ? "…" : "No plays yet")}</h1>
				{s && (
					<p className="hero-meta">
						{s.durationMs !== undefined && <strong>{duration(s.durationMs)}</strong>}
						{s.durationMs !== undefined && " listened · "}
						{num(s.plays)} plays
						{s.uniqueArtists !== undefined && ` · ${num(s.uniqueArtists)} artists`}
						{s.uniqueTracks !== undefined && ` · ${num(s.uniqueTracks)} tracks`}
					</p>
				)}
			</div>
		</header>
	);
}

function Change({ now, before }: { now?: number; before?: number }) {
	if (now === undefined || !before) return null;
	const pct = Math.round(((now - before) / before) * 100);
	if (pct === 0) return <span className="stat-sub">same as before</span>;
	return (
		<span className={`stat-sub ${pct > 0 ? "is-up" : "is-down"}`}>
			{pct > 0 ? "▲" : "▼"} {Math.abs(pct)}% vs. previous
		</span>
	);
}

function StatTiles() {
	const summary = useStat<Summary>("summary");
	return (
		<Loaded q={summary} skeleton={<div className="stats skeleton-row" />}>
			{(s) => (
				<div className="stats">
					{s.durationMs !== undefined && (
						<div className="stat">
							<span className="stat-label">Listening time</span>
							<span className="stat-value">{duration(s.durationMs)}</span>
							<Change now={s.durationMs} before={s.previousDurationMs} />
						</div>
					)}
					<div className="stat">
						<span className="stat-label">Plays</span>
						<span className="stat-value">{num(s.plays)}</span>
					</div>
					{s.activeDays !== undefined && (
						<div className="stat">
							<span className="stat-label">Active days</span>
							<span className="stat-value">
								{num(s.activeDays)}
								<small> / {num(s.windowDays)}</small>
							</span>
						</div>
					)}
					{s.newArtists !== undefined && (
						<div className="stat">
							<span className="stat-label">New artists</span>
							<span className="stat-value">{num(s.newArtists)}</span>
						</div>
					)}
					{s.topGenre && (
						<div className="stat">
							<span className="stat-label">Top genre</span>
							<span className="stat-value is-text">{s.topGenre.name}</span>
							<span className="stat-sub">{Math.round(s.topGenre.share * 100)}% of plays</span>
						</div>
					)}
					{s.streak !== undefined && s.streak > 1 && (
						<div className="stat">
							<span className="stat-label">Streak</span>
							<span className="stat-value">{num(s.streak)} days</span>
						</div>
					)}
				</div>
			)}
		</Loaded>
	);
}

function ArtistGrid({ limit }: { limit: number }) {
	const q = useStat<TopArtist[]>("topArtists", { limit });
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="grid skeleton-row" />}>
			{(d) => (
				<div className="grid">
					{d.map((a) => (
						<ArtistCard key={a.uri + a.rank} a={a} />
					))}
				</div>
			)}
		</Loaded>
	);
}

function AlbumGrid({ limit }: { limit: number }) {
	const q = useStat<TopAlbum[]>("topAlbums", { limit });
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="grid skeleton-row" />}>
			{(d) => (
				<div className="grid">
					{d.map((a) => (
						<AlbumCard key={a.uri + a.rank} a={a} />
					))}
				</div>
			)}
		</Loaded>
	);
}

function TrackList({ limit, showAlbum = true }: { limit: number; showAlbum?: boolean }) {
	const q = useStat<TopTrack[]>("topTracks", { limit });
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton tall" />}>
			{(d) => (
				<div className="tracks">
					<TrackHeader showAlbum={showAlbum} />
					{d.map((t) => (
						<TrackRow key={t.uri + t.rank} t={t} showAlbum={showAlbum} />
					))}
				</div>
			)}
		</Loaded>
	);
}

function GenreGrid({ limit }: { limit: number }) {
	const q = useStat<TopGenre[]>("topGenres", { limit });
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="genres skeleton-row" />}>
			{(d) => (
				<div className="genres">
					{d.map((g) => (
						<GenreTile key={g.name} g={g} />
					))}
				</div>
			)}
		</Loaded>
	);
}

const HOURS = Array.from({ length: 24 }, (_, h) => (h % 6 === 0 ? `${h}:00` : ""));
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function RhythmNote({ widened }: { widened: boolean }) {
	const { periodId } = useApp();
	return (
		<p className="muted small">
			{widened
				? `${PERIOD_LABELS[periodId]} is too short for a pattern, so this shows the last 4 weeks.`
				: `Based on ${PERIOD_LABELS[periodId].toLowerCase()}.`}
		</p>
	);
}

function HourChart() {
	const { window: win, rank } = useApp();
	const r = rhythmWindow(win);
	const q = useStat<Buckets>("hourly", { window: r.win });
	const useTime = rank === "minutes";
	return (
		<div className="panel">
			<h3>Time of day</h3>
			<RhythmNote widened={r.widened} />
			<Loaded q={q} empty={(b) => b.counts.every((c) => c === 0)} skeleton={<div className="skeleton chart" />}>
				{(b) => (
					<Bars
						values={useTime ? b.durationMs : b.counts}
						labels={HOURS}
						format={(v) => (useTime ? duration(v) : `${num(v)} plays`)}
					/>
				)}
			</Loaded>
		</div>
	);
}

function WeekdayChart() {
	const { window: win, rank } = useApp();
	const r = rhythmWindow(win);
	const q = useStat<Buckets>("weekday", { window: r.win });
	const useTime = rank === "minutes";
	return (
		<div className="panel">
			<h3>Day of the week</h3>
			<RhythmNote widened={r.widened} />
			<Loaded q={q} empty={(b) => b.counts.every((c) => c === 0)} skeleton={<div className="skeleton chart" />}>
				{(b) => (
					<Bars
						values={useTime ? b.durationMs : b.counts}
						labels={DAYS}
						format={(v) => (useTime ? duration(v) : `${num(v)} plays`)}
					/>
				)}
			</Loaded>
		</div>
	);
}

/** 26 weeks as a GitHub-style calendar, Monday at the top. */
function Calendar() {
	const q = useDaily<DayCount[]>(182);
	return (
		<div className="panel">
			<h3>Last 26 weeks</h3>
			<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
				{(days) => {
					const max = Math.max(1, ...days.map((d) => d.count));
					const first = new Date(`${days[0].date}T00:00`);
					const pad = (first.getDay() + 6) % 7;
					return (
						<div className="calendar">
							{Array.from({ length: pad }, (_, i) => (
								<span key={`pad${i}`} className="cal-day is-pad" />
							))}
							{days.map((d) => (
								<span
									key={d.date}
									className={`cal-day${d.unknown ? " is-unknown" : ""}`}
									style={{ opacity: d.count ? 0.25 + 0.75 * (d.count / max) : undefined }}
									data-on={d.count > 0 ? "" : undefined}
									title={`${new Date(`${d.date}T00:00`).toLocaleDateString()}: ${num(d.count)} plays`}
								/>
							))}
						</div>
					);
				}}
			</Loaded>
		</div>
	);
}

function RecentList({ limit }: { limit: number }) {
	const q = useRecent<RecentPlay[]>(limit);
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton tall" />}>
			{(d) => (
				<div className="tracks">
					{d.map((p) => (
						<a
							key={`${p.uri}${p.playedAt}`}
							className="track-row is-recent"
							href={spotifyHref(p.uri, `${p.name} ${p.artistName}`)}
							target="_blank"
							rel="noreferrer noopener"
						>
							<Art src={p.image} name={p.name} />
							<span className="track-main">
								<span className="track-name">{p.name}</span>
								<span className="track-artist">{p.artistName}</span>
							</span>
							<span className="track-time">{ago(p.playedAt)}</span>
						</a>
					))}
				</div>
			)}
		</Loaded>
	);
}

export function HomeView() {
	return (
		<>
			<Hero />
			<div className="content">
				<StatTiles />
				<Shelf title="Top artists" more="#/artists">
					<ArtistGrid limit={6} />
				</Shelf>
				<Shelf title="Top tracks" more="#/tracks">
					<TrackList limit={5} showAlbum={false} />
				</Shelf>
				<Shelf title="Top albums" more="#/albums">
					<AlbumGrid limit={6} />
				</Shelf>
				<Shelf title="Your genres" more="#/genres">
					<GenreGrid limit={8} />
				</Shelf>
				<Shelf title="When you listen" more="#/rhythm">
					<div className="two-col">
						<HourChart />
						<WeekdayChart />
					</div>
				</Shelf>
				<Shelf title="Recently played" more="#/history">
					<RecentList limit={5} />
				</Shelf>
			</div>
		</>
	);
}

function Page({ title, children }: { title: string; children: React.ReactNode }) {
	const { periodId } = useApp();
	return (
		<>
			<header className="page-head">
				<span className="hero-kicker">{PERIOD_LABELS[periodId]}</span>
				<h1 className="page-title">{title}</h1>
			</header>
			<div className="content">{children}</div>
		</>
	);
}

export const TracksView = () => (
	<Page title="Top tracks">
		<TrackList limit={50} />
	</Page>
);
export const ArtistsView = () => (
	<Page title="Top artists">
		<ArtistGrid limit={50} />
	</Page>
);
export const AlbumsView = () => (
	<Page title="Top albums">
		<AlbumGrid limit={50} />
	</Page>
);
export const GenresView = () => (
	<Page title="Genres">
		<GenreGrid limit={50} />
	</Page>
);
export const RhythmView = () => (
	<Page title="When you listen">
		<div className="two-col">
			<HourChart />
			<WeekdayChart />
		</div>
		<Calendar />
	</Page>
);
export function HistoryView() {
	return (
		<>
			<header className="page-head">
				<span className="hero-kicker">Latest first</span>
				<h1 className="page-title">Recently played</h1>
			</header>
			<div className="content">
				<RecentList limit={50} />
			</div>
		</>
	);
}
