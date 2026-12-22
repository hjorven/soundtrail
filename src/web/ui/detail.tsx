/** What the pages of one artist, album and song share: the head, where it stands in the period, the lists, the months. */
import { type ReactNode, useEffect, useState } from "react";
import { genreTitle } from "../../app/format";
import { useApp } from "../../app/state";
import { listen } from "../../shared/constants/events";
import { ART_FOUND, type ArtWant, artKey, knownArt } from "../../shared/enrichment/art";
import { midSentence, t } from "../../shared/i18n/i18n";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import type { ArtistDetail, DayCount } from "../../shared/providers/types";
import { playsIn, stepStart, trailOf } from "./artist-core";
import { MONTH, monthOnly, stepName } from "./artist-trail";
import { SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { Bars, ChartFigure } from "./components/charts";
import { num, plays } from "./components/format";
import { Icon } from "./components/icons";
import { type Query, spotifyHref } from "./data";
import { goBack, parseAddress, useRoute } from "./route";
import { clickedPicture } from "./shell/page-change";
import { LIST_OF, PAGES } from "./shell/routes";
import { soleWinner } from "./winner";

/** As deep as the list pages go, so it is the same request. */
export const TOP = 50;

/** Back to where the page was opened from; opened directly, to the whole list. */
function BackLink({ list }: { list: "artists" | "albums" | "tracks" }) {
	const { from = `#/${list}` } = useRoute();
	const { page, params } = parseAddress(from);
	const genre = page === "artists" ? params.get("genre") : null;
	const item = LIST_OF[page] ? params.get("name") : null;
	return (
		<a
			className="back-link"
			href={from}
			onClick={(e) => {
				if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
				if (goBack()) e.preventDefault();
			}}
		>
			<Icon name="back" size={16} />
			<span className="back-link-name">{genre ? genreTitle(genre) : item || PAGES[page].label}</span>
		</a>
	);
}

/** A looked-up picture, for sources whose lists only bring one for what is in the period. */
export function useLookedUpArt({ kind, name, artist, album }: Omit<ArtWant, "rank">, on: boolean): string | undefined {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!on) return;
		let gone = false;
		const want: ArtWant = { kind, name, artist, album, rank: 0 };
		const ask = () =>
			void knownArt([want]).then(
				(found) => !gone && setUrl(found.get(artKey(want))),
				() => {},
			);
		ask();
		const stop = listen(ART_FOUND, ask);
		return () => {
			gone = true;
			stop();
		};
	}, [kind, name, artist, album, on]);
	return url;
}

/** Picture, name, the line below it and the way to Spotify. */
export function DetailHead({
	list,
	kind,
	name,
	image,
	spotify,
	children,
	credit,
}: {
	list: "artists" | "albums" | "tracks";
	kind: string;
	name: string;
	image?: string;
	/** Left out for the made-up music of the sample data. */
	spotify: { uri?: string; query: string };
	children?: ReactNode;
	credit?: ReactNode;
}) {
	const { providerId } = useApp();
	// Until the page has its own picture: the one that was clicked.
	const [clicked] = useState(clickedPicture);
	return (
		<header className="artist-hero">
			<BackLink list={list} />
			<div className="artist-hero-row">
				<span className={`artist-portrait${list === "artists" ? "" : " is-cover"}`}>
					<Art src={image ?? clicked} name={name} round={list === "artists"} />
				</span>
				<div className="artist-hero-text">
					<h1 className="page-title">
						<span className="kicker">
							{kind}
							<SrOnly>: </SrOnly>
						</span>
						<span>{name}</span>
					</h1>
					{children}
					{providerId !== "demo" && (
						<a
							className="btn-outline artist-open"
							href={spotifyHref(spotify.uri, spotify.query)}
							target="_blank"
							rel="noreferrer noopener"
						>
							{t("Open in Spotify")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
							<Icon name="external" size={16} />
						</a>
					)}
					{credit}
				</div>
			</div>
		</header>
	);
}

/** A page whose link names nothing. */
export function NothingPicked({ title, children }: { title: string; children: string }) {
	return (
		<div className="page-head">
			<div>
				<h1 className="page-title">{title}</h1>
				<p className="note">{children}</p>
			</div>
		</div>
	);
}

/** The name of the period on screen, for the middle of a sentence. While another one loads, the list is still the old one. */
export function useShownPeriod(q: Query<unknown>): string {
	const { periodId } = useApp();
	return midSentence(PERIOD_LABELS[(q.old?.of as PeriodId | undefined) ?? periodId]);
}

/**
 * Why something isn't in the top list of the period. Undefined while nobody knows. `whole`: a list
 * with room left holds everything that was heard, so what is missing wasn't.
 */
export function useMissing(
	q: Query<unknown[]>,
	d: { days?: DayCount[]; dataUntil?: number } | null | undefined,
	whole = true,
) {
	const { window: win } = useApp();
	const period = useShownPeriod(q);
	if (!q.data) return undefined;
	if (d?.dataUntil !== undefined && !q.old && d.dataUntil < win.start)
		return t("Your data ends before this period ({period})", { period });
	const inPeriod = d?.days && !q.old ? playsIn(d.days, win).count : undefined;
	return inPeriod === 0 || (whole && q.data.length < TOP && !inPeriod)
		? t("Not heard in this period ({period})", { period })
		: t("Not in your top 50 for {period}.", { period });
}

/** Plays and time in the chosen period, where the source can tell and the period isn't everything anyway. */
export function useInPeriod(d: { days?: DayCount[]; dataUntil?: number }) {
	const { periodId, window: win } = useApp();
	// An older export says nothing about a period after its end.
	const covered = periodId !== "all-time" && (d.dataUntil === undefined || d.dataUntil >= win.start);
	return covered && d.days ? playsIn(d.days, win) : undefined;
}

export interface Item {
	key: string;
	name: string;
	/** Its own page in the app. */
	href: string;
	count?: number;
	image?: string;
}

/** Songs or albums in order. */
export function Ranking({ items, covers }: { items: Item[]; covers?: boolean }) {
	return (
		<ol className="artist-tracks">
			{items.map((x) => (
				<li key={x.key}>
					{covers && <Art src={x.image} name={x.name} />}
					<a className="artist-track-name row-link" href={x.href} data-fly={covers ? "" : undefined}>
						{x.name}
					</a>
					{x.count !== undefined && <span className="muted small">{plays(x.count)}</span>}
				</li>
			))}
		</ol>
	);
}

/** Plays per month, in quarters once the history is long. Nothing for a single month: the tiles say it all. */
export function MonthChart({ d }: { d: Pick<ArtistDetail, "months" | "dataUntil"> }) {
	const trail = trailOf(d);
	const { counts, size } = trail;
	if (counts.length < 2) return null;
	const names = counts.map((_, i) => stepName(trail, i));
	const peak = soleWinner(counts);
	const byYear = counts.length * size > 14;
	const starts = counts.map((_, i) => stepStart(trail, i));
	const years = starts.filter((x) => x.getMonth() === 0).length;
	const ticks = starts.map((x) => (x.getMonth() === 0 ? String(x.getFullYear()) : byYear ? "" : monthOnly(x)));
	const summary =
		peak < 0
			? undefined
			: size === 1
				? t("Most in {month}", { month: names[peak] })
				: t("Most in the quarter {months}", { months: names[peak] });
	return (
		<section className="shelf">
			<ChartFigure
				level={2}
				title={size === 1 ? t("Plays per month") : t("Plays per quarter")}
				summary={summary}
				head={[t("Month"), t("Plays")]}
				rows={d.months.map((m) => [MONTH.format(new Date(`${m.key}-01T00:00`)), num(m.count)])}
			>
				<Bars
					values={counts}
					labels={names}
					ticks={ticks}
					minor={starts.map((x, i) => (byYear ? years > 5 && x.getFullYear() % 2 === 1 : i % 2 === 1))}
					tip={(i) => `${names[i]}: ${plays(counts[i])}`}
				/>
			</ChartFigure>
		</section>
	);
}
