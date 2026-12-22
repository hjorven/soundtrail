/** Everything one album's page shows, from the plays themselves: totals, months, and every song of it that was heard. */
import type { ArtistDetail } from "../types";
import { addRows, emptyAggregate, ranked } from "./aggregate";
import { artistDetailOf, nameKey, type ReadAll, readPlays } from "./artist-detail";

export interface AlbumDetail extends Omit<ArtistDetail, "albums" | "genres"> {
	name: string;
	artistName: string;
	/** A Spotify track on it, so its cover can be looked up exactly. */
	trackUri?: string;
}

export async function readAlbum(
	read: ReadAll,
	{ name, artist }: { name: string; artist: string },
	now?: number,
): Promise<AlbumDetail | null> {
	const title = nameKey(name);
	const by = nameKey(artist);
	const h = await readPlays(read, (e) => nameKey(e.albumName) === title && nameKey(e.artistName) === by);
	const detail = title ? artistDetailOf(h, now) : null;
	if (!detail) return null;
	const { albums: _, ...rest } = detail;
	const agg = emptyAggregate();
	addRows(agg, h.plays);
	const [album] = ranked(agg.albums.values(), "streams", 1);
	return {
		...rest,
		name: album.name,
		artistName: album.artistName,
		uri: album.uri,
		image: album.image,
		trackUri: album.trackUri,
		tracks: ranked(agg.tracks.values(), "streams", Number.POSITIVE_INFINITY).map((x) => ({
			uri: x.uri,
			name: x.name,
			count: x.count,
		})),
	};
}
