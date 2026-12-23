/** What the pages of one artist, album and song share: the head, where it stands in the period, the lists, the months. */
import { type ReactNode, useEffect, useState } from "react";
import { useApp } from "../../app/state";
import { listen } from "../../shared/constants/events";
import { ART_FOUND, type ArtWant, artKey, knownArt } from "../../shared/enrichment/art";
import { monthName, monthYear, shortDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import { type PeriodId, periodLabel } from "../../shared/providers/periods";
import type { ArtistDetail } from "../../shared/providers/types";
import { lastMonthRuns, outsideData, playsIn, stepStart, trailOf } from "./artist-core";
import { stepName, textScale } from "./artist-trail";
import { SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { Bars, ChartFigure } from "./components/charts";
import { num, plays } from "./components/format";
import { Icon } from "./components/icons";
import { type Query, spotifyHref } from "./data";
import { periodInside, periodWhen } from "./period-words";
import { goBack, parseAddress, useRoute } from "./route";
import { clickedPicture, clickedTone } from "./shell/page-change";
import { itemOf, PAGES } from "./shell/routes";
import { MIN_FOR_WINNER, soleWinner } from "./winner";

/** As deep as the list pages go, so it is the same request. */
export const TOP = 50;

/** Back to where the page was opened from; opened directly, to the whole list. */
export function BackLink({ list }: { list: "artists" | "albums" | "tracks" | "genres" }) {
	const { from = `#/${list}` } = useRoute();
	const { page, params } = parseAddress(from);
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
			<span className="back-link-name">{itemOf(page, params) || PAGES[page].label}</span>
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
	const [tone] = useState(clickedTone);
	// The covers of the sample data are drawn, and a list draws some in another colour.
	const src = providerId === "demo" ? (clicked ?? image) : (image ?? clicked);
	return (
		<header className="artist-hero">
			<BackLink list={list} />
			<div className="artist-hero-row">
				<span className={`artist-portrait${list === "artists" ? "" : " is-cover"}`}>
					<Art src={src} name={name} round={list === "artists"} tone={tone} />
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

/** The period on screen: its name for brackets, and when that was. While another one loads, the list is still the old one. */
export function useShownPeriod(q: Query<unknown>): { period: string; when: string } {
	const { periodId } = useApp();
	const id = (q.old?.of as PeriodId | undefined) ?? periodId;
	return { period: periodInside(periodLabel(id)), when: periodWhen(id) };
}

type Known = Pick<ArtistDetail, "days" | "dataFrom" | "dataUntil">;

/**
 * Why something isn't in the top list of the period. Undefined while nobody knows. `whole`: a list
 * with room left holds everything that was heard, so what is missing wasn't.
 */
export function useMissing(q: Query<unknown[]>, d: Known | null | undefined, whole = true) {
	const { window: win } = useApp();
	const { period, when } = useShownPeriod(q);
	if (!q.data) return undefined;
	const outside = d && !q.old ? outsideData(d, win) : null;
	if (outside === "after") return t("Your data ends before this period ({period})", { period });
	if (outside === "before") return t("Your data starts after this period ({period})", { period });
	const inPeriod = d?.days && !q.old ? playsIn(d.days, win).count : undefined;
	return inPeriod === 0 || (whole && q.data.length < TOP && !inPeriod)
		? t("Not heard in this period ({period})", { period })
		: t("Not in your top 50 {when}.", { when });
}

/** Plays and time in the chosen period, where the source can tell and the period isn't everything anyway. */
export function useInPeriod(d: Known) {
	const { periodId, window: win } = useApp();
	const covered = periodId !== "all-time" && !outsideData(d, win);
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
	const { counts, size, running } = trail;
	if (counts.length < 2) return null;
	const names = counts.map((_, i) => stepName(trail, i));
	const peak = soleWinner(counts);
	const byYear = counts.length * size > 14;
	const starts = counts.map((_, i) => stepStart(trail, i));
	const years = starts.filter((x) => x.getMonth() === 0).length;
	const minor = starts.map((x, i) => (byYear ? years > 5 && x.getFullYear() % 2 === 1 : i % 2 === 1));
	const ticks = starts.map((x) => (x.getMonth() === 0 ? String(x.getFullYear()) : byYear ? "" : monthName(x)));
	if (byYear && !ticks[0]) {
		// The year it begins in, where it fits before the next one. As shares of the width, wide and narrow.
		const room = (from: (i: number) => boolean) =>
			ticks.findIndex((x, i) => x !== "" && from(i)) / counts.length / textScale();
		if (room(() => true) >= 0.09) {
			minor[0] = room((i) => !minor[i]) < 0.18;
			ticks[0] = String(starts[0].getFullYear());
		}
	}
	const most = Math.max(...counts);
	const summary =
		peak < 0
			? counts.reduce((a, v) => a + v, 0) >= MIN_FOR_WINNER
				? t("Several tied at {plays}", { plays: plays(most) })
				: undefined
			: size === 1
				? t("Most in {month}", { month: names[peak] })
				: t("Most in the quarter {months}", { months: names[peak] });
	const end = counts.length - 1;
	// A step without plays has no bar that could look like a drop.
	const unfinished = running && counts[end] > 0;
	const open = unfinished && d.dataUntil === undefined;
	const soFar = (text: string, isOpen: boolean) => (isOpen ? t("{plays} so far", { plays: text }) : text);
	const monthOpen = open && lastMonthRuns(d);
	return (
		<section className={`shelf${unfinished ? " has-open-end" : ""}`}>
			<ChartFigure
				level={2}
				title={size === 1 ? t("Plays per month") : t("Plays per quarter")}
				summary={summary}
				head={[t("Month"), t("Plays")]}
				rows={d.months.map((m, i) => [
					monthYear(new Date(`${m.key}-01T00:00`)),
					soFar(num(m.count), monthOpen && m.count > 0 && i === d.months.length - 1),
				])}
			>
				<Bars
					values={counts}
					labels={names}
					ticks={ticks}
					minor={minor}
					tip={(i) => `${names[i]}: ${soFar(plays(counts[i]), open && i === end)}`}
				/>
				{unfinished && (
					<p className="note chart-note">
						{d.dataUntil === undefined
							? t("{month} isn't over yet: {plays} so far.", { month: names[end], plays: plays(counts[end]) })
							: t("{month} isn't complete: your data ends on {date}.", {
									month: names[end],
									date: shortDate(d.dataUntil),
								})}
					</p>
				)}
			</ChartFigure>
		</section>
	);
}
