/** Artwork, cards, ranked rows and genre tiles. */
import { useState } from "react";
import { formatShare } from "../../../app/format";
import { useApp } from "../../../app/state";
import { t, tn } from "../../../shared/i18n/i18n";
import type { TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import type { Tone } from "../../brand";
import { itemKey, spotifyHref, toneOf } from "../data";
import { NEW_TAB, SrOnly } from "./basics";
import { duration, num, plays, shortDuration } from "./format";
import { Icon } from "./icons";

/** Cover or portrait. A missing or broken image falls back to a solid tone tile with the initial. */
export function Art({ src, name, round, tone }: { src?: string; name: string; round?: boolean; tone?: Tone }) {
	// Remembers which picture failed, so the next item's picture still gets its chance.
	const [brokenSrc, setBrokenSrc] = useState<string>();
	const cls = `art${round ? " is-round" : ""}`;
	if (src && src !== brokenSrc)
		return (
			<img
				className={cls}
				src={src}
				alt=""
				loading="lazy"
				referrerPolicy="no-referrer"
				onError={() => setBrokenSrc(src)}
			/>
		);
	const c = tone ?? toneOf(name);
	return (
		<span className={`${cls} is-empty`} style={{ background: c.bg, color: c.ink }} aria-hidden="true">
			{name.trim().charAt(0).toUpperCase()}
		</span>
	);
}

/** Corner marker on cards: "opens elsewhere", instead of a play button the app can't honour. */
function OpenBadge() {
	return (
		<span className="open-badge" aria-hidden="true">
			<Icon name="external" size={18} />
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
export function useMeasure(): (x: { count?: number; durationMs?: number }) => string | null {
	const { rank } = useApp();
	return (x) =>
		rank === "minutes" && x.durationMs !== undefined
			? duration(x.durationMs)
			: x.count !== undefined
				? plays(x.count)
				: null;
}

export function ArtistCard({ a, tone, move }: { a: TopArtist; tone?: Tone; move?: Move }) {
	const measure = useMeasure();
	const sub = [measure(a), a.genres?.slice(0, 2).join(", ")].filter(Boolean).join(" · ");
	return (
		<li className="card" data-key={itemKey(a)}>
			<span className="card-art">
				<Art src={a.image} name={a.name} round tone={tone} />
				<MoveMark move={move} />
			</span>
			<span className="card-title">
				<span className="card-rank" aria-hidden="true">
					{a.rank}
				</span>
				<a className="card-link" href={`#/artist?name=${encodeURIComponent(a.name)}`} onClick={nameArtForFlight}>
					{a.name}
				</a>
			</span>
			{sub && <span className="card-sub">{sub}</span>}
		</li>
	);
}

/**
 * The portrait flies from the card to the artist page (View Transitions):
 * only the clicked card gets the shared name, and only for a plain click,
 * so a link opened in a new tab leaves no name behind.
 */
let flying: HTMLElement | null = null;
function nameArtForFlight(e: React.MouseEvent<HTMLAnchorElement>): void {
	if (flying) flying.style.viewTransitionName = "";
	flying = null;
	if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
	const art = e.currentTarget.closest(".card")?.querySelector<HTMLElement>(".card-art");
	if (!art) return;
	art.style.viewTransitionName = "artist-art";
	flying = art;
}

/**
 * Very long titles lose their middle, not their end: albums of one artist
 * differ at the end ("… Album 2"), which a plain "…" at the end would hide.
 */
export function midTrim(full: string, max = 44): string {
	// A short last word ("Album 2", "Vol. 2") never sits alone on its own line.
	const name = full.replace(/ (\S{1,3})$/, "\u00a0$1");
	if (name.length <= max) return name;
	const tail = name.slice(-14).replace(/^\S*\s/, "");
	return `${name.slice(0, max - tail.length - 2).trimEnd()} … ${tail}`;
}

export function AlbumCard({ a, tone }: { a: TopAlbum; tone?: Tone }) {
	const measure = useMeasure();
	return (
		<li className="card">
			<span className="card-art">
				<Art src={a.image} name={a.name} tone={tone} />
				<OpenBadge />
			</span>
			<span className="card-title">
				<span className="card-rank" aria-hidden="true">
					{a.rank}
				</span>
				<a
					className="card-link"
					href={spotifyHref(a.uri, `${a.name} ${a.artistName}`)}
					target="_blank"
					rel="noreferrer noopener"
					title={a.name}
				>
					{a.name.length <= 44 ? (
						midTrim(a.name)
					) : (
						<>
							<span aria-hidden="true">{midTrim(a.name)}</span>
							<SrOnly>{a.name}</SrOnly>
						</>
					)}
					<SrOnly>{NEW_TAB}</SrOnly>
				</a>
			</span>
			{/* The artist gives way first, so the count is never the part that is cut. */}
			<span className="card-sub is-split">
				<span className="card-sub-name">{a.artistName}</span>
				{measure(a) && <span className="card-sub-count">{` · ${measure(a)}`}</span>}
			</span>
		</li>
	);
}

export interface Columns {
	album: boolean;
	plays: boolean;
	time: boolean;
}

function gridFor(c: Columns): string {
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

/**
 * Rank list row inside an ordered list. The bar under the title shows the
 * distance to #1 in the measure the list is ranked by. Each number carries
 * its unit for screen readers, since the column header is visual only.
 */
/** Rank movement against the period before: positive = climbed. */
export type Move = number | "new" | undefined;

function MoveMark({ move }: { move: Move }) {
	if (move === undefined || move === 0) return null;
	if (move === "new")
		return (
			<span className="move is-new" title={t("Not in this list in the period before")}>
				{t("New")}
				<SrOnly>{t(" in this list, not in the period before")}</SrOnly>
			</span>
		);
	return (
		<span className={`move ${move > 0 ? "is-up" : "is-down"}`}>
			{move > 0 ? "↑" : "↓"}
			{Math.abs(move)}
			<SrOnly>
				{" "}
				{move > 0 ? tn(Math.abs(move), "place up", "places up") : tn(Math.abs(move), "place down", "places down")}
			</SrOnly>
		</span>
	);
}

export function TrackRow({
	t: track,
	cols,
	share,
	tone,
	move,
}: {
	t: TopTrack;
	cols: Columns;
	share: number;
	tone?: Tone;
	move?: Move;
}) {
	return (
		<li className="row" style={{ gridTemplateColumns: gridFor(cols) }} data-key={itemKey(track)}>
			<span className="row-rank">
				<span aria-hidden="true">{track.rank}</span>
				<MoveMark move={move} />
			</span>
			<Art src={track.image} name={track.name} tone={tone} />
			<span className="row-main">
				<a
					className="row-title row-link"
					href={spotifyHref(track.uri, `${track.name} ${track.artistName}`)}
					target="_blank"
					rel="noreferrer noopener"
				>
					{track.name}
					<SrOnly>{NEW_TAB}</SrOnly>
				</a>
				<span className="row-sub">{track.artistName}</span>
				<span className={`row-bar${track.rank === 1 ? " is-top" : ""}`} aria-hidden="true">
					<span
						style={{ width: `${Math.max(2, share * 100)}%`, "--i": Math.min(track.rank, 12) } as React.CSSProperties}
					/>
				</span>
			</span>
			{cols.album && (
				<span className="row-cell is-text">
					<SrOnly>{t("Album: ")}</SrOnly>
					{track.albumName ?? ""}
				</span>
			)}
			{cols.plays && (
				<span className="row-cell">
					{track.count !== undefined && (
						<>
							{num(track.count)}
							<SrOnly>{t(" plays")}</SrOnly>
						</>
					)}
				</span>
			)}
			{cols.time && (
				<span className="row-cell is-time">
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
		<div className="row is-head" style={{ gridTemplateColumns: gridFor(cols) }} aria-hidden="true">
			<span className="row-rank">#</span>
			<span />
			<span>{t("Title")}</span>
			{cols.album && <span className="row-cell is-text">{t("Album")}</span>}
			{cols.plays && <span className="row-cell">{t("Plays")}</span>}
			{cols.time && <span className="row-cell is-time">{t("Listened")}</span>}
		</div>
	);
}

/** Genre tile: a link that lists the artists tagged with this genre. */
export function GenreTile({ g, tone, byTime }: { g: TopGenre; tone: Tone; byTime?: boolean }) {
	return (
		<li>
			<a
				className="genre-tile"
				href={`#/artists?genre=${encodeURIComponent(g.name)}`}
				style={{ background: tone.bg, color: tone.ink }}
			>
				<span className="genre-name">{g.name}</span>
				<span className="genre-share">
					{formatShare(g.share)}
					<SrOnly>{byTime ? t(" of listening time. Show its artists") : t(" of plays. Show its artists")}</SrOnly>
				</span>
			</a>
		</li>
	);
}
