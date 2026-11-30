import type { ReactNode } from "react";
import type { TopAlbum, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import { errorText, type Query, spotifyHref, toneOf } from "./data";

const nf = new Intl.NumberFormat();
export const num = (n: number) => nf.format(Math.round(n));

/** "3 hr 12 min", "45 min", "2 days 4 hr" like Spotify's own duration labels. */
export function duration(ms: number): string {
	const min = Math.round(ms / 60_000);
	if (min < 60) return `${min} min`;
	const h = Math.floor(min / 60);
	if (h < 48) return `${h} hr ${min % 60} min`;
	return `${num(Math.floor(h / 24))} days ${h % 24} hr`;
}

export function trackTime(ms: number): string {
	const s = Math.round(ms / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function ago(t: number): string {
	const m = Math.round((Date.now() - t) / 60_000);
	if (m < 1) return "just now";
	if (m < 60) return `${m} min ago`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h} hr ago`;
	const d = Math.round(h / 24);
	if (d < 7) return `${d} day${d === 1 ? "" : "s"} ago`;
	return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * The Soundtrail mark: an S-shaped trail. Dotted = history, solid = now,
 * ring = you are here. Under 24 px the ring becomes a solid dot (brand book, Logo).
 */
export function Logo({ size = 32 }: { size?: number }) {
	const small = size < 24;
	const w = small ? 4.8 : 4.4;
	return (
		<svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
			<rect width="48" height="48" rx="13" fill="var(--accent)" />
			<g transform="translate(2 0)" fill="none" stroke="var(--bg)" strokeWidth={w} strokeLinecap="round">
				<path d="M34 12.5H21.5a6 6 0 0 0 0 12" strokeDasharray={small ? "0.01 7" : "0.01 6.6"} />
				<path d="M21.5 24.5h5a6 6 0 0 1 0 12H17" />
			</g>
			<circle cx="17" cy="36.5" r="5" fill="var(--bg)" />
			{!small && <circle cx="17" cy="36.5" r="1.8" fill="var(--accent)" />}
		</svg>
	);
}

/** Logo plus the lowercase wordmark. */
export function Lockup({ size = 32 }: { size?: number }) {
	return (
		<span className="lockup">
			<Logo size={size} />
			<span className="wordmark">soundtrail</span>
		</span>
	);
}

export function Icon({
	name,
}: {
	name:
		| "home"
		| "tracks"
		| "artists"
		| "albums"
		| "genres"
		| "rhythm"
		| "history"
		| "sources"
		| "play"
		| "plus"
		| "close";
}) {
	const d: Record<string, string> = {
		home: "M12 3 3 10v11h6v-6h6v6h6V10z",
		tracks: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
		artists: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm-8 9a8 8 0 0 1 16 0",
		albums: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-6.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
		genres: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
		rhythm: "M4 20V10M9 20V4M14 20v-7M19 20V8",
		history: "M12 7v5l3 2M3.5 12A8.5 8.5 0 1 0 6 6L3 9M3 4v5h5",
		sources: "M4 6h16M4 12h16M4 18h10",
		play: "M8 5v14l11-7z",
		plus: "M12 5v14M5 12h14",
		close: "M6 6l12 12M18 6 6 18",
	};
	const filled = name === "play" || name === "home";
	return (
		<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
			<path
				d={d[name]}
				fill={filled ? "currentColor" : "none"}
				stroke={filled ? "none" : "currentColor"}
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

/** Cover or portrait; falls back to a coloured tile with the initial. */
export function Art({ src, name, round }: { src?: string; name: string; round?: boolean }) {
	const cls = `art${round ? " is-round" : ""}`;
	if (src) return <img className={cls} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />;
	return (
		<div className={`${cls} is-empty`} style={{ background: toneOf(name) }} aria-hidden="true">
			{name.trim().charAt(0).toUpperCase()}
		</div>
	);
}

/** Decorative: the whole card is the link to Spotify. */
function PlayButton() {
	return (
		<span className="play-btn" aria-hidden="true">
			<Icon name="play" />
		</span>
	);
}

export function Shelf({ title, more, children }: { title: string; more?: string; children: ReactNode }) {
	return (
		<section className="shelf">
			<div className="shelf-head">
				<h2>{title}</h2>
				{more && (
					<a className="shelf-more" href={more}>
						Show all
					</a>
				)}
			</div>
			{children}
		</section>
	);
}

/** Loading, error and empty states shared by every block. */
export function Loaded<T>({
	q,
	empty,
	skeleton,
	children,
}: {
	q: Query<T>;
	empty?: (d: T) => boolean;
	skeleton?: ReactNode;
	children: (d: T) => ReactNode;
}) {
	if (!q.supported) return <p className="muted">This source doesn't provide this.</p>;
	if (q.data === undefined) {
		if (q.status === "error")
			return (
				<p className="error">
					{errorText(q.error)}{" "}
					<button type="button" className="link" onClick={q.retry}>
						Retry
					</button>
				</p>
			);
		return <>{skeleton ?? <div className="skeleton" />}</>;
	}
	if (empty?.(q.data)) return <p className="muted">Nothing here for this period yet.</p>;
	return <>{children(q.data)}</>;
}

const plays = (n?: number) => (n === undefined ? "" : `${num(n)} play${n === 1 ? "" : "s"}`);

export function ArtistCard({ a }: { a: TopArtist }) {
	const href = spotifyHref(a.uri, a.name);
	return (
		<a className="card" href={href} target="_blank" rel="noreferrer noopener">
			<div className="card-art">
				<Art src={a.image} name={a.name} round />
				<PlayButton />
			</div>
			<div className="card-title">{a.name}</div>
			<div className="card-sub">
				#{a.rank}
				{a.count !== undefined && ` · ${plays(a.count)}`}
			</div>
		</a>
	);
}

export function AlbumCard({ a }: { a: TopAlbum }) {
	const href = spotifyHref(a.uri, `${a.name} ${a.artistName}`);
	return (
		<a className="card" href={href} target="_blank" rel="noreferrer noopener">
			<div className="card-art">
				<Art src={a.image} name={a.name} />
				<PlayButton />
			</div>
			<div className="card-title">{a.name}</div>
			<div className="card-sub">
				{a.artistName}
				{a.count !== undefined && ` · ${plays(a.count)}`}
			</div>
		</a>
	);
}

export function TrackRow({ t, showAlbum = true }: { t: TopTrack; showAlbum?: boolean }) {
	const href = spotifyHref(t.uri, `${t.name} ${t.artistName}`);
	return (
		<a className={`track-row${showAlbum ? "" : " no-album"}`} href={href} target="_blank" rel="noreferrer noopener">
			<span className="track-rank">
				<span className="track-num">{t.rank}</span>
				<span className="track-play">
					<Icon name="play" />
				</span>
			</span>
			<Art src={t.image} name={t.name} />
			<span className="track-main">
				<span className="track-name">{t.name}</span>
				<span className="track-artist">{t.artistName}</span>
			</span>
			{showAlbum && <span className="track-album">{t.albumName ?? ""}</span>}
			<span className="track-plays">{t.count !== undefined ? num(t.count) : ""}</span>
			<span className="track-time">{t.durationMs ? duration(t.durationMs) : ""}</span>
		</a>
	);
}

export function TrackHeader({ showAlbum = true }: { showAlbum?: boolean }) {
	return (
		<div className={`track-row track-head${showAlbum ? "" : " no-album"}`} aria-hidden="true">
			<span className="track-rank">#</span>
			<span />
			<span>Title</span>
			{showAlbum && <span className="track-album">Album</span>}
			<span className="track-plays">Plays</span>
			<span className="track-time">Time</span>
		</div>
	);
}

export function GenreTile({ g }: { g: TopGenre }) {
	return (
		<div className="genre-tile" style={{ background: toneOf(g.name) }}>
			<span className="genre-name">{g.name}</span>
			<span className="genre-share">{Math.round(g.share * 100)}%</span>
		</div>
	);
}

/** Simple vertical bar chart; the largest bar is highlighted. */
export function Bars({
	values,
	labels,
	format,
}: {
	values: number[];
	labels: string[];
	format: (v: number) => string;
}) {
	const max = Math.max(1, ...values);
	const top = values.indexOf(Math.max(...values));
	return (
		<div className="bars" style={{ gridTemplateColumns: `repeat(${values.length}, 1fr)` }}>
			{values.map((v, i) => (
				<div key={labels[i] + String(i)} className="bar-col" title={`${labels[i]}: ${format(v)}`}>
					<div className="bar-track">
						<div className={`bar${i === top && v > 0 ? " is-top" : ""}`} style={{ height: `${(v / max) * 100}%` }} />
					</div>
					<span className="bar-label">{labels[i]}</span>
				</div>
			))}
		</div>
	);
}
