/**
 * Building blocks. Every visual decision here follows the brand book; the
 * comments say why where the reason isn't obvious.
 */
import { Component, type ReactNode, useState } from "react";
import { formatDelta, formatHour } from "../../app/format";
import type { TopAlbum, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { errorText, type Query, spotifyHref, toneOf } from "./data";

// Numbers follow the UI language (English), not the browser locale, so "1,660" never mixes with English text.
const nf = new Intl.NumberFormat("en");
export const num = (n: number) => nf.format(Math.round(n));

/** "45 min", "3 hr 12 min", "2 days 4 hr": the largest two units, like a person would say it. */
export function duration(ms: number): string {
	const min = Math.round(ms / 60_000);
	if (min < 60) return `${min} min`;
	const h = Math.floor(min / 60);
	if (h < 48) return min % 60 ? `${h} hr ${min % 60} min` : `${h} hr`;
	return `${num(Math.floor(h / 24))} days ${h % 24} hr`;
}

/** Table cells need one short unit so the column stays narrow: "45 min", "12.8 hr". */
export function shortDuration(ms: number): string {
	const min = ms / 60_000;
	if (min < 60) return `${Math.round(min)} min`;
	return `${(min / 60).toFixed(min < 600 ? 1 : 0)} hr`;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });

export function ago(t: number): string {
	const s = Math.round((t - Date.now()) / 1000);
	const abs = Math.abs(s);
	if (abs < 60) return "just now";
	if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
	if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
	if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
	return new Date(t).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
}

export { formatDelta, formatHour };

/**
 * The mark: an S-shaped trail. Dotted = history, solid = now, ring = you are
 * here. Under 24 px the ring becomes a solid dot (brand book, Logo).
 */
export function Logo({ size = 32 }: { size?: number }) {
	const small = size < 24;
	return (
		<svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
			<rect width="48" height="48" rx="13" fill="var(--accent)" />
			<g
				transform="translate(2 0)"
				fill="none"
				stroke="var(--bg)"
				strokeWidth={small ? 4.8 : 4.4}
				strokeLinecap="round"
			>
				<path d="M34 12.5H21.5a6 6 0 0 0 0 12" strokeDasharray={small ? "0.01 7" : "0.01 6.6"} />
				<path d="M21.5 24.5h5a6 6 0 0 1 0 12H17" />
			</g>
			<circle cx="17" cy="36.5" r="5" fill="var(--bg)" />
			{!small && <circle cx="17" cy="36.5" r="1.8" fill="var(--accent)" />}
		</svg>
	);
}

export function Lockup({ size = 32 }: { size?: number }) {
	return (
		<span className="lockup">
			<Logo size={size} />
			<span className="wordmark">soundtrail</span>
		</span>
	);
}

const ICONS = {
	home: "M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z",
	tracks: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
	artists: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm-8 9a8 8 0 0 1 16 0",
	albums: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-6.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
	genres: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
	rhythm: "M4 20V10M9 20V4M14 20v-7M19 20V8",
	history: "M12 7v5l3 2M3.5 12A8.5 8.5 0 1 0 6 6L3 9M3 4v5h5",
	// Sources: a plug. The old three-line icon read as a menu.
	sources: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
	// Opens on open.spotify.com in a new tab: the arrow points up and out of the page.
	external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
	plus: "M12 5v14M5 12h14",
	close: "M6 6l12 12M18 6 6 18",
	// "Show all" moves deeper into the page: a chevron pointing right, the reading direction.
	chevron: "M9 5l7 7-7 7",
	back: "M15 5l-7 7 7 7",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
	const filled = name === "home";
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
			<path
				d={ICONS[name]}
				fill={filled ? "currentColor" : "none"}
				stroke={filled ? "none" : "currentColor"}
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

/** Cover or portrait. A missing or broken image falls back to a solid tone tile with the initial. */
export function Art({ src, name, round, tone }: { src?: string; name: string; round?: boolean; tone?: Tone }) {
	const [broken, setBroken] = useState(false);
	const cls = `art${round ? " is-round" : ""}`;
	if (src && !broken)
		return (
			<img
				className={cls}
				src={src}
				alt=""
				loading="lazy"
				referrerPolicy="no-referrer"
				onError={() => setBroken(true)}
			/>
		);
	const t = tone ?? toneOf(name);
	return (
		<span className={`${cls} is-empty`} style={{ background: t.bg, color: t.ink }} aria-hidden="true">
			{name.trim().charAt(0).toUpperCase()}
		</span>
	);
}

/**
 * Section with a title. "Show all" only appears when there is more to see
 * (the list filled its limit); a link to the same content would be a dead end.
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
		<section className="shelf">
			<div className="shelf-head">
				<h2>{title}</h2>
				<div className="shelf-aside">
					{aside}
					{more && (
						<a className="shelf-more" href={more}>
							Show all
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
		return this.state.failed ? <p className="note is-error">This part couldn't be shown.</p> : this.props.children;
	}
}

/**
 * Loading, error and empty states shared by every block.
 * - First load: a solid placeholder the size of the content.
 * - Refreshing: the old data stays, a small "Updating" note appears.
 * - Error with older data: the data stays and the note says so, with Retry.
 */
export function Loaded<T>({
	q,
	empty,
	emptyText = "Nothing here for this period yet. Pick a longer period above.",
	skeleton,
	children,
}: {
	q: Query<T>;
	empty?: (d: T) => boolean;
	emptyText?: ReactNode;
	skeleton?: ReactNode;
	children: (d: T) => ReactNode;
}) {
	if (!q.supported) return null;
	if (q.data === undefined) {
		if (q.status === "error")
			return (
				<p className="note is-error">
					{errorText(q.error)}{" "}
					<button type="button" className="link" onClick={q.retry}>
						Retry
					</button>
				</p>
			);
		return <>{skeleton ?? <div className="skeleton" />}</>;
	}
	if (empty?.(q.data)) return <p className="note">{emptyText}</p>;
	return (
		<Boundary>
			<div className={`loaded${q.refreshing ? " is-updating" : ""}`} aria-busy={q.refreshing}>
				{children(q.data)}
			</div>
			{q.error !== undefined && q.status === "success" && (
				<p className="note is-error">
					Showing older data. {errorText(q.error)}{" "}
					<button type="button" className="link" onClick={q.retry}>
						Retry
					</button>
				</p>
			)}
		</Boundary>
	);
}

const plays = (n: number) => `${num(n)} play${n === 1 ? "" : "s"}`;

/** Corner badge on cards: says "opens Spotify" instead of a play button the app can't honour. */
function OpenBadge() {
	return (
		<span className="open-badge" aria-hidden="true">
			<Icon name="external" size={18} />
		</span>
	);
}

export function ArtistCard({ a }: { a: TopArtist }) {
	const sub = [a.count !== undefined ? plays(a.count) : null, a.genres?.slice(0, 2).join(", ")]
		.filter(Boolean)
		.join(" · ");
	return (
		<a
			className="card"
			href={spotifyHref(a.uri, a.name)}
			target="_blank"
			rel="noreferrer noopener"
			aria-label={`${a.name}, number ${a.rank}. Opens in Spotify`}
		>
			<span className="card-art">
				<Art src={a.image} name={a.name} round />
				<OpenBadge />
			</span>
			<span className="card-title">
				<span className="card-rank">{a.rank}</span>
				{a.name}
			</span>
			{sub && <span className="card-sub">{sub}</span>}
		</a>
	);
}

export function AlbumCard({ a }: { a: TopAlbum }) {
	return (
		<a
			className="card"
			href={spotifyHref(a.uri, `${a.name} ${a.artistName}`)}
			target="_blank"
			rel="noreferrer noopener"
			aria-label={`${a.name} by ${a.artistName}, number ${a.rank}. Opens in Spotify`}
		>
			<span className="card-art">
				<Art src={a.image} name={a.name} />
				<OpenBadge />
			</span>
			<span className="card-title">
				<span className="card-rank">{a.rank}</span>
				{a.name}
			</span>
			<span className="card-sub">
				{a.artistName}
				{a.count !== undefined && ` · ${plays(a.count)}`}
			</span>
		</a>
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
 * Rank list row. The bar under the title shows the distance to #1 in the
 * measure the list is ranked by, so "how far ahead is the top" is visible.
 */
export function TrackRow({ t, cols, share }: { t: TopTrack; cols: Columns; share: number }) {
	return (
		<a
			className="row"
			style={{ gridTemplateColumns: gridFor(cols) }}
			href={spotifyHref(t.uri, `${t.name} ${t.artistName}`)}
			target="_blank"
			rel="noreferrer noopener"
			aria-label={`${t.name} by ${t.artistName}, number ${t.rank}. Opens in Spotify`}
		>
			<span className="row-rank">{t.rank}</span>
			<Art src={t.image} name={t.name} />
			<span className="row-main">
				<span className="row-title">{t.name}</span>
				<span className="row-sub">{t.artistName}</span>
				<span className="row-bar" aria-hidden="true">
					<span style={{ width: `${Math.max(2, share * 100)}%` }} />
				</span>
			</span>
			{cols.album && <span className="row-cell is-text">{t.albumName ?? ""}</span>}
			{cols.plays && <span className="row-cell">{t.count !== undefined ? num(t.count) : ""}</span>}
			{cols.time && <span className="row-cell">{t.durationMs ? shortDuration(t.durationMs) : ""}</span>}
		</a>
	);
}

export function RowHeader({ cols }: { cols: Columns }) {
	return (
		<div className="row is-head" style={{ gridTemplateColumns: gridFor(cols) }} aria-hidden="true">
			<span className="row-rank">#</span>
			<span />
			<span>Title</span>
			{cols.album && <span>Album</span>}
			{cols.plays && <span className="row-cell">Plays</span>}
			{cols.time && <span className="row-cell">Time</span>}
		</div>
	);
}

/** Genre tile: a link that lists the artists tagged with this genre. */
export function GenreTile({ g, tone }: { g: TopGenre; tone: Tone }) {
	return (
		<a
			className="genre-tile"
			href={`#/artists?genre=${encodeURIComponent(g.name)}`}
			style={{ background: tone.bg, color: tone.ink }}
			aria-label={`${g.name}, ${Math.round(g.share * 100)} percent of plays. Show its artists`}
		>
			<span className="genre-name">{g.name}</span>
			<span className="genre-share">{Math.round(g.share * 100)}%</span>
		</a>
	);
}

/**
 * Two-way switch for what lists are ranked by. Disabled with a reason when
 * the source can't rank by time, instead of silently doing nothing.
 */
export function Segmented<T extends string>({
	label,
	value,
	options,
	onChange,
	disabledReason,
}: {
	label: string;
	value: T;
	options: { value: T; label: string }[];
	onChange: (v: T) => void;
	disabledReason?: string;
}) {
	return (
		<fieldset className="segmented" disabled={!!disabledReason} title={disabledReason}>
			<legend className="segmented-label">{label}</legend>
			{options.map((o) => (
				<button
					key={o.value}
					type="button"
					aria-pressed={o.value === value}
					className={o.value === value ? "is-on" : ""}
					onClick={() => onChange(o.value)}
				>
					{o.label}
				</button>
			))}
		</fieldset>
	);
}

/** Vertical bars on one scale; the peak is Mint, everything else one neutral. */
export function Bars({
	values,
	labels,
	ticks,
	tip,
}: {
	values: number[];
	/** Accessible name per bar. */
	labels: string[];
	/** Axis text per bar; empty string = no tick. */
	ticks: string[];
	tip: (i: number) => string;
}) {
	const max = Math.max(1, ...values);
	const peak = values.indexOf(Math.max(...values));
	return (
		<div className="bars" style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, var(--mark)))` }}>
			{values.map((v, i) => (
				<div key={labels[i]} className="bar-col" title={tip(i)} role="img" aria-label={tip(i)}>
					<div className="bar-track">
						<div className={`bar${i === peak && v > 0 ? " is-peak" : ""}`} style={{ height: `${(v / max) * 100}%` }} />
					</div>
					<span className="bar-tick">{ticks[i]}</span>
				</div>
			))}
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
		<div className="hbars">
			{values.map((v, i) => (
				<div key={labels[i]} className="hbar-row" title={tip(i)} role="img" aria-label={tip(i)}>
					<span className="hbar-label">{labels[i]}</span>
					<span className="hbar-track">
						<span className={`hbar${i === peak && v > 0 ? " is-peak" : ""}`} style={{ width: `${(v / max) * 100}%` }} />
					</span>
					<span className="hbar-value">{value(i)}</span>
				</div>
			))}
		</div>
	);
}
