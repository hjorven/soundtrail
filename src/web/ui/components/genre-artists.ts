/** The artists of one genre, and whether a genre has any to show. */
import type { TopArtist } from "../../../shared/providers/types";
import { type Query, useStat, useSupports } from "../data";

/** As good as all of them. */
const ALL = 100_000;
/** Other sources send artists page by page; this many come in one answer. */
const FIRST = 200;

/**
 * `whole`: the source holds the plays itself, so the list has every artist a genre's share was
 * counted from. From others only the top artists are known.
 */
function useTaggable(off?: boolean): { q: Query<TopArtist[]>; whole: boolean } {
	const plays = useSupports("artistDetail");
	const genres = useSupports("topGenres");
	const whole = plays && genres;
	return { q: useStat<TopArtist[]>("topArtists", { limit: whole ? ALL : FIRST, off: off && whole }), whole };
}

export const hasGenre = (genre: string) => (a: TopArtist) => !!a.genres?.includes(genre);

export const useGenreArtists = () => useTaggable();

/** False once it is known that the genre's page would be empty, so nothing should link to it. */
export function useHasArtists(genre: string): boolean {
	const { q, whole } = useTaggable(true);
	if (whole || !q.data || q.refreshing || q.old) return true;
	return q.data.some(hasGenre(genre));
}
