/**
 * Genres of the plays in one window. A play counts once for every genre of its
 * artist, so a genre's share is a part of all plays, and the shares of all
 * genres can add up to more than 100%.
 */
import type { RankMode } from "../../settings/registry";
import type { ArtistRecord } from "../../types/play-event";
import { GENRE_PAIRS, type TopGenre } from "../types";
import { type Aggregate, type Counter, ranked } from "./aggregate";

export function genreStats(
	agg: Pick<Aggregate, "artists" | "plays" | "durationMs">,
	records: Map<string, Pick<ArtistRecord, "genres">>,
	rank: RankMode,
): { list: (TopGenre & { share: number })[]; tagged: number } {
	const measure = rank === "minutes" ? "ms" : "count";
	const whole = (rank === "minutes" ? agg.durationMs : agg.plays) || 1;
	const totals = new Map<string, Counter>();
	const artists: { genres: Set<string>; part: number }[] = [];
	let taggedPlays = 0;
	for (const a of agg.artists.values()) {
		// A set: an artist who has the same genre twice still played each song once.
		const genres = new Set(records.get(a.uri)?.genres ?? []);
		if (!genres.size) continue;
		taggedPlays += a.count;
		artists.push({ genres, part: a[measure] / whole });
		for (const g of genres) {
			const sum = totals.get(g) ?? { count: 0, ms: 0 };
			sum.count += a.count;
			sum.ms += a.ms;
			totals.set(g, sum);
		}
	}
	const order = ranked(
		[...totals].map(([name, sum]) => ({ name, ...sum })),
		rank,
		Number.MAX_SAFE_INTEGER,
	);
	const paired = order.slice(0, GENRE_PAIRS).map((g) => g.name);
	const both = (a: string, b: string) =>
		artists.reduce((sum, x) => (x.genres.has(a) && x.genres.has(b) ? sum + x.part : sum), 0);
	return {
		list: order.map((g, i) => ({
			rank: i + 1,
			name: g.name,
			count: g.count,
			durationMs: g.ms,
			share: g[measure] / whole,
			both:
				i < GENRE_PAIRS
					? Object.fromEntries(paired.filter((x) => x !== g.name).map((x) => [x, both(g.name, x)]))
					: undefined,
		})),
		tagged: taggedPlays / (agg.plays || 1),
	};
}
