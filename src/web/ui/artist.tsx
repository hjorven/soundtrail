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
import { LOCALE, midSentence, t, tn } from "../../shared/i18n/i18n";
import { PERIOD_LABELS } from "../../shared/providers/periods";
import type { ArtistDetail, TopArtist, TopTrack } from "../../shared/providers/types";
import { Loaded, SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { Bars, ChartFigure } from "./components/charts";
import { ago, duration, num } from "./components/format";
import { Icon } from "./components/icons";
import { itemKey, spotifyHref, useArtistDetail, useStat } from "./data";
import { Tile } from "./views/shared";
import { soleWinner } from "./winner";

const CHART_MONTHS = 24;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "2025-03" as the UI language writes a month: "Mar 2025", "März 2025". */
function monthLabel(key: string, opts: Intl.DateTimeFormatOptions = { month: "short", year: "numeric" }): string {
	const [y, m] = key.split("-").map(Number);
	return new Date(y, m - 1, 1).toLocaleDateString(LOCALE, opts);
}

/**
 * Axis text for the month bars: every quarter (Jan, Apr, Jul, Oct), with the year on
 * January and on the first bar. Short charts name every month or every other one.
 */
function monthTicks(keys: string[]): { ticks: string[]; minor: boolean[] } {
	const step = keys.length <= 8 ? 1 : keys.length <= 14 ? 2 : 3;
	const ticks = keys.map((key, i) => {
		const m = Number(key.slice(5)) - 1;
		if (i !== 0 && m % step !== 0) return "";
		return i === 0 || m === 0 ? monthLabel(key) : monthLabel(key, { month: "short" });
	});
	// The first bar's label gives way when the next one follows closely.
	const next = ticks.findIndex((x, i) => i > 0 && x);
	if (next > 0 && next < step) ticks[0] = "";
	// On a narrow card only the half years keep a label.
	const minor = keys.map((key, i) => step === 3 && ticks[i] !== "" && (Number(key.slice(5)) - 1) % 6 !== 0);
	return { ticks, minor };
}

function dayLabel(ms: number): string {
	return new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

export function ArtistView({ name }: { name: string }) {
	const { periodId, providerId } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100 });
	const detail = useArtistDetail<ArtistDetail | null>(name);
	const top = artists.data?.find((a) => same(a.name, name));
	const display = top?.name ?? name;
	const period = midSentence(PERIOD_LABELS[periodId]);
	const theirTracks = (tracks.data ?? []).filter((t) => same(t.artistName, name)).slice(0, 10);

	if (!name)
		return (
			<div className="page-head">
				<div>
					<h1 className="page-title">{t("Artist")}</h1>
					<p className="note">{t("No artist picked. Open one from Artists.")}</p>
				</div>
			</div>
		);

	return (
		<>
			<header className="artist-hero">
				<a className="back-link" href="#/artists">
					<Icon name="back" size={16} />
					{t("Artists")}
				</a>
				<div className="artist-hero-row">
					<span className="artist-portrait" style={{ viewTransitionName: "artist-art" }}>
						<Art src={top?.image} name={display} round />
					</span>
					<div className="artist-hero-text">
						<h1 className="page-title">
							<span className="kicker">
								{t("Artist")}
								<SrOnly>: </SrOnly>
							</span>
							<span>{display}</span>
						</h1>
						<p className="hero-meta">
							{top
								? [
										t("#{rank} of your artists ({period})", { rank: top.rank, period }),
										top.count !== undefined ? tn(top.count, "{n} play", "{n} plays", num(top.count)) : null,
										top.genres?.slice(0, 3).join(", "),
									]
										.filter(Boolean)
										.join(" · ")
								: artists.data
									? t("Not in your top 50 for {period}.", { period })
									: " "}
						</p>
						{providerId !== "demo" && (
							<a
								className="btn-outline artist-open"
								href={spotifyHref(top?.uri, display)}
								target="_blank"
								rel="noreferrer noopener"
							>
								{t("Open in Spotify")}
								<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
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
					emptyText={t("No plays of this artist in your history yet.")}
					skeleton={<div className="skeleton chart" />}
				>
					{(d) => d && <AllTime d={d} />}
				</Loaded>
				{!detail.supported && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Their tracks in your top 100")}</h2>
						{theirTracks.length ? (
							<ol className="artist-tracks">
								{theirTracks.map((track) => (
									<li key={itemKey(track)}>
										<span className="artist-track-name">{track.name}</span>
										{track.count !== undefined && (
											<span className="muted small">{tn(track.count, "{n} play", "{n} plays", num(track.count))}</span>
										)}
									</li>
								))}
							</ol>
						) : (
							<p className="note">{tracks.data ? t("None in {period}.", { period }) : t("Loading…")}</p>
						)}
					</section>
				)}
			</div>
		</>
	);
}

function AllTime({ d }: { d: ArtistDetail }) {
	const months = d.months.slice(-CHART_MONTHS);
	const peak = soleWinner(months.map((m) => m.count));
	return (
		<>
			<div className="stats">
				<Tile label={t("Plays, all time")} value={num(d.plays)} />
				<Tile label={t("Listening time")} value={duration(d.durationMs)} />
				{d.firstPlayAt !== undefined && <Tile label={t("First heard")} value={dayLabel(d.firstPlayAt)} />}
				{d.lastPlayAt !== undefined && <Tile label={t("Last played")} value={<span>{ago(d.lastPlayAt)}</span>} />}
			</div>
			<section className="shelf">
				<ChartFigure
					level={2}
					title={t("Plays per month")}
					summary={
						months[peak]?.count
							? t("Most in {month}", { month: monthLabel(months[peak].key) }) +
								(d.months.length > CHART_MONTHS ? t(". Last {n} months shown", { n: CHART_MONTHS }) : "")
							: undefined
					}
					head={[t("Month"), t("Plays")]}
					rows={months.map((m) => [monthLabel(m.key), num(m.count)])}
				>
					<div className="artist-chart">
						<Bars
							values={months.map((m) => m.count)}
							labels={months.map((m) => m.key)}
							{...monthTicks(months.map((m) => m.key))}
							tip={(i) =>
								`${monthLabel(months[i].key)}: ${tn(months[i].count, "{n} play", "{n} plays", num(months[i].count))}`
							}
						/>
					</div>
				</ChartFigure>
			</section>
			{d.tracks.length > 0 && (
				<section className="shelf">
					<h2 className="artist-h2">{t("Most played, all time")}</h2>
					<ol className="artist-tracks">
						{d.tracks.map((track) => (
							<li key={track.uri + track.name}>
								<Art src={track.image} name={track.name} />
								<span className="artist-track-name">{track.name}</span>
								<span className="muted small">{tn(track.count, "{n} play", "{n} plays", num(track.count))}</span>
							</li>
						))}
					</ol>
				</section>
			)}
		</>
	);
}
