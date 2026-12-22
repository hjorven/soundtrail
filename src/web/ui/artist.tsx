/**
 * One artist's page (#/artist?name=...).
 *
 * Works for every source with what the top lists already say: rank, plays
 * and the artist's tracks in your top list for the period. Sources that keep
 * the plays themselves (Spotify export, sample data) add the whole story: the
 * trail from the first play to now, the most played songs and albums.
 *
 * Photo and genres belong to the artist, not to the period: they stay when the
 * period changes. The portrait carries the same view-transition-name as the card
 * it came from, so it grows from the grid into the page where the browser can.
 */
import { useEffect, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../app/format";
import { useApp } from "../../app/state";
import { listen } from "../../shared/constants/events";
import { ART_FOUND, artKey, knownArt, type PhotoCredit, photoCredit } from "../../shared/enrichment/art";
import { midSentence, t } from "../../shared/i18n/i18n";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import type { ArtistDetail, TopArtist, TopTrack } from "../../shared/providers/types";
import { isBy, playsIn, sameArtist } from "./artist-core";
import { YourTrail } from "./artist-trail";
import { Loaded, NEW_TAB, SrOnly } from "./components/basics";
import { Art, useMeasure } from "./components/cards";
import { ago, duration, num, plays } from "./components/format";
import { Icon } from "./components/icons";
import { itemKey, spotifyHref, useArtistDetail, useStat } from "./data";
import { parseAddress, useRoute } from "./route";
import { PAGES } from "./shell/routes";
import { Tile } from "./views/shared";

const TOP = 50;

/** Back to where the page was opened from; opened directly, to all artists. */
function BackLink() {
	const { from = "#/artists" } = useRoute();
	const { page, params } = parseAddress(from);
	const genre = page === "artists" ? params.get("genre") : null;
	return (
		<a className="back-link" href={from}>
			<Icon name="back" size={16} />
			{genre ? genreTitle(genre) : PAGES[page].label}
		</a>
	);
}

/** A looked-up photo, for sources whose lists only bring one for the artists of the period. */
function useLookedUpPhoto(name: string, on: boolean): string | undefined {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!on) return;
		let gone = false;
		const want = { kind: "artist", name, rank: 0 } as const;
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
	}, [name, on]);
	return url;
}

/** Most photos on Wikimedia Commons ask for the photographer and the licence to be named. */
function Credit({ image }: { image: string }) {
	const [credit, setCredit] = useState<PhotoCredit | null>(null);
	useEffect(() => {
		let gone = false;
		setCredit(null);
		photoCredit(image).then(
			(c) => !gone && setCredit(c),
			() => {},
		);
		return () => {
			gone = true;
		};
	}, [image]);
	if (!credit) return null;
	const newTab = <SrOnly>{t(" (opens in a new tab)")}</SrOnly>;
	return (
		<p className="artist-credit">
			{t("Photo:")}{" "}
			<a href={credit.page} target="_blank" rel="noreferrer noopener">
				{credit.author ?? "Wikimedia Commons"}
				{newTab}
			</a>
			{credit.license && ", "}
			{credit.license && credit.licenseUrl ? (
				<a href={credit.licenseUrl} target="_blank" rel="noreferrer noopener">
					{credit.license}
					{newTab}
				</a>
			) : (
				credit.license
			)}
		</p>
	);
}

export function ArtistView({ name }: { name: string }) {
	if (!name.trim())
		return (
			<div className="page-head">
				<div>
					<h1 className="page-title">{t("Artist")}</h1>
					<p className="note">{t("No artist picked. Open one from Artists.")}</p>
				</div>
			</div>
		);
	// Another artist is another page: nothing of the one before stays.
	return <ArtistPage key={name.trim().toLowerCase()} name={name.trim()} />;
}

function ArtistPage({ name }: { name: string }) {
	const { periodId, providerId, window: win } = useApp();
	const artists = useStat<TopArtist[]>("topArtists", { limit: TOP });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100 });
	const detail = useArtistDetail<ArtistDetail | null>(name);
	const measure = useMeasure();
	const list = artists.data;
	const at = list?.findIndex((a) => sameArtist(a.name, name)) ?? -1;
	const top = list?.[at];
	// What an earlier period said about the artist still holds.
	const seen = useRef<TopArtist>();
	if (top)
		seen.current = {
			...top,
			image: top.image ?? seen.current?.image,
			genres: top.genres?.length ? top.genres : seen.current?.genres,
		};
	const about = seen.current;
	const d = detail.data;
	const own = d?.image ?? about?.image;
	const looked = useLookedUpPhoto(name, !detail.supported && !own && artists.status !== "loading");
	const image = own ?? looked;
	const genres = d?.genres ?? about?.genres;
	const display = about?.name.trim() ?? name;
	// While another period loads, the list is still the one of the period before.
	const period = midSentence(PERIOD_LABELS[(artists.old?.of as PeriodId | undefined) ?? periodId]);
	// A list with room left holds everyone who was heard, so who is missing wasn't.
	const inPeriod = d?.days && !artists.old ? playsIn(d.days, win).count : undefined;
	const unheard = inPeriod === 0 || (list !== undefined && list.length < TOP && !inPeriod);
	const beyond = d?.dataUntil !== undefined && !artists.old && d.dataUntil < win.start;
	const missing = beyond
		? t("Your data ends before this period ({period})", { period })
		: unheard
			? t("Not heard in this period ({period})", { period })
			: t("Not in your top 50 for {period}.", { period });
	const rankLine = top
		? [t("#{rank} of your artists ({period})", { rank: top.rank, period }), measure(top)]
		: list
			? [missing]
			: [];
	const meta = [...rankLine, genres?.slice(0, 3).map(genreTitle).join(", ")].filter(Boolean).join(" · ");

	return (
		<>
			<header className="artist-hero">
				<BackLink />
				<div className="artist-hero-row">
					<span className="artist-portrait" style={{ viewTransitionName: "artist-art" }}>
						<Art src={image} name={display} round />
					</span>
					<div className="artist-hero-text">
						<h1 className="page-title">
							<span className="kicker">
								{t("Artist")}
								<SrOnly>: </SrOnly>
							</span>
							<span>{display}</span>
						</h1>
						{(meta || artists.status === "loading") && <p className="hero-meta">{meta || " "}</p>}
						{providerId !== "demo" && (
							<a
								className="btn-outline artist-open"
								href={spotifyHref(d?.uri ?? about?.uri, display)}
								target="_blank"
								rel="noreferrer noopener"
							>
								{t("Open in Spotify")}
								<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
								<Icon name="external" size={16} />
							</a>
						)}
						{image && <Credit image={image} />}
					</div>
				</div>
			</header>
			<div className="content artist-page">
				<Loaded
					q={detail}
					empty={(x) => x === null}
					emptyText={t("No plays of this artist in your history yet.")}
					skeleton={<div className="skeleton chart" />}
				>
					{(x) => x && <WholeStory d={x} artist={display} />}
				</Loaded>
				{!detail.supported && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Their tracks in your top 100")}</h2>
						<Loaded q={tracks} skeleton={<div className="skeleton chart" />}>
							{(all) => {
								const theirs = all.filter((x) => isBy(x, { name, uri: about?.uri })).slice(0, 10);
								return theirs.length ? (
									<Ranking items={theirs.map((x) => ({ ...x, key: itemKey(x) }))} artist={display} />
								) : (
									<p className="note">{t("None in {period}.", { period })}</p>
								);
							}}
						</Loaded>
					</section>
				)}
				<Neighbours before={list?.[at - 1]} after={at < 0 ? undefined : list?.[at + 1]} />
			</div>
		</>
	);
}

function WholeStory({ d, artist }: { d: ArtistDetail; artist: string }) {
	const { periodId, window: win, rank } = useApp();
	// An older export says nothing about a period after its end.
	const covered = periodId !== "all-time" && (d.dataUntil === undefined || d.dataUntil >= win.start);
	const now = covered && d.days ? playsIn(d.days, win) : undefined;
	const byTime = rank === "minutes";
	return (
		<>
			<div className="stats">
				<Tile label={t("Plays, all time")} value={num(d.plays)} />
				<Tile label={t("Listening time, all time")} value={duration(d.durationMs)} />
				{d.timeShare !== undefined && <Tile label={t("Of all your listening time")} value={formatShare(d.timeShare)} />}
				{now ? (
					<Tile
						label={PERIOD_LABELS[periodId]}
						value={byTime && now.count ? duration(now.durationMs) : plays(now.count)}
						sub={now.count ? (byTime ? plays(now.count) : duration(now.durationMs)) : undefined}
					/>
				) : (
					d.lastPlayAt !== undefined && <Tile label={t("Last played")} value={<span>{ago(d.lastPlayAt)}</span>} />
				)}
			</div>
			<section className="shelf">
				<YourTrail d={d} />
			</section>
			<div className="artist-lists">
				{d.tracks.length > 0 && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Most played songs, all time")}</h2>
						<Ranking items={d.tracks.map((x) => ({ ...x, key: x.uri + x.name }))} artist={artist} covers />
					</section>
				)}
				{!!d.albums?.length && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Most played albums, all time")}</h2>
						<Ranking items={d.albums.map((x) => ({ ...x, key: x.uri + x.name }))} artist={artist} covers />
					</section>
				)}
			</div>
		</>
	);
}

interface Item {
	key: string;
	name: string;
	uri: string;
	count?: number;
	image?: string;
}

/** Songs or albums in order. Each opens on Spotify, except the made-up ones of the sample data. */
function Ranking({ items, artist, covers }: { items: Item[]; artist: string; covers?: boolean }) {
	const { providerId } = useApp();
	return (
		<ol className="artist-tracks">
			{items.map((x) => (
				<li key={x.key}>
					{covers && <Art src={x.image} name={x.name} />}
					{providerId === "demo" ? (
						<span className="artist-track-name">{x.name}</span>
					) : (
						<a
							className="artist-track-name row-link"
							href={spotifyHref(x.uri, `${x.name} ${artist}`)}
							target="_blank"
							rel="noreferrer noopener"
						>
							{x.name}
							<SrOnly>{NEW_TAB}</SrOnly>
						</a>
					)}
					{x.count !== undefined && <span className="muted small">{plays(x.count)}</span>}
				</li>
			))}
		</ol>
	);
}

/** On to the artists ranked right before and after this one, without going back to the list. */
function Neighbours({ before, after }: { before?: TopArtist; after?: TopArtist }) {
	if (!before && !after) return null;
	const link = (a: TopArtist, side: "is-before" | "is-after") => (
		<a className={`artist-next ${side}`} href={`#/artist?name=${encodeURIComponent(a.name)}`}>
			<Art src={a.image} name={a.name} round />
			<span>
				<span className="artist-next-rank">{t("Rank {n}", { n: a.rank })}</span>
				<span className="artist-next-name">{a.name}</span>
			</span>
		</a>
	);
	return (
		<nav className="artist-neighbours" aria-label={t("Next in the ranking")}>
			{before && link(before, "is-before")}
			{after && link(after, "is-after")}
		</nav>
	);
}
