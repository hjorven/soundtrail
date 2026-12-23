/** The arithmetic behind a genre's page. */
import type { GenreDetail } from "../../shared/providers/types";
import { trailOf } from "./artist-core";

/** All plays of each step of the genre's line. Its first quarter began before the genre did, and counts whole. */
export function allPlaysOf(d: Pick<GenreDetail, "months" | "dataUntil" | "before">): number[] {
	const { counts, size } = trailOf({ ...d, months: d.months.map((m) => ({ key: m.key, count: m.of })) });
	if (size === 3) counts[0] += d.before ?? 0;
	return counts;
}
