/**
 * One song's page (#/track?name=...&artist=...). Title and artist name it, not an id: one song has
 * several Spotify ids, and some sources have none. Works for every source with what the top lists
 * say; sources that keep the plays themselves add its whole history.
 */
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { t, tn } from "../../shared/i18n/i18n";
import type { TrackDetail } from "../../shared/providers/local/track-detail";
import type { TopTrack } from "../../shared/providers/types";
import { habitHour, sameArtist } from "./artist-core";
import { Loaded } from "./components/basics";
import { ArtistName, albumHref, useCredited, useMeasure } from "./components/cards";
import { formatHour } from "./components/format";
import { DetailShapes } from "./components/shapes";
import { useDetail, useStat, useSupports } from "./data";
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
import { sameCredit } from "./same-name";

export function TrackView({ name, artist }: { name: string; artist: string }) {
	if (!name.trim())
		return <NothingPicked title={t("Track")}>{t("No song picked. Open one from Tracks.")}</NothingPicked>;
	// Another song is another page: nothing of the one before stays.
	return <TrackPage key={`${name}|${artist}`.toLowerCase()} name={name} artist={artist} />;
}

function TrackPage({ name, artist }: { name: string; artist: string }) {
	const { providerId } = useApp();
	const list = useStat<TopTrack[]>("topTracks", { limit: TOP });
	const detail = useDetail<TrackDetail>("track", name, artist);
	const albums = useSupports("topAlbums");
	const measure = useMeasure();
	const { period } = useShownPeriod(list);
	const d = detail.data;
	const missing = useMissing(list, d, detail.supported);
	const top = list.data?.find((x) => sameArtist(x.name, name) && sameCredit(x.artistName, artist));
	const title = d?.name ?? top?.name ?? name;
	const by = d?.artistName ?? top?.artistName ?? artist;
	const mainBy = useCredited(by) ?? by;
	const album = d?.albumName ?? top?.albumName;
	const own = d?.image ?? top?.image;
	const looked = useLookedUpArt(
		{ kind: "track", name: title, artist: by, album },
		!detail.supported && !own && list.status !== "loading",
	);
	const line = top
		? [t("#{rank} of your tracks ({period})", { rank: top.rank, period }), measure(top)].filter(Boolean).join(" · ")
		: missing;
	return (
		<>
			<DetailHead
				list="tracks"
				kind={t("Track")}
				name={title}
				image={own ?? looked}
				spotify={{ uri: d?.uri ?? top?.uri, query: `${title} ${by}` }}
			>
				<p className="detail-by">
					<ArtistName of={by} id={top?.artistId} className="detail-artist" />
					{album && (
						<>
							{" · "}
							{albums ? <a href={albumHref(album, mainBy, top?.albumId)}>{album}</a> : album}
						</>
					)}
				</p>
				{(line || list.status === "loading") && <p className="hero-meta">{line || " "}</p>}
			</DetailHead>
			<div className="content artist-page">
				<Loaded
					q={detail}
					empty={(x) => x === null}
					emptyText={t("No plays of this song in your history yet.")}
					skeleton={<DetailShapes />}
				>
					{(x) => x && <WholeStory d={x} skips={providerId === "demo" ? 0 : x.skips} />}
				</Loaded>
				{!detail.supported && list.data && <ListTiles x={top} period={list.old?.of} />}
			</div>
		</>
	);
}

function WholeStory({ d, skips }: { d: TrackDetail; skips: number }) {
	const [h24] = useSetting("use24HourTime");
	const hour = habitHour(d.hours);
	const habits = [
		hour >= 0 && t("You play it most around {hour}.", { hour: formatHour(hour, h24) }),
		skips > 0 && tn(skips, "Skipped {n} time.", "Skipped {n} times."),
	].filter(Boolean);
	return (
		<>
			<DetailTiles d={d} />
			{habits.length > 0 && <p className="detail-note">{habits.join(" ")}</p>}
			<MonthChart d={d} />
			{!!d.albums && d.albums.length > 1 && (
				<section className="shelf">
					<h2 className="artist-h2">{t("Where you heard it, all time")}</h2>
					<Ranking
						items={d.albums.map((x) => ({
							...x,
							key: x.name,
							href: albumHref(x.name, d.artistName),
							image: undefined,
						}))}
					/>
				</section>
			)}
		</>
	);
}
