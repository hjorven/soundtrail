/**
 * "On this day": what you played on today's date in earlier years, and before that at most one
 * milestone from the last days. Sources that keep or count every play say which years have plays
 * (`memories`); ListenBrainz is asked for the last five. The shelf hides itself when there is
 * nothing to remember, so it never shows an empty promise.
 */
import { type CSSProperties, useId, useMemo } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useQuery } from "../../app/query/useQuery";
import { useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { dayInYear, pickDays } from "../../shared/providers/local/memories";
import type { PeriodWindow } from "../../shared/providers/periods";
import type { Buckets, Memories, Milestone, TopArtist, TopTrack } from "../../shared/providers/types";
import { NEW_TAB, Shelf, SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { duration, formatHour, num, plays } from "./components/format";
import { itemKey, spotifyHref, useStat, useSupports } from "./data";
import { Enter } from "./fx/motion";
import { useLateArrival } from "./keep-place";

const SOURCES = new Set(["local", "demo", "listenbrainz", "lastfm"]);
/** Years back, for a source that can't say which ones have plays. */
const FIXED = [1, 2, 3, 4, 5];
const TRAIL = Array.from({ length: 9 }, (_, i) => i);

const dateText = (ms: number) =>
	new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });

const label = (yearsAgo: number, start: number) =>
	`${yearsAgo === 1 ? t("A year ago") : t("{n} years ago", { n: yearsAgo })} · ${dateText(start)}`;

/** Which years have plays on this date, and the milestone. Asked anew when the date changes. */
function useMemories(today: string) {
	const { provider, source, providerId } = useApp();
	const fn = SOURCES.has(providerId) ? provider.memories : undefined;
	const key = fn ? `web:${source}:memories:${today}` : null;
	const q = useQuery<Memories>(key, (signal) => (fn ? fn.call(provider, { signal }) : Promise.reject()), {
		persist: providerId !== "local" && providerId !== "demo",
	});
	return { ...q, supported: !!fn };
}

/** A song that leads to Spotify, its artist to the artist's page where the source has one. */
function Song({
	song,
	image,
	value,
}: {
	song: { uri?: string; name: string; artistName: string };
	image?: string;
	value?: string;
}) {
	const pages = useSupports("artistDetail");
	return (
		<>
			<Art src={image} name={song.name} />
			<span className="otd-text">
				<a
					className="otd-name"
					href={spotifyHref(song.uri, `${song.name} ${song.artistName}`)}
					target="_blank"
					rel="noreferrer noopener"
				>
					{song.name}
					<SrOnly>{NEW_TAB}</SrOnly>
				</a>
				<span className="otd-sub muted small">
					{pages ? (
						<a href={`#/artist?name=${encodeURIComponent(song.artistName)}`}>{song.artistName}</a>
					) : (
						<span>{song.artistName}</span>
					)}
					{value && <span className="otd-value">{value}</span>}
				</span>
			</span>
		</>
	);
}

function milestoneText({ kind, n, today, play }: Milestone): string {
	const artist = play.artistName;
	if (kind === "play") return t("Your {n}th play was {artist}.", { n: num(n), artist });
	if (kind === "hours") return t("You've now listened to {artist} for {n} hours.", { n: num(n), artist });
	if (today)
		return n === 1
			? t("A year ago today you heard {artist} for the first time.", { artist })
			: t("{n} years ago today you heard {artist} for the first time.", { n, artist });
	return n === 1
		? t("Around this time a year ago you heard {artist} for the first time.", { artist })
		: t("Around this time {n} years ago you heard {artist} for the first time.", { n, artist });
}

function MilestoneCard({ m }: { m: Milestone }) {
	const id = useId();
	const at = m.play.playedAt;
	// The top list of that one moment is this song, with the cover the other lists would show.
	const win = useMemo<PeriodWindow>(() => ({ id: "today", start: at, end: at + 1 }), [at]);
	const then = useStat<TopTrack[]>("topTracks", { window: win, limit: 3 });
	const image = m.play.image ?? then.data?.find((x) => x.name === m.play.name)?.image;
	return (
		<section className="otd-card is-milestone" aria-labelledby={id}>
			<p className="kicker">
				{t("Milestone")} · {dateText(at)}
			</p>
			<h3 id={id} className="otd-title">
				{milestoneText(m)}
			</h3>
			<div className="otd-song">
				<Song song={m.play} image={image} />
			</div>
			<Enter className="otd-trail" aria-hidden="true">
				{TRAIL.map((i) => (
					<i key={i} style={{ "--i": i } as CSSProperties} />
				))}
				<i className="is-now" style={{ "--i": TRAIL.length } as CSSProperties} />
			</Enter>
		</section>
	);
}

/** The day in one line: how much, how long, and who most of it was; then its 24 hours as dots. */
function DaySum({ win }: { win: PeriodWindow }) {
	const [h24] = useSetting("use24HourTime");
	const hourly = useStat<Buckets>("hourly", { window: win });
	const artists = useStat<TopArtist[]>("topArtists", { window: win, limit: 2 });
	const b = hourly.data;
	// Held open while it loads, so the songs below stay where they are.
	if (!b) return hourly.status === "error" ? null : <div className="otd-sum" />;
	if (b.partial) return null;
	const total = b.counts.reduce((a, c) => a + c, 0);
	const ms = b.durationMs.reduce((a, c) => a + c, 0);
	const most = Math.max(1, ...b.counts);
	const [first, second] = artists.data ?? [];
	// One play is no majority, and with a tie nobody was played most.
	const winner = first && (first.count ?? 0) > Math.max(1, second?.count ?? 0) ? first.name : undefined;
	const facts = [plays(total), ms > 0 && duration(ms), winner && t("mostly {artist}", { artist: winner })];
	return (
		<div className="otd-sum">
			<p className="small">{facts.filter(Boolean).join(", ")}</p>
			<Enter className="otd-hours" aria-hidden="true">
				{b.counts.map((c, i) => (
					<i
						key={i}
						className={c > 0 ? "is-on" : undefined}
						style={{ "--i": i, "--s": Math.sqrt(c / most) } as CSSProperties}
					/>
				))}
			</Enter>
			<p className="otd-axis muted" aria-hidden="true">
				<span>{formatHour(0, h24)}</span>
				<span>{formatHour(12, h24)}</span>
				<span>{formatHour(23, h24)}</span>
			</p>
		</div>
	);
}

function DayCard({ year, win, tracks }: { year: number; win: PeriodWindow; tracks: TopTrack[] }) {
	const id = useId();
	const { rank } = useApp();
	return (
		<section className="otd-card" aria-labelledby={id}>
			<h3 id={id} className="kicker">
				{label(new Date().getFullYear() - year, win.start)}
			</h3>
			<DaySum win={win} />
			<ol className="otd-list">
				{tracks.map((x) => (
					<li key={itemKey(x)} className="otd-song">
						<Song
							song={x}
							image={x.image}
							// The number the list is sorted by.
							value={
								rank === "minutes" && x.durationMs !== undefined
									? duration(x.durationMs)
									: x.count === undefined
										? undefined
										: tn(x.count, "{n} play", "{n} plays", num(x.count))
							}
						/>
					</li>
				))}
			</ol>
		</section>
	);
}

export function OnThisDay() {
	const { providerId } = useApp();
	const on = SOURCES.has(providerId);
	// The date is part of the windows: the next render after midnight shows the new day.
	const today = new Date().toDateString();
	const memories = useMemories(today);
	const days = memories.data?.days;
	const wins = useMemo(() => {
		const now = new Date(today).getTime();
		const years = memories.supported
			? pickDays(days ?? []).map((d) => d.year)
			: FIXED.map((n) => new Date(now).getFullYear() - n);
		return years.map((year) => ({ year, win: dayInYear(year, now) }));
	}, [today, days, memories.supported]);
	const ask = (n: number) => ({ window: wins[n]?.win, limit: 3, off: !on || !wins[n] });
	const lists = [
		useStat<TopTrack[]>("topTracks", ask(0)),
		useStat<TopTrack[]>("topTracks", ask(1)),
		useStat<TopTrack[]>("topTracks", ask(2)),
		useStat<TopTrack[]>("topTracks", ask(3)),
		useStat<TopTrack[]>("topTracks", ask(4)),
	];
	// All at once, so cards don't push each other around.
	const waiting = wins.some((_, n) => lists[n].data === undefined && lists[n].status !== "error");
	const found = wins.flatMap(({ year, win }, n) => {
		const tracks = lists[n].data ?? [];
		return tracks.length ? [{ year, win, tracks, count: tracks.reduce((a, x) => a + (x.count ?? 0), 0) }] : [];
	});
	const shown = pickDays(found) as typeof found;
	const milestone = memories.data?.milestone;
	const some = on && !waiting && (shown.length > 0 || !!milestone);
	const late = useLateArrival(some);
	if (some && !late.shown) return <div ref={late.spot} />;
	if (!some) return null;
	return (
		<Shelf title={t("On this day")}>
			<div className="otd">
				{milestone && <MilestoneCard m={milestone} />}
				{shown.length > 0 && (
					<div className={`otd-days has-${shown.length}`}>
						{shown.map((d) => (
							<DayCard key={d.year} {...d} />
						))}
					</div>
				)}
			</div>
		</Shelf>
	);
}
