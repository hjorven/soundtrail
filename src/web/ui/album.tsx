/**
 * One album's page (#/album?name=...&artist=...): where it stands, its history and the songs you
 * know from it. Like the song page, it works for every source and shows more where the plays are.
 */
import { mainArtist } from "../../shared/enrichment/art-match";
import { t, tn } from "../../shared/i18n/i18n";
import type { AlbumDetail } from "../../shared/providers/local/album-detail";
import type { TopAlbum, TopTrack } from "../../shared/providers/types";
import { sameArtist } from "./artist-core";
import { Loaded } from "./components/basics";
import { ArtistName, trackHref, useMeasure } from "./components/cards";
import { num } from "./components/format";
import { DetailShapes } from "./components/shapes";
import { itemKey, useDetail, useStat } from "./data";
import {
	DetailHead,
	MonthChart,
	NothingPicked,
	Ranking,
	TOP,
	useLookedUpArt,
	useMissing,
	useShownPeriod,
} from "./detail";
import { DetailTiles, ListTiles } from "./detail-tiles";

export function AlbumView({ name, artist }: { name: string; artist: string }) {
	if (!name.trim())
		return <NothingPicked title={t("Album")}>{t("No album picked. Open one from Albums.")}</NothingPicked>;
	return <AlbumPage key={`${name}|${artist}`.toLowerCase()} name={name} artist={artist} />;
}

function AlbumPage({ name, artist }: { name: string; artist: string }) {
	const list = useStat<TopAlbum[]>("topAlbums", { limit: TOP });
	const detail = useDetail<AlbumDetail>("album", name, artist);
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100, off: detail.supported });
	const measure = useMeasure();
	const { period } = useShownPeriod(list);
	const d = detail.data;
	const missing = useMissing(list, d, detail.supported);
	// A song names its guests, the album it is on often doesn't.
	const theirs = (x: TopAlbum) => sameArtist(x.artistName, artist) || sameArtist(mainArtist(x.artistName), artist);
	const top = list.data?.find((x) => sameArtist(x.name, name) && theirs(x));
	const title = d?.name ?? top?.name ?? name;
	const by = d?.artistName ?? top?.artistName ?? artist;
	const own = d?.image ?? top?.image;
	const looked = useLookedUpArt(
		{ kind: "album", name: title, artist: by },
		!detail.supported && !own && list.status !== "loading",
	);
	const line = top
		? [t("#{rank} of your albums ({period})", { rank: top.rank, period }), measure(top)].filter(Boolean).join(" · ")
		: missing;
	return (
		<>
			<DetailHead
				list="albums"
				kind={t("Album")}
				name={title}
				image={own ?? looked}
				spotify={{ uri: d?.uri ?? top?.uri, query: `${title} ${by}` }}
			>
				<p className="detail-by">
					<ArtistName of={by} className="detail-artist" />
				</p>
				{(line || list.status === "loading") && <p className="hero-meta">{line || " "}</p>}
			</DetailHead>
			<div className="content artist-page">
				<Loaded
					q={detail}
					empty={(x) => x === null}
					emptyText={t("No plays of this album in your history yet.")}
					skeleton={<DetailShapes />}
				>
					{(x) =>
						x && (
							<>
								<DetailTiles d={x} songs={tn(x.tracks.length, "{n} song", "{n} songs", num(x.tracks.length))} />
								<MonthChart d={x} />
								<Songs items={x.tracks.map((s) => ({ ...s, artistName: x.artistName }))}>
									{t("Your songs from it, all time")}
								</Songs>
							</>
						)
					}
				</Loaded>
				{!detail.supported && (
					<>
						{list.data && <ListTiles x={top} period={list.old?.of} />}
						<Loaded q={tracks} skeleton={<div className="skeleton chart" />}>
							{(all) => (
								<Songs items={all.filter((x) => !!x.albumName && sameArtist(x.albumName, title) && ofArtist(x, by))}>
									{t("Its songs in your top 100")}
								</Songs>
							)}
						</Loaded>
					</>
				)}
			</div>
		</>
	);
}

/** Songs with guests are credited to more than the album's artist. */
const ofArtist = (x: TopTrack, artist: string) => x.artistName.toLowerCase().includes(artist.trim().toLowerCase());

function Songs({
	items,
	children,
}: {
	items: { key?: string; uri?: string; name: string; artistName: string; count?: number }[];
	children: string;
}) {
	if (!items.length) return null;
	return (
		<section className="shelf">
			<h2 className="artist-h2">{children}</h2>
			<Ranking items={items.map((x) => ({ key: itemKey(x), name: x.name, count: x.count, href: trackHref(x) }))} />
		</section>
	);
}
