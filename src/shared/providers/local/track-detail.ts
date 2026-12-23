/** Everything one song's page shows, from the plays themselves. Counted like the song lists: every release together. */
import type { ArtistDetail } from "../types";
import { addRows, creditKey, emptyAggregate, nameKey, ranked } from "./aggregate";
import { artistDetailOf, type ReadAll, readPlays } from "./artist-detail";

export interface TrackDetail extends Omit<ArtistDetail, "tracks" | "genres"> {
	name: string;
	artistName: string;
	/** The album of its most played release. */
	albumName?: string;
	/** Plays per hour of the day, 24. */
	hours: number[];
	skips: number;
}

export async function readTrack(
	read: ReadAll,
	{ name, artist }: { name: string; artist: string },
	now?: number,
): Promise<TrackDetail | null> {
	const title = nameKey(name);
	const by = creditKey(artist);
	const h = await readPlays(read, (e) => nameKey(e.trackName) === title && creditKey(e.artistName) === by);
	const detail = artistDetailOf(h, now);
	if (!detail) return null;
	const { tracks: _, ...rest } = detail;
	const agg = emptyAggregate();
	addRows(agg, h.plays);
	const [song] = ranked(agg.tracks.values(), "streams", 1);
	return {
		...rest,
		name: song.name,
		artistName: song.artistName,
		albumName: song.albumName || undefined,
		uri: song.uri,
		image: song.image,
		hours: agg.hourCounts,
		skips: h.skips,
	};
}
