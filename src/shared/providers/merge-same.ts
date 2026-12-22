/**
 * Online services can list one thing twice: a song under the id of its single and of its album,
 * or with and without an id. Such rows are counted as one here, as the imported history does.
 */
import type { RankMode } from "../settings/registry";
import type { TopTrack } from "./types";

interface Row {
	rank: number;
	uri: string;
	name: string;
	artistName?: string;
	image?: string;
	count?: number;
	durationMs?: number;
}

/**
 * How many rows to ask a service for, however few are shown: the second entry of a song can be
 * far down, and a short list has to show the same number of plays as a long one.
 */
export const LIST_DEPTH = 200;

const nameOf = (r: Row) => `${r.name.trim().toLowerCase()}|${(r.artistName ?? "").trim().toLowerCase()}`;

const add = (a: number | undefined, b: number | undefined) =>
	a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);

/** Rows that share one of their `ids` become one, which looks like the first of them. Ranked again, then cut. */
function merge<T extends Row>(rows: T[], a: { rank: RankMode; limit: number }, ids: (r: T) => string[]): T[] {
	const groups = new Map<string, { row: T; ids: Set<string> }>();
	for (const r of rows) {
		const mine = { row: { ...r }, ids: new Set(ids(r)) };
		// Two rows can turn out to be the same only now, so there may be more than one.
		const same = [...new Set([...mine.ids].flatMap((id) => groups.get(id) ?? []))];
		const [into, ...others] = [...same, mine].sort((x, y) => x.row.rank - y.row.rank);
		for (const { row, ids: more } of others) {
			into.row.count = add(into.row.count, row.count);
			into.row.durationMs = add(into.row.durationMs, row.durationMs);
			into.row.image ??= row.image;
			for (const id of more) into.ids.add(id);
		}
		for (const id of into.ids) groups.set(id, into);
	}
	const by = (r: T) => (a.rank === "minutes" ? r.durationMs : r.count) ?? 0;
	return [...new Set(groups.values())]
		.map((g) => g.row)
		.sort((x, y) => by(y) - by(x))
		.slice(0, a.limit)
		.map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Songs are the same by id, or by title and artist. */
export const mergeTracks = (rows: TopTrack[], a: { rank: RankMode; limit: number }): TopTrack[] =>
	merge(rows, a, (r) => (r.uri ? [r.uri, nameOf(r)] : [nameOf(r)])).map((r) => ({ ...r, key: `song:${nameOf(r)}` }));

/** Artists and albums can share a name, so it only counts where there is no id. */
export const mergeSame = <T extends Row>(rows: T[], a: { rank: RankMode; limit: number }): T[] =>
	merge(rows, a, (r) => [r.uri || nameOf(r)]);
