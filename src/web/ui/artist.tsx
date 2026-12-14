/**
 * One artist's page (#/artist?name=...).
 *
 * Works for every source with what the top lists already say: rank, plays
 * and the artist's tracks in your top list for the period. Sources that keep
 * the plays themselves (Spotify export, sample data) add the all-time story:
 * first and last play, every month since, the most played tracks.
 *
 * The portrait carries the same view-transition-name as the card it came
 * from, so it grows from the grid into the page where the browser can.
 */
import { useApp } from "../../app/state";
import { PERIOD_LABELS } from "../../shared/providers/periods";
import type { ArtistDetail, TopArtist, TopTrack } from "../../shared/providers/types";
import { Art, ago, Bars, ChartFigure, duration, Icon, Loaded, num, SrOnly } from "./components";
import { spotifyHref, useArtistDetail, useStat } from "./data";
import { Tile } from "./views";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CHART_MONTHS = 24;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function monthLabel(key: string): string {
	const [y, m] = key.split("-").map(Number);
	return `${MONTHS[m - 1]} ${y}`;
}

function dayLabel(ms: number): string {
	return new Date(ms).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

export function ArtistView({ name }: { name: string }) {
	const { periodId, providerId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100 });
	const detail = useArtistDetail<ArtistDetail | null>(name);
	const top = artists.data?.find((a) => same(a.name, name));
	const display = top?.name ?? name;
	const period = PERIOD_LABELS[periodId].toLowerCase();
	const theirTracks = (tracks.data ?? []).filter((t) => same(t.artistName, name)).slice(0, 10);

	if (!name)
		return (
			<div className="page-head">
				<div>
					<h1 className="page-title">Artist</h1>
					<p className="note">No artist picked. Open one from Artists.</p>
				</div>
			</div>
		);

	return (
		<>
			<header className="artist-hero">
				<a className="back-link" href="#/artists">
					<Icon name="back" size={16} />
					Artists
				</a>
				<div className="artist-hero-row">
					<span className="artist-portrait" style={{ viewTransitionName: "artist-art" }}>
						<Art src={top?.image} name={display} round />
					</span>
					<div className="artist-hero-text">
						<h1 className="page-title">
							<span className="kicker">
								Artist
								<SrOnly>: </SrOnly>
							</span>
							<span>{display}</span>
						</h1>
						<p className="hero-meta">
							{top
								? [
										`#${top.rank} in ${period}`,
										top.count !== undefined ? `${num(top.count)} ${top.count === 1 ? "play" : "plays"}` : null,
										top.genres?.slice(0, 3).join(", "),
									]
										.filter(Boolean)
										.join(" · ")
								: artists.data
									? `Not in your top 50 for ${period}.`
									: " "}
						</p>
						{providerId !== "demo" && (
							<a
								className="btn-outline artist-open"
								href={spotifyHref(top?.uri, display)}
								target="_blank"
								rel="noreferrer noopener"
							>
								Open in Spotify
								<SrOnly> (opens in a new tab)</SrOnly>
								<Icon name="external" size={16} />
							</a>
						)}
					</div>
				</div>
			</header>
			<div className="content artist-page">
				<Loaded
					q={detail}
					empty={(d) => d === null}
					emptyText="No plays of this artist in your history yet."
					skeleton={<div className="skeleton chart" />}
				>
					{(d) => d && <AllTime d={d} />}
				</Loaded>
				{!detail.supported && (
					<section className="shelf">
						<h2 className="artist-h2">Their tracks in your top 100</h2>
						{theirTracks.length ? (
							<ol className="artist-tracks">
								{theirTracks.map((t) => (
									<li key={t.uri}>
										<span className="artist-track-name">{t.name}</span>
										{t.count !== undefined && <span className="muted small">{num(t.count)} plays</span>}
									</li>
								))}
							</ol>
						) : (
							<p className="note">{tracks.data ? `None in ${period}.` : "Loading…"}</p>
						)}
					</section>
				)}
			</div>
		</>
	);
}

function AllTime({ d }: { d: ArtistDetail }) {
	const months = d.months.slice(-CHART_MONTHS);
	const peak = months.reduce((best, m, i) => (m.count > months[best].count ? i : best), 0);
	return (
		<>
			<div className="stats">
				<Tile label="Plays, all time" value={num(d.plays)} />
				<Tile label="Listening time" value={duration(d.durationMs)} />
				{d.firstPlayAt !== undefined && <Tile label="First heard" value={dayLabel(d.firstPlayAt)} />}
				{d.lastPlayAt !== undefined && <Tile label="Last played" value={ago(d.lastPlayAt)} />}
			</div>
			<section className="shelf">
				<ChartFigure
					level={2}
					title="Plays per month"
					summary={
						months[peak]?.count
							? `Most in ${monthLabel(months[peak].key)}${d.months.length > CHART_MONTHS ? `. Last ${CHART_MONTHS} months shown` : ""}`
							: undefined
					}
					head={["Month", "Plays"]}
					rows={months.map((m) => [monthLabel(m.key), num(m.count)])}
				>
					<div className="artist-chart">
						<Bars
							values={months.map((m) => m.count)}
							labels={months.map((m) => m.key)}
							ticks={months.map((m, i) =>
								m.key.endsWith("-01") || i === 0 ? `${MONTHS[Number(m.key.slice(5)) - 1]} ’${m.key.slice(2, 4)}` : "",
							)}
							tip={(i) => `${monthLabel(months[i].key)}: ${num(months[i].count)} plays`}
						/>
					</div>
				</ChartFigure>
			</section>
			{d.tracks.length > 0 && (
				<section className="shelf">
					<h2 className="artist-h2">Most played, all time</h2>
					<ol className="artist-tracks">
						{d.tracks.map((t) => (
							<li key={t.uri + t.name}>
								<Art src={t.image} name={t.name} />
								<span className="artist-track-name">{t.name}</span>
								<span className="muted small">
									{num(t.count)} {t.count === 1 ? "play" : "plays"}
								</span>
							</li>
						))}
					</ol>
				</section>
			)}
		</>
	);
}
