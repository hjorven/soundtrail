/** Artwork, cards, ranked rows and genre tiles. */
import { useLayoutEffect, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../../app/format";
import { useApp } from "../../../app/state";
import { forgetArt } from "../../../shared/enrichment/art";
import { mainArtist } from "../../../shared/enrichment/art-match";
import { t, tn } from "../../../shared/i18n/i18n";
import { hash } from "../../../shared/providers/demo/demo-art";
import type { TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import type { Tone } from "../../brand";
import { itemKey, toneOf, usePeriodBefore, useSupports } from "../data";
import { SrOnly } from "./basics";
import { duration, num, plays, shortDuration } from "./format";
import { useHasArtists } from "./genre-artists";
import { initial } from "./initial";
import { softName, softTitle } from "./soft-name";

/**
 * Stands in for a picture: the logo's trail in one solid colour, its ring around the initial. An
 * artist's trail comes from below, an album's or song's from the left at a height fixed by its
 * name; one direction each, so a row of them reads as one set.
 */
function TrailMark({ name, round }: { name: string; round?: boolean }) {
	const cx = round ? 50 : 65;
	const cy = round ? 42 : 36 + (hash(name) % 5) * 7;
	return (
		<svg viewBox="0 0 100 100" aria-hidden="true">
			{(round ? [94, 85, 76] : [8, 17, 26]).map((at) => (
				<circle key={at} cx={round ? cx : at} cy={round ? at : cy} r="2.8" fill="currentColor" />
			))}
			<circle cx={cx} cy={cy} r="26" fill="none" stroke="currentColor" strokeWidth="4.5" />
			<text x={cx} y={cy} dy="0.36em" textAnchor="middle" fill="currentColor">
				{initial(name)}
			</text>
		</svg>
	);
}

/**
 * Cover or portrait. A missing or broken picture falls back to a solid tile with a trail and the
 * initial. A picture that comes in later slides up over that tile, once.
 */
export function Art({ src, name, round, tone }: { src?: string; name: string; round?: boolean; tone?: Tone }) {
	// Remembers which picture failed, so the next item's picture still gets its chance.
	const [brokenSrc, setBrokenSrc] = useState<string>();
	const [loadedSrc, setLoadedSrc] = useState<string>();
	const hadTile = useRef(false);
	const cls = `art${round ? " is-round" : ""}`;
	const picture = src && src !== brokenSrc ? src : undefined;
	if (!picture) hadTile.current = true;
	const img = picture && {
		src: picture,
		loading: "lazy" as const,
		referrerPolicy: "no-referrer" as const,
		onError: () => {
			setBrokenSrc(picture);
			// A looked-up address that is gone is searched again; any other is left alone.
			void forgetArt(picture).catch(() => {});
		},
	};
	if (img && !hadTile.current) return <img className={cls} alt="" {...img} />;
	const c = tone ?? toneOf(name);
	return (
		<span className={`${cls} is-empty`} style={{ background: c.bg, color: c.ink }} aria-hidden="true">
			<TrailMark name={name} round={round} />
			{img && (
				<img
					alt=""
					className={`art-cover${loadedSrc === picture ? " is-in" : ""}`}
					{...img}
					onLoad={() => setLoadedSrc(picture)}
				/>
			)}
		</span>
	);
}

/**
 * Cards: the title is the link and stretches over the card (Inclusive
 * Components "cards"), so a screen reader hears the name, not every word on
 * the card as one long link, and the rest of the card is read as text.
 */
/**
 * What a card says under its name: the measure the list is ranked by, so the
 * order reads right ("Rank by time" shows time, not plays that seem out of order).
 */
export function useMeasure(shown?: RankMode): (x: { count?: number; durationMs?: number }) => string | null {
	const { rank: selected } = useApp();
	// While a new order loads, the list on screen is still in the old one (`shown`).
	const rank = shown ?? selected;
	return (x) =>
		rank === "minutes" && x.durationMs !== undefined
			? duration(x.durationMs)
			: x.count !== undefined
				? plays(x.count)
				: null;
}

/** Links into the app. With `data-fly` on such a link the picture beside it flies into the page (shell/page-change.ts). */
const withId = (id: string | undefined) => (id ? `&id=${encodeURIComponent(id)}` : "");
/** `id` is the one of the list's entry: the name alone can also be another artist's or album's. */
export const artistHref = (name: string, id?: string): string =>
	`#/artist?name=${encodeURIComponent(name)}${withId(id)}`;
export const genreHref = (name: string): string => `#/genre?name=${encodeURIComponent(name)}`;
export const trackHref = (x: { name: string; artistName: string }): string =>
	`#/track?name=${encodeURIComponent(x.name)}&artist=${encodeURIComponent(x.artistName)}`;
export const albumHref = (name: string, artistName: string, id?: string): string =>
	`#/album?name=${encodeURIComponent(name)}&artist=${encodeURIComponent(artistName)}${withId(id)}`;

/**
 * The artist a song's or album's credit leads to. An export names one artist; elsewhere guests can
 * be part of the credit. stats.fm joins several with a comma, which can also be part of one name.
 */
export function useCredited(credit: string): string | undefined {
	const { providerId } = useApp();
	if (providerId === "local" || providerId === "demo") return credit.trim() || undefined;
	if (providerId === "statsfm" && credit.includes(", ")) return undefined;
	return mainArtist(credit) || undefined;
}

/** The artist under a title. A link of its own, above the one that covers the whole card or row. */
export function ArtistName({ of: name, id, className = "row-sub" }: { of: string; id?: string; className?: string }) {
	const artist = useCredited(name);
	return artist ? (
		<a className={`${className} name-link`} href={artistHref(artist, id)} title={name}>
			{name}
		</a>
	) : (
		<span className={className} title={name}>
			{name}
		</span>
	);
}

export function ArtistCard({
	a,
	tone,
	move,
	most,
	rank,
	share,
}: {
	a: TopArtist;
	tone?: Tone;
	move?: Move;
	/** The biggest climb of the list: the one mark in Mint. */
	most?: boolean;
	/** The order the list on screen is in. */
	rank?: RankMode;
	/** 0..1 of the first artist's plays or time; without it there is no bar. */
	share?: number;
}) {
	const measure = useMeasure(rank)(a);
	// A short genre stays on one line.
	const whole = (g: string) => (g.length <= 16 ? g.replaceAll(" ", "\u00a0") : g);
	const genres = a.genres?.slice(0, 2).map(genreTitle).map(whole).join(", ");
	const name = softName(a.name);
	return (
		<li className="card" data-key={itemKey(a)}>
			<span className="card-art">
				<Art src={a.image} name={a.name} round tone={tone} />
				<MoveMark move={move} most={most} />
			</span>
			<span className="card-title">
				<span className="card-rank" aria-hidden="true">
					{a.rank}
				</span>
				<a
					className="card-link"
					href={artistHref(a.name, a.id)}
					data-fly=""
					// Spoken without the places where it may break.
					aria-label={name === a.name ? undefined : a.name}
				>
					{name}
				</a>
			</span>
			{(measure || genres) && (
				<span className="card-sub">
					{measure}
					{measure && genres ? <span className="card-genres">{` · ${genres}`}</span> : genres}
				</span>
			)}
			{share !== undefined && <RowBar share={share} rank={a.rank} plain />}
		</li>
	);
}

/**
 * On a shelf, very long titles lose their middle, not their end: albums of one artist
 * differ at the end ("… Album 2"), which a plain "…" at the end would hide. Cut between words.
 */
export function midTrim(full: string, max = 44): string {
	// A short last word ("Album 2", "Vol. 2") never sits alone on its own line.
	const name = full.replace(/ (\S{1,3})$/, "\u00a0$1");
	const chars = [...name];
	if (chars.length <= max) return name;
	const tail = chars
		.slice(-14)
		.join("")
		.replace(/^\S*\s/, "");
	const room = max - [...tail].length - 2;
	const head = chars.slice(0, room).join("");
	// Back to the last whole word, unless one long word would take most of the head with it.
	const words = /\s/.test(chars[room]) ? head : head.replace(/\s+\S*$/, "");
	return `${(words.length > room / 2 ? words : head).trimEnd()} … ${tail}`;
}

export function AlbumCard({
	a,
	tone,
	move,
	rank,
	whole,
}: {
	a: TopAlbum;
	tone?: Tone;
	move?: Move;
	/** The order the list on screen is in. */
	rank?: RankMode;
	/** Show the title in full, however long. */
	whole?: boolean;
}) {
	const measure = useMeasure(rank)(a);
	const shown = whole ? a.name : midTrim(a.name);
	const cut = shown.includes(" … ") && shown !== a.name;
	const title = softTitle(shown);
	return (
		<li className="card" data-key={itemKey(a)}>
			<span className="card-art">
				<Art src={a.image} name={a.name} tone={tone} />
				<MoveMark move={move} />
			</span>
			<span className="card-title">
				<span className="card-rank" aria-hidden="true">
					{a.rank}
				</span>
				<a
					className="card-link"
					href={albumHref(a.name, a.artistName, a.id)}
					data-fly=""
					title={a.name}
					// Spoken without the places where it may break.
					aria-label={!cut && title.includes("\u00ad") ? a.name : undefined}
				>
					{cut ? (
						<>
							<span aria-hidden="true">{title}</span>
							<SrOnly>{a.name}</SrOnly>
						</>
					) : (
						title
					)}
				</a>
			</span>
			{/* The artist gives way first, so the count is never the part that is cut. In large print the count goes below. */}
			<span className="card-sub is-split">
				{a.artistName.trim() && <ArtistName of={a.artistName} className="card-sub-name" />}
				{measure && (
					<span className="card-sub-count">
						<span className="card-sub-dot">{" · "}</span>
						{measure}
					</span>
				)}
			</span>
		</li>
	);
}

export interface Columns {
	album: boolean;
	plays: boolean;
	time: boolean;
	/** The column the list is ranked by. Phones show only this one. */
	by?: "plays" | "time";
}

const cellClass = (c: Columns, col: "plays" | "time") =>
	`row-cell${col === "time" ? " is-time" : ""}${c.by === col ? " is-measure" : ""}`;

/** As variables: the stylesheet picks by the room the page has (styles/rows.css). */
function gridFor(c: Columns): React.CSSProperties {
	const small = { ...c, album: false };
	const one = { ...small, plays: c.plays && c.by !== "time", time: c.time && c.by === "time" };
	return {
		"--cols": columns(c),
		"--cols-small": columns(small),
		"--cols-one": columns(one),
	} as React.CSSProperties;
}

function columns(c: Columns): string {
	return [
		"2rem",
		"40px",
		"minmax(0, 4fr)",
		c.album ? "minmax(0, 3fr)" : null,
		c.plays ? "4.5rem" : null,
		c.time ? "5rem" : null,
	]
		.filter(Boolean)
		.join(" ");
}

const reducedMotion = "(prefers-reduced-motion: reduce)";

/**
 * The bar under a title. When its value changes (plays or time, another period) it glides there
 * from the old length. From script, because a row that moves in the list restarts CSS transitions.
 */
function RowBar({
	share,
	rank,
	plain,
}: {
	share: number;
	rank: number;
	/** No Mint for the first one: the list marks something else with it, or the second is as high. */
	plain?: boolean;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const width = Math.max(2, share * 100);
	const last = useRef(width);
	const glide = useRef<{ from: number; to: number; run: Animation }>();
	useLayoutEffect(() => {
		const el = ref.current;
		let from = last.current;
		last.current = width;
		if (!el || from === width) return;
		const now = glide.current;
		if (now?.run.playState === "running") {
			// Caught in the middle: go on from the length that is seen.
			from = now.from + (now.to - now.from) * (now.run.effect?.getComputedTiming().progress ?? 1);
			now.run.cancel();
		}
		glide.current = undefined;
		if (document.documentElement.dataset.motion !== "on" || matchMedia(reducedMotion).matches) return;
		if (typeof el.animate !== "function") return;
		// --time-short and --ease-glide (styles/numbers-roll.css).
		const run = el.animate([{ width: `${from}%` }, { width: `${width}%` }], {
			duration: 360,
			easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
		});
		glide.current = { from, to: width, run };
	}, [width]);
	return (
		<span className={`row-bar${rank === 1 && !plain ? " is-top" : ""}`} aria-hidden="true">
			<span ref={ref} style={{ width: `${width}%`, "--i": Math.min(rank, 12) } as React.CSSProperties} />
		</span>
	);
}

/**
 * Rank list row inside an ordered list. The bar under the title shows the
 * distance to #1 in the measure the list is ranked by. Each number carries
 * its unit for screen readers, since the column header is visual only.
 */
/** Whether the first of a list, best first, shares its place. Without numbers only the order is known. */
export const tiedForFirst = (values: readonly number[]): boolean => values[0] > 0 && values[0] === values[1];

/** Rank movement against the period before: positive = climbed. */
export type Move = number | "new" | undefined;

/** The column of ranks in a list of songs has room for three digits. */
const MOVE_MAX = 999;

function NewMark() {
	const before = usePeriodBefore();
	return (
		<span className="move is-new" title={t("Not in this list {before}", { before })}>
			{t("New")}
			<SrOnly>{t(" in this list, not {before}", { before })}</SrOnly>
		</span>
	);
}

function MoveMark({ move, most, narrow }: { move: Move; most?: boolean; narrow?: boolean }) {
	if (move === undefined || move === 0) return null;
	if (move === "new") return <NewMark />;
	const by = Math.abs(move);
	const words = move > 0 ? tn(by, "place up", "places up") : tn(by, "place down", "places down");
	const long = narrow && by > MOVE_MAX;
	return (
		<span
			className={`move ${move > 0 ? "is-up" : "is-down"}${most ? " is-most" : ""}`}
			title={long ? `${num(by)} ${words}` : undefined}
		>
			{move > 0 ? "↑" : "↓"}
			{long ? <span aria-hidden="true">{`${MOVE_MAX}+`}</span> : num(by)}
			<SrOnly>{long ? `${num(by)} ${words}` : ` ${words}`}</SrOnly>
		</span>
	);
}

export function TrackRow({
	t: track,
	cols,
	share,
	tone,
	move,
	sayRank,
	tied,
}: {
	t: TopTrack;
	cols: Columns;
	share: number;
	tone?: Tone;
	move?: Move;
	/** Where rows are left out, the place in the list isn't the rank: screen readers hear it too. */
	sayRank?: boolean;
	/** Two songs share the first place: none of them gets the Mint bar. */
	tied?: boolean;
}) {
	const albums = useSupports("topAlbums");
	const artist = useCredited(track.artistName) ?? track.artistName;
	return (
		<li className="row" style={gridFor(cols)} data-key={itemKey(track)}>
			<span className="row-rank">
				<span aria-hidden="true">{track.rank}</span>
				{sayRank && <SrOnly>{`${t("Rank {n}", { n: track.rank })} `}</SrOnly>}
				<MoveMark move={move} narrow />
			</span>
			<Art src={track.image} name={track.name} tone={tone} />
			<span className="row-main">
				<a className="row-title row-link" href={trackHref(track)} data-fly="" title={track.name}>
					{track.name}
				</a>
				<ArtistName of={track.artistName} id={track.artistId} />
				<RowBar share={share} rank={track.rank} plain={tied} />
			</span>
			{cols.album && (
				<span className="row-cell is-text" title={track.albumName}>
					<SrOnly>{t("Album: ")}</SrOnly>
					{track.albumName && albums ? (
						<a className="name-link" href={albumHref(track.albumName, artist, track.albumId)}>
							{track.albumName}
						</a>
					) : (
						track.albumName
					)}
				</span>
			)}
			{cols.plays && (
				<span className={cellClass(cols, "plays")}>
					{track.count !== undefined && (
						<>
							{num(track.count)}
							<SrOnly>{tn(track.count, " play", " plays")}</SrOnly>
						</>
					)}
				</span>
			)}
			{cols.time && (
				<span className={cellClass(cols, "time")}>
					{track.durationMs ? (
						<>
							<SrOnly>{t("listened ")}</SrOnly>
							{shortDuration(track.durationMs)}
						</>
					) : null}
				</span>
			)}
		</li>
	);
}

export function RowHeader({ cols }: { cols: Columns }) {
	return (
		<div className="row is-head" style={gridFor(cols)} aria-hidden="true">
			<span className="row-rank">#</span>
			<span />
			<span>{t("Title")}</span>
			{cols.album && <span className="row-cell is-text">{t("Album")}</span>}
			{cols.plays && <span className={cellClass(cols, "plays")}>{t("Plays")}</span>}
			{cols.time && <span className={cellClass(cols, "time")}>{t("Listened")}</span>}
		</div>
	);
}

/** Genre tile: a link to the genre's page, where there are artists to show on it. */
export function GenreTile({ g, tone, byTime }: { g: TopGenre; tone: Tone; byTime?: boolean }) {
	const linked = useHasArtists(g.name);
	const style = { background: tone.bg, color: tone.ink };
	/** Without one only the order is known: the tile shows its rank. */
	const share = g.share === undefined ? undefined : formatShare(g.share);
	const ofWhat = linked
		? byTime
			? t(" of listening time. Show its songs and artists")
			: t(" of plays. Show its songs and artists")
		: byTime
			? t(" of listening time")
			: t(" of plays");
	const content = (
		<>
			<span className="genre-name">{genreTitle(g.name)}</span>
			<span className={`genre-share${share && share.length > 5 ? " is-long" : ""}`}>
				{share ?? <span aria-hidden="true">{g.rank}</span>}
				<SrOnly>
					{share ? ofWhat : `${t("Rank {n}", { n: g.rank })}${linked ? `. ${t("Show its songs and artists")}` : ""}`}
				</SrOnly>
			</span>
		</>
	);
	return (
		<li>
			{linked ? (
				<a className="genre-tile" href={genreHref(g.name)} style={style}>
					{content}
				</a>
			) : (
				<div className="genre-tile" style={style}>
					{content}
				</div>
			)}
		</li>
	);
}
