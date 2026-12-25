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
import { ArtistName, albumHref, trackHref, useMeasure } from "./components/cards";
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
import { isNamesakes, pickNamed, SameName, sameCredit } from "./same-name";

export function AlbumView({ name, artist, id }: { name: string; artist: string; id?: string }) {
	if (!name.trim())
		return <NothingPicked title={t("Album")}>{t("No album picked. Open one from Albums.")}</NothingPicked>;
	return <AlbumPage key={`${name}|${artist}|${id}`.toLowerCase()} name={name} artist={artist} id={id} />;
}

function AlbumPage({ name, artist, id }: { name: string; artist: string; id?: string }) {
	const list = useStat<TopAlbum[]>("topAlbums", { limit: TOP });
	const detail = useDetail<AlbumDetail>("album", name, artist);
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 100, off: detail.supported });
	const measure = useMeasure();
	const { period } = useShownPeriod(list);
	const d = detail.data;
	const missing = useMissing(list, d, detail.supported);
	// A song names its guests, the album it is on often doesn't.
	const theirs = (x: TopAlbum) => sameCredit(x.artistName, artist) || sameArtist(mainArtist(x.artistName), artist);
	const { top, namesakes, unsure } = pickNamed(
		list.data,
		id,
		(x) => sameArtist(x.name, name) && theirs(x),
		(x) => sameCredit(x.artistName, artist),
	);
	const title = d?.name ?? top?.name ?? name;
	const by = d?.artistName ?? top?.artistName ?? artist;
	const cover = d?.image ?? top?.image;
	const looked = useLookedUpArt(
		{ kind: "album", name: title, artist: by },
		!detail.supported && !cover && list.status !== "loading",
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
				image={cover ?? looked}
				spotify={{ uri: d?.uri ?? top?.uri, query: `${title} ${by}` }}
			>
				<p className="detail-by">
					<ArtistName of={by} className="detail-artist" />
				</p>
				{(line || list.status === "loading") && <p className="hero-meta">{line || " "}</p>}
			</DetailHead>
			<div className="content artist-page">
				{unsure && (
					<SameName kind="album" top={top} others={namesakes} href={(x) => albumHref(x.name, x.artistName, x.id)} />
				)}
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
								<ItsSongs
									items={all.filter(
										(x) =>
											!!x.albumName &&
											sameArtist(x.albumName, title) &&
											ofArtist(x, by) &&
											!isNamesakes(x.albumId, namesakes, top),
									)}
									unsure={(x) => namesakes.length > 0 && (!x.albumId || x.albumId !== (top?.id ?? id))}
								/>
							)}
						</Loaded>
					</>
				)}
			</div>
		</>
	);
}

/** Where two albums share the name and the source doesn't say which one a song is on, it can be on either. */
function ItsSongs({ items, unsure }: { items: TopTrack[]; unsure: (x: TopTrack) => boolean }) {
	return (
		<>
			<Songs items={items}>{t("Its songs in your top 100")}</Songs>
			{items.some(unsure) && (
				<p className="note">{t("Several albums have this name, so some of these songs can be on another one.")}</p>
			)}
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
