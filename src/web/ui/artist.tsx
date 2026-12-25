/**
 * One artist's page (#/artist?name=...).
 *
 * Works for every source with what the top lists already say: rank, plays
 * and the artist's tracks in your top list for the period. Sources that keep
 * the plays themselves (Spotify export, sample data) add the whole story: the
 * trail from the first play to now, the most played songs and albums.
 *
 * Photo and genres belong to the artist, not to the period: they stay when the
 * period changes. The portrait flies here from the card it was opened with
 * (shell/page-change.ts).
 */
import { useEffect, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../app/format";
import { useApp } from "../../app/state";
import { type PhotoCredit, photoCredit } from "../../shared/enrichment/art";
import { mainArtist } from "../../shared/enrichment/art-match";
import { t } from "../../shared/i18n/i18n";
import { periodLabel } from "../../shared/providers/periods";
import type { ArtistDetail, TopArtist, TopTrack } from "../../shared/providers/types";
import { isBy, sameArtist } from "./artist-core";
import { YourTrail } from "./artist-trail";
import { Loaded, SrOnly } from "./components/basics";
import { Art, albumHref, artistHref, trackHref, useMeasure } from "./components/cards";
import { ago, duration, num, plays } from "./components/format";
import { DetailShapes } from "./components/shapes";
import { itemKey, useArtistDetail, useStat } from "./data";
import {
	DetailHead,
	NothingPicked,
	Ranking,
	TOP,
	useInPeriod,
	useLookedUpArt,
	useMissing,
	useShownPeriod,
} from "./detail";
import { isNamesakes, pickNamed, SameName, sameCredit } from "./same-name";
import { Tile } from "./views/shared";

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

export function ArtistView({ name, id }: { name: string; id?: string }) {
	if (!name.trim())
		return <NothingPicked title={t("Artist")}>{t("No artist picked. Open one from Artists.")}</NothingPicked>;
	// Another artist is another page: nothing of the one before stays.
	return <ArtistPage key={`${name.trim()}|${id}`.toLowerCase()} name={name.trim()} id={id} />;
}

function ArtistPage({ name, id }: { name: string; id?: string }) {
	const artists = useStat<TopArtist[]>("topArtists", { limit: TOP });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100 });
	const detail = useArtistDetail<ArtistDetail | null>(name);
	const measure = useMeasure();
	const list = artists.data;
	const { top, namesakes, unsure } = pickNamed(list, id, (a) => sameCredit(a.name, name));
	/** A song by someone else of this name. */
	const byNamesake = (x: TopTrack) =>
		sameArtist(mainArtist(x.artistName), name) && isNamesakes(x.artistId, namesakes, top);
	const at = list && top ? list.indexOf(top) : -1;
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
	const looked = useLookedUpArt({ kind: "artist", name }, !detail.supported && !own && artists.status !== "loading");
	const image = own ?? looked;
	const genres = d?.genres ?? about?.genres;
	const display = about?.name.trim() ?? name;
	const { period, when } = useShownPeriod(artists);
	const missing = useMissing(artists, d);
	const rankLine = top
		? [t("#{rank} of your artists ({period})", { rank: top.rank, period }), measure(top)]
		: missing
			? [missing]
			: [];
	const meta = [...rankLine, genres?.slice(0, 3).map(genreTitle).join(", ")].filter(Boolean).join(" · ");

	return (
		<>
			<DetailHead
				list="artists"
				kind={t("Artist")}
				name={display}
				image={image}
				spotify={{ uri: d?.uri ?? about?.uri, query: display }}
				credit={image && <Credit image={image} />}
			>
				{(meta || artists.status === "loading") && <p className="hero-meta">{meta || " "}</p>}
			</DetailHead>
			<div className="content artist-page">
				{unsure && <SameName kind="artist" top={top} others={namesakes} href={(x) => artistHref(x.name, x.id)} />}
				<Loaded
					q={detail}
					empty={(x) => x === null}
					emptyText={t("No plays of this artist in your history yet.")}
					skeleton={<DetailShapes />}
				>
					{(x) => x && <WholeStory d={x} artist={display} />}
				</Loaded>
				{!detail.supported && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Their tracks in your top 100")}</h2>
						<Loaded q={tracks} skeleton={<div className="skeleton chart" />}>
							{(all) => {
								const theirs = all.filter((x) => isBy(x, { name, uri: about?.uri }) && !byNamesake(x)).slice(0, 10);
								return theirs.length ? (
									<Ranking items={theirs.map((x) => ({ ...x, key: itemKey(x), href: trackHref(x) }))} covers />
								) : (
									<p className="note">{t("None {when}.", { when })}</p>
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
	const { periodId, rank } = useApp();
	const now = useInPeriod(d);
	const byTime = rank === "minutes";
	return (
		<>
			<div className="stats">
				<Tile label={t("Plays, all time")} value={num(d.plays)} />
				{d.durationMs > 0 && <Tile label={t("Listening time, all time")} value={duration(d.durationMs)} />}
				{d.timeShare !== undefined && <Tile label={t("Of all your listening time")} value={formatShare(d.timeShare)} />}
				{now ? (
					<Tile
						label={periodLabel(periodId)}
						value={byTime && now.count ? duration(now.durationMs) : plays(now.count)}
						sub={now.count && now.durationMs ? (byTime ? plays(now.count) : duration(now.durationMs)) : undefined}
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
						<Ranking
							items={d.tracks.map((x) => ({
								...x,
								key: x.uri + x.name,
								href: trackHref({ name: x.name, artistName: artist }),
							}))}
							covers
						/>
					</section>
				)}
				{!!d.albums?.length && (
					<section className="shelf">
						<h2 className="artist-h2">{t("Most played albums, all time")}</h2>
						<Ranking
							items={d.albums.map((x) => ({ ...x, key: x.uri + x.name, href: albumHref(x.name, artist) }))}
							covers
						/>
					</section>
				)}
			</div>
		</>
	);
}

/** On to the artists ranked right before and after this one, without going back to the list. */
function Neighbours({ before, after }: { before?: TopArtist; after?: TopArtist }) {
	if (!before && !after) return null;
	const link = (a: TopArtist, side: "is-before" | "is-after") => (
		<a className={`artist-next ${side}`} href={artistHref(a.name, a.id)}>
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
