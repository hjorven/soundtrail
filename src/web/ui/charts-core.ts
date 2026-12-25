/** World charts: which of a chart's entries are among your own plays. */
import { looseName, mainArtist, titleParts } from "../../shared/enrichment/art-match";
import type { ChartKind, ChartRow } from "../../shared/providers/statsfm/charts";

/** An entry of your own list, as every source gives it. */
export interface Own {
	rank: number;
	uri?: string;
	name: string;
	artistName?: string;
	count?: number;
	id?: string;
}

export interface Known {
	/** Your best placed release of it. */
	own: Own;
	/** The plays of all its releases; undefined when the source doesn't count them. */
	count?: number;
}

/** Without "Remastered" or "Deluxe", so any release of a song or an album counts. A live recording is its own. */
function titleKey(name: string): string {
	const { core, live } = titleParts(name);
	return `${live ? "live:" : ""}${looseName(core)}`;
}

/**
 * Everything an entry goes by. Sources credit differently: an export names one artist, stats.fm joins
 * them with commas, others write "feat.". A shared title and one shared artist make it the same.
 */
function keysOf(kind: ChartKind, x: { uri?: string; name: string }, credits: string[]): Set<string> {
	const keys = new Set<string>();
	if (x.uri) keys.add(x.uri);
	if (kind === "artists") return keys.add(looseName(x.name));
	const title = titleKey(x.name);
	for (const credit of credits) {
		keys.add(`${title}|${looseName(credit)}`);
		keys.add(`${title}|${looseName(mainArtist(credit))}`);
	}
	return keys;
}

/** For each row of the chart what you have of it. `own`: your list, best first. */
export function knownOf(kind: ChartKind, chart: ChartRow[], own: Own[]): (Known | undefined)[] {
	const byKey = new Map<string, Own[]>();
	for (const x of own) {
		const credit = x.artistName ?? "";
		for (const key of keysOf(kind, x, [credit, ...credit.split(", ")])) {
			const same = byKey.get(key);
			if (same) same.push(x);
			else byKey.set(key, [x]);
		}
	}
	return chart.map((row) => {
		const found = new Set<Own>();
		for (const key of keysOf(kind, row, row.artists ?? [])) for (const x of byKey.get(key) ?? []) found.add(x);
		if (found.size === 0) return undefined;
		const all = [...found].sort((a, b) => a.rank - b.rank);
		const counted = all.some((x) => x.count !== undefined);
		return { own: all[0], count: counted ? all.reduce((sum, x) => sum + (x.count ?? 0), 0) : undefined };
	});
}
