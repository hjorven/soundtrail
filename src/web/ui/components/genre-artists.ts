/** The artists of one genre, and whether a genre has any to show. */
import type { TopArtist, TopGenre } from "../../../shared/providers/types";
import { type Query, useStat, useSupports } from "../data";

/** Every genre there is: one request for the Genres page and the pages of all genres. */
export const ALL_GENRES = 1000;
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

/** The genres these artists also have, by how much of their plays (or time) is both. */
export function relatedGenres(artists: TopArtist[], genre: string, byTime: boolean, limit = 6): TopGenre[] {
	const measure = (a: TopArtist) => (byTime ? a.durationMs : a.count) ?? 0;
	const whole = artists.reduce((sum, a) => sum + measure(a), 0) || 1;
	const both = new Map<string, number>();
	for (const a of artists)
		for (const g of new Set(a.genres)) if (g !== genre) both.set(g, (both.get(g) ?? 0) + measure(a));
	return [...both]
		.sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
		.slice(0, limit)
		.map(([name, sum], i) => ({ rank: i + 1, name, share: sum / whole }));
}

export const useGenreArtists = () => useTaggable();

/** False once it is known that the genre's page would be empty, so nothing should link to it. */
export function useHasArtists(genre: string): boolean {
	const { q, whole } = useTaggable(true);
	if (whole || !q.data || q.refreshing || q.old) return true;
	return q.data.some(hasGenre(genre));
}
