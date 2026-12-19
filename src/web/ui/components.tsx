/**
 * Building blocks. Visual rules come from the brand book; interaction rules
 * follow established patterns (WAI-ARIA APG, GOV.UK, Material 3, Apple HIG).
 * Comments say which, where it isn't obvious.
 */
import { Component, type CSSProperties, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { formatDelta, formatHour, formatShare } from "../../app/format";
import { useApp } from "../../app/state";
import { LANG, LOCALE, t, tn } from "../../shared/i18n/i18n";
import type { TopAlbum, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { errorText, itemKey, type Query, spotifyHref, toneOf, useReportBusy } from "./data";
import { Enter } from "./fx";
import { pluck } from "./sound";

// Numbers follow the UI language, not the browser locale, so "1,660" never mixes with German text or "1.660" with English.
const nf = new Intl.NumberFormat(LOCALE);
export const num = (n: number) => nf.format(Math.round(n));

/** "45 min", "3 hr 12 min", "2 days 4 hr": the largest two units, like a person would say it. */
export function duration(ms: number): string {
	const min = Math.round(ms / 60_000);
	if (min < 60) return t("{m} min", { m: min });
	const h = Math.floor(min / 60);
	if (h < 48) return min % 60 ? t("{h} hr {m} min", { h, m: min % 60 }) : t("{h} hr", { h });
	const d = Math.floor(h / 24);
	return h % 24 ? t("{d} days {h} hr", { d: num(d), h: h % 24 }) : tn(d, "{n} day", "{n} days", num(d));
}

/** Table cells need one short unit so the column stays narrow: "45 min", "12.8 hr". */
export function shortDuration(ms: number): string {
	const min = ms / 60_000;
	if (min < 60) return t("{m} min", { m: Math.round(min) });
	// One decimal under ten hours, and none when it is zero: "2.3 hr", "2 hr", "14 hr".
	const one = Math.round(min / 6) / 10 < 10;
	return t("{h} hr", {
		h: (min / 60).toLocaleString(LOCALE, { maximumFractionDigits: one ? 1 : 0 }),
	});
}

// Long form: the short English one writes "hr." while every other duration here says "hr".
const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto", style: "long" });

export function ago(time: number): string {
	// A play stamped ahead of this device's clock still happened: never "in 14 min".
	const s = Math.min(0, Math.round((time - Date.now()) / 1000));
	const abs = Math.abs(s);
	if (abs < 60) return t("just now");
	if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
	if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
	if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
	return new Date(time).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

export { formatDelta, formatHour };

/**
 * Button label while it works: three dots that step along like the trail,
 * then the word. Says the action is running, not how far it is.
 */
export function Busy({ text }: { text: string }) {
	return (
		<span className="busy">
			<span className="busy-dots" aria-hidden="true">
				<i />
				<i />
				<i />
			</span>
			{text}
		</span>
	);
}

/**
 * Indeterminate progress bar: for waits with no known length (reading a big
 * export). A Mint segment travels along a grey track; without motion it's a
 * static striped track plus the label.
 */
export function Progress({ label }: { label: string }) {
	return (
		<div className="progress-wrap">
			<div className="progress" role="progressbar" aria-label={label}>
				<span />
			</div>
			<span className="muted small">{label}</span>
		</div>
	);
}

/** Text only screen readers hear (link purpose, units, "opens in a new tab"). */
export function SrOnly({ children }: { children: ReactNode }) {
	return <span className="sr-only">{children}</span>;
}

/** Every link to Spotify opens a new tab; WCAG G201 asks to say so in advance. */
export const NEW_TAB = t(" (opens Spotify in a new tab)");

/**
 * The mark: an S-shaped trail. Dotted = history, solid = now, ring = you are
 * here. Under 24 px the ring becomes a solid dot (brand book, Logo).
 * Brand book 02: Mint mark on dark surfaces; Night mark with a Mint trail on
 * light surfaces and on Mint. The 13/48 corner radius and Figtree ExtraBold
 * wordmark (lowercase, −4.5% tracking) are set in the SVG and the stylesheet.
 * The art is nudged (-1, -1.75) in the 48 grid so its ink is centred in the square.
 */
type MarkTone = "onDark" | "onLight";
export function Logo({ size = 32, tone = "onDark" }: { size?: number; tone?: MarkTone }) {
	const small = size < 24;
	const colour =
		tone === "onDark" ? undefined : ({ "--mark-bg": "var(--bg)", "--mark-fg": "var(--accent)" } as CSSProperties);
	return (
		<svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={colour}>
			<rect width="48" height="48" rx="13" fill="var(--mark-bg, var(--accent))" />
			<g
				transform="translate(1 -1.75)"
				fill="none"
				stroke="var(--mark-fg, var(--bg))"
				strokeWidth={small ? 4.8 : 4.4}
				strokeLinecap="round"
			>
				<path d="M34 12.5H21.5a6 6 0 0 0 0 12" strokeDasharray={small ? "0.01 7" : "0.01 6.6"} />
				<path d="M21.5 24.5h5a6 6 0 0 1 0 12H17" />
				<circle cx="15" cy="36.5" r="5" fill="var(--mark-fg, var(--bg))" stroke="none" />
				{!small && <circle cx="15" cy="36.5" r="1.8" fill="var(--mark-bg, var(--accent))" stroke="none" />}
			</g>
		</svg>
	);
}

export function Lockup({ size = 32, tone = "onDark" }: { size?: number; tone?: MarkTone }) {
	return (
		<span className="lockup">
			<Logo size={size} tone={tone} />
			<span className="wordmark">soundtrail</span>
			{/* Says up front that this is a beta, wherever the logo appears. */}
			<span className="beta-tag">Beta</span>
		</span>
	);
}

/**
 * One icon set: 24 px grid, drawn inside 3–21, 2 px stroke, round caps and
 * joins. Outline by default; the current page uses the filled variant of the
 * same shape plus an indicator behind it (Material 3 navigation, Apple tab
 * bars), so state never rests on colour alone.
 */
const ICONS = {
	home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z",
	tracks: "M9 18V5l12-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
	artists: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0Z",
	albums: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
	genres:
		"M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z",
	rhythm: "M4 21V12M9.3 21V4M14.7 21v-7M20 21V8",
	history: "M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2",
	// Sources: a plug. A three-line icon would read as a menu.
	sources: "M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0ZM12 17v5",
	// Three dots drawn as rings of the same stroke, so they weigh what the other icons weigh.
	more: "M5 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM17 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z",
	// Opens on open.spotify.com in a new tab: the arrow points up and out of the page.
	external: "M14 3h7v7M21 3l-9 9M19 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6",
	plus: "M12 5v14M5 12h14",
	close: "M6 6l12 12M18 6 6 18",
	// Forward and back: chevrons point the way the link goes (reading direction = forward).
	chevron: "M9 5l7 7-7 7",
	// Down: for cues about content below, not another page.
	chevronDown: "M5 9l7 7 7-7",
	back: "M15 5l-7 7 7 7",
	check: "M5 12.5l4.5 4.5L19 7.5",
	// Share: an arrow leaving a tray, the common "send this somewhere" sign.
	share: "M12 15V3M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
	table: "M3 5h18v14H3ZM3 10h18M3 15h18M9 5v14",
	// Compare: two rings that overlap, like the page's showpiece.
	compare: "M3 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0ZM9 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0Z",
	// Your year: the logo's trail, ending in a ring.
	year: "M20 4h-9a4 4 0 0 0 0 8h3a4 4 0 0 1 0 8H9M4.5 20a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z",
	// Data trail: an eye, for what someone else sees of you.
	datatrail: "M3 12c2.4-4 5.4-6 9-6s6.6 2 9 6c-2.4 4-5.4 6-9 6s-6.6-2-9-6ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
	// Settings: two sliders with their knobs; a gear's teeth get lost at 22 px.
	settings: "M3 7h9M18 7h3M3 17h3M12 17h9M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
} as const;

export type IconName = keyof typeof ICONS;

/** Icons whose filled variant would hide their own detail (clock hands, lines) stay outline. */
const NO_FILL = new Set<IconName>([
	"compare",
	"year",
	"history",
	"rhythm",
	"external",
	"plus",
	"close",
	"chevron",
	"chevronDown",
	"back",
	"check",
	"table",
	"share",
]);

export function Icon({ name, size = 22, filled }: { name: IconName; size?: number; filled?: boolean }) {
	const fill = filled && !NO_FILL.has(name);
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="icon">
			<path
				d={ICONS[name]}
				fill={fill ? "currentColor" : "none"}
				fillRule="evenodd"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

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

/**
 * Section with a title. "Show all" only appears when there is more to see
 * (the list filled its limit); its accessible name says what "all" is.
 */
export function Shelf({
	title,
	more,
	aside,
	children,
}: {
	title: string;
	more?: string;
	aside?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="shelf" aria-label={title}>
			<div className="shelf-head">
				<h2>{title}</h2>
				<div className="shelf-aside">
					{aside}
					{more && (
						<a className="shelf-more" href={more}>
							{t("Show all")}
							{/* "Show all tracks"; German keeps the noun as it is: "Alle zeigen: Songs". */}
							<SrOnly>{LANG === "de" ? `: ${title}` : ` ${title.toLowerCase()}`}</SrOnly>
							<Icon name="chevron" size={16} />
						</a>
					)}
				</div>
			</div>
			{children}
		</section>
	);
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? (
			<p className="note is-error">{t("This part couldn't be shown.")}</p>
		) : (
			this.props.children
		);
	}
}

/**
 * Loading, error and empty states shared by every block.
 * - First load: a static placeholder the size of the content (no shimmer).
 * - Refreshing: the old data stays; "Updating" is real text beside it.
 * - Errors go into a status region that exists before the message does
 *   (WCAG ARIA22), so screen readers announce them.
 */
export function Loaded<T>({
	q,
	empty,
	emptyText = t("Nothing here for this period yet."),
	skeleton,
	children,
}: {
	q: Query<T>;
	empty?: (d: T) => boolean;
	emptyText?: ReactNode;
	skeleton?: ReactNode;
	children: (d: T) => ReactNode;
}) {
	useReportBusy(q.supported && ((q.data === undefined && q.status !== "error") || q.refreshing));
	// Imported history only changes by an import, so a refresh there means new data is on its way;
	// remote sources refresh every few minutes and keep their note meanwhile.
	const { providerId } = useApp();
	const dataLocal = providerId === "local" || providerId === "demo";
	if (!q.supported) return null;
	const err =
		q.status === "error" || q.error !== undefined ? (
			<>
				{q.data !== undefined && t("Showing older data. ")}
				{errorText(q.error)}{" "}
				<button type="button" className="link" onClick={q.retry}>
					{t("Retry")}
				</button>
			</>
		) : null;
	let body: ReactNode;
	if (q.data === undefined) body = q.status === "error" ? null : (skeleton ?? <div className="skeleton" />);
	// An old "nothing here" while fresh data loads (right after an import) would contradict
	// the blocks that already have it: wait for the answer instead.
	else if (empty?.(q.data))
		body = q.refreshing && dataLocal ? (skeleton ?? <div className="skeleton" />) : <p className="note">{emptyText}</p>;
	else
		body = (
			<Boundary>
				<div className="loaded" aria-busy={q.refreshing}>
					{q.refreshing && (
						<span className="updating" aria-hidden="true">
							{t("Updating")}
						</span>
					)}
					{children(q.data)}
				</div>
			</Boundary>
		);
	return (
		<>
			{body}
			<div className={err ? "note is-error" : "sr-only"} role="status">
				{err}
			</div>
		</>
	);
}

const plays = (n: number) => (n === 1 ? t("1 play") : t("{n} plays", { n: num(n) }));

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
export function GenreTile({ g, tone }: { g: TopGenre; tone: Tone }) {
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
					<SrOnly>{t(" of plays. Show its artists")}</SrOnly>
				</span>
			</a>
		</li>
	);
}

/**
 * Single choice from a few options: native radio buttons, styled as chips or
 * segments. One tab stop, arrow keys move and choose (APG radio group), the
 * chosen option shows a check mark so its state isn't carried by colour
 * alone (Material 3 filter chips and segmented buttons).
 * When a choice isn't available, the reason is visible text tied to the
 * group, not a tooltip only a mouse can reach.
 */
export function Choice<T extends string>({
	legend,
	hideLegend,
	value,
	options,
	onChange,
	variant,
	unavailable,
	className,
}: {
	legend: string;
	hideLegend?: boolean;
	value: T;
	options: { value: T; label: string; title?: string }[];
	onChange: (v: T) => void;
	variant: "chips" | "segmented";
	/** Options that can't be chosen right now, with the reason shown under the group. */
	unavailable?: { values: T[]; reason: string };
	className?: string;
}) {
	const name = useId();
	const whyId = `${name}-why`;
	return (
		<fieldset
			className={`choice is-${variant}${className ? ` ${className}` : ""}`}
			aria-describedby={unavailable ? whyId : undefined}
		>
			<legend className={hideLegend ? "sr-only" : "choice-legend"}>{legend}</legend>
			<span className="choice-options">
				{options.map((o) => {
					const off = unavailable?.values.includes(o.value) ?? false;
					return (
						<label key={o.value} className={`choice-opt${off ? " is-off" : ""}`}>
							<input
								type="radio"
								name={name}
								value={o.value}
								checked={o.value === value}
								disabled={off}
								onChange={() => onChange(o.value)}
							/>
							<span className="choice-face">
								{o.value === value && <Icon name="check" size={16} />}
								{o.label}
							</span>
						</label>
					);
				})}
			</span>
			{unavailable && (
				<span id={whyId} className="choice-why">
					{unavailable.reason}
				</span>
			)}
		</fieldset>
	);
}

/** Vertical bars on one scale; the peak is Mint, everything else one neutral. Read through the data table. */
export function Bars({
	values,
	labels,
	ticks,
	minor,
	tip,
}: {
	values: number[];
	/** Name per bar (used in the tooltip). */
	labels: string[];
	/** Axis text per bar; empty string = no tick. */
	ticks: string[];
	/** Ticks that give way when the chart is narrow. */
	minor?: boolean[];
	tip: (i: number) => string;
}) {
	const max = Math.max(1, ...values);
	const peak = values.indexOf(Math.max(...values));
	return (
		<Enter
			className="bars"
			aria-hidden="true"
			style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
		>
			{values.map((v, i) => (
				<div
					key={labels[i]}
					className="bar-col"
					title={tip(i)}
					onPointerEnter={(e) => e.pointerType === "mouse" && pluck(v / max)}
				>
					<div className="bar-track">
						<div
							className={`bar${i === peak && v > 0 ? " is-peak" : ""}`}
							style={{ height: `${(v / max) * 100}%`, "--i": i } as React.CSSProperties}
						/>
					</div>
					<span className={`bar-tick${minor?.[i] ? " is-minor" : ""}`}>{ticks[i]}</span>
				</div>
			))}
		</Enter>
	);
}

/**
 * A trend as a trail, the brand's own picture of time: points outside the
 * chosen period are grey dots, the chosen stretch is one solid Mint line with
 * a Mint dot on each point, and the Mint ring sits on the latest value. Read through the data table, like the bars.
 */
export function TrailLine({
	values,
	solidFrom,
	solidTo,
	ticks,
	tip,
}: {
	/** One value per step; `undefined` = not loaded, drawn as a gap. */
	values: (number | undefined)[];
	/** First and last index inside the chosen period; this stretch is solid, the rest are dots. */
	solidFrom: number;
	solidTo?: number;
	/** Axis text per point; empty string = no tick. */
	ticks: string[];
	tip: (i: number) => string;
}) {
	// Drawn at the width it gets, 1:1, so dots and line keep the chart grid's size on a phone
	// and on a wide screen instead of scaling with the panel.
	const box = useRef<HTMLDivElement>(null);
	const [W, setW] = useState(640);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const measure = () => el.clientWidth > 0 && setW(Math.round(el.clientWidth));
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const H = 150;
	const top = 16;
	const base = 140;
	const pad = 12;
	const n = values.length;
	const max = Math.max(1, ...values.map((v) => v ?? 0));
	const x = (i: number) => pad + (n > 1 ? (i * (W - 2 * pad)) / (n - 1) : (W - 2 * pad) / 2);
	const y = (v: number) => base - (v / max) * (base - top);
	const from = Math.max(0, Math.min(n - 1, solidFrom));
	const to = Math.max(from, Math.min(n - 1, solidTo ?? n - 1));
	const solid = (i: number) => i >= from && i <= to;
	// The solid line breaks where a step is missing, so it never invents a value.
	let d = "";
	let pen = false;
	for (let i = from; i <= to; i++) {
		const v = values[i];
		if (v === undefined) {
			pen = false;
			continue;
		}
		d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
		pen = true;
	}
	const last = values.reduce<number>((a, v, i) => (v === undefined ? a : i), -1);
	return (
		<div ref={box}>
			<Enter className="trail-line" aria-hidden="true" hold={2200}>
				<svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
					<line x1={pad} x2={W - pad} y1={base} y2={base} className="tl-base" />
					{values.map((v, i) =>
						v === undefined || solid(i) ? null : (
							<circle
								key={`d${i}`}
								cx={x(i)}
								cy={y(v)}
								r={3.5}
								className="tl-dot"
								style={{ "--i": i } as CSSProperties}
							>
								<title>{tip(i)}</title>
							</circle>
						),
					)}
					{d && <path d={d} pathLength={1} className="tl-solid" style={{ "--i": from } as CSSProperties} />}
					{/* The chosen weeks also get a Mint dot each, so a period of one week still shows. */}
					{values.map((v, i) =>
						v === undefined || !solid(i) ? null : (
							<circle key={`s${i}`} cx={x(i)} cy={y(v)} r={5} className="tl-on" style={{ "--i": i } as CSSProperties} />
						),
					)}
					{values.map((v, i) =>
						v === undefined || !solid(i) ? null : (
							<circle key={`h${i}`} cx={x(i)} cy={y(v)} r={10} className="tl-hit">
								<title>{tip(i)}</title>
							</circle>
						),
					)}
					{last >= 0 && (
						<g className="tl-end" style={{ "--i": from } as CSSProperties}>
							<circle cx={x(last)} cy={y(values[last] ?? 0)} r={9} className="tl-ring" />
							<circle cx={x(last)} cy={y(values[last] ?? 0)} r={3.5} className="tl-hole" />
						</g>
					)}
				</svg>
				{/* Ticks are HTML, so they keep a readable size when the chart shrinks on a phone. */}
				<div className="tl-ticks">
					{ticks.map((tick, i) =>
						tick ? (
							<span key={`t${i}`} className={i === 0 ? "is-first" : undefined} style={{ left: `${(x(i) / W) * 100}%` }}>
								{tick}
							</span>
						) : null,
					)}
				</div>
			</Enter>
		</div>
	);
}

/**
 * Lying bars for few categories (weekdays). Same 14 px mark as the hour bars
 * and calendar cells; standing bars this wide would read as blocks.
 */
export function HBars({
	values,
	labels,
	value,
	tip,
}: {
	values: number[];
	labels: string[];
	/** Text at the end of each bar. */
	value: (i: number) => string;
	tip: (i: number) => string;
}) {
	const max = Math.max(1, ...values);
	const peak = values.indexOf(Math.max(...values));
	return (
		<Enter className="hbars" aria-hidden="true" hold={1100}>
			{values.map((v, i) => (
				<div
					key={labels[i]}
					className="hbar-row"
					title={tip(i)}
					onPointerEnter={(e) => e.pointerType === "mouse" && pluck(v / max)}
				>
					<span className="hbar-label">{labels[i]}</span>
					<span className="hbar-track">
						<span
							className={`hbar${i === peak && v > 0 ? " is-peak" : ""}`}
							style={{ width: `${(v / max) * 100}%`, "--i": i } as React.CSSProperties}
						/>
					</span>
					<span className="hbar-value">{value(i)}</span>
				</div>
			))}
		</Enter>
	);
}

/**
 * Chart wrapper: a figure with its heading and one-line summary, plus a
 * "Show as table" toggle with the exact numbers (W3C complex images: give
 * the data in text, visible to everyone).
 */
export function ChartFigure({
	title,
	summary,
	rows,
	head,
	level = 3,
	children,
}: {
	title: string;
	/** Heading level, so the chart fits the page's outline. */
	level?: 2 | 3;
	summary?: ReactNode;
	/** [label, value] pairs for the table. */
	rows?: [string, string][];
	head?: [string, string];
	children: ReactNode;
}) {
	const [table, setTable] = useState(false);
	const id = useId();
	return (
		<figure className="panel chart" aria-labelledby={`${id}-t`}>
			<div className="panel-head">
				{level === 2 ? <h2 id={`${id}-t`}>{title}</h2> : <h3 id={`${id}-t`}>{title}</h3>}
				{summary && <span className="panel-aside">{summary}</span>}
			</div>
			{children}
			{rows && rows.length > 0 && (
				<>
					<button
						type="button"
						className="text-link chart-toggle"
						aria-expanded={table}
						aria-controls={`${id}-d`}
						onClick={() => setTable(!table)}
					>
						<Icon name="table" size={16} />
						{table ? t("Hide table") : t("Show as table")}
					</button>
					<div id={`${id}-d`} hidden={!table}>
						<table className="data-table">
							<caption className="sr-only">{title}</caption>
							<thead>
								<tr>
									<th scope="col">{head?.[0] ?? t("Item")}</th>
									<th scope="col">{head?.[1] ?? t("Value")}</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(([k, v]) => (
									<tr key={k}>
										<th scope="row">{k}</th>
										<td>{v}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}
		</figure>
	);
}
