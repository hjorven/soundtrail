/**
 * Local provider: everything computed from the play history on this device.
 *
 * Two cached passes, both thrown away when anything writes new plays:
 *  - a window aggregate per period (top lists, hours, weekdays)
 *  - one all-time index (first time each artist was heard, daily totals)
 */
import { IS_WEB } from "../../constants/env";
import { t } from "../../i18n/i18n";
import type { ProviderId } from "../../settings/registry";
import { allArtistRecords } from "../../storage/artists";
import { countTrackPlays, forEachPlayEventChunk, lastWriteAt, recentPlayEvents } from "../../storage/play-events";
import type { ArtistRecord, PlayEvent } from "../../types/play-event";
import { dateKey, PERIOD_IDS, windowDays } from "../periods";
import type { ArtistDetail, Buckets, DayCount, Provider, QueryArgs, Summary } from "../types";
import {
	type Aggregate,
	addRows,
	artistKey,
	artistNameKey,
	emptyAggregate,
	isPlay,
	ranked,
	streakFrom,
} from "./aggregate";
import { canTellNew, comparable } from "./coverage";
import { genreStats } from "./genre-stats";
import { daysLikeToday, MemoryLog } from "./memories";

/**
 * Where the history comes from. The real source is IndexedDB; the demo
 * source is a generated year of sample plays held in memory.
 */
export interface HistoryStore {
	lastWriteAt(): number;
	forEachPlayEventChunk(
		start: number,
		end: number,
		onChunk: (rows: PlayEvent[]) => void | Promise<void>,
	): Promise<void>;
	recentPlayEvents(limit: number): Promise<PlayEvent[]>;
	countTrackPlays(trackUri: string, start?: number, end?: number): Promise<number>;
	allArtistRecords(): Promise<Map<string, ArtistRecord>>;
}

const idbStore: HistoryStore = {
	lastWriteAt,
	forEachPlayEventChunk: (start, end, onChunk) => forEachPlayEventChunk(start, end, onChunk),
	recentPlayEvents,
	countTrackPlays,
	allArtistRecords,
};

interface AllTimeIndex {
	firstPlayAt: number | undefined;
	/** The newest entry, skips included: imported data says nothing about later days. */
	lastEntryAt: number | undefined;
	artistFirstSeen: Map<string, number>;
	daily: Map<string, { count: number; ms: number }>;
	memories: MemoryLog;
}

export function makeHistoryProvider(store: HistoryStore, id: ProviderId, name: string): Provider {
	let cacheStamp = -1;
	const windowCache = new Map<string, Promise<Aggregate>>();
	const artistCache = new Map<string, Promise<ArtistDetail | null>>();
	let indexCache: Promise<AllTimeIndex> | null = null;

	function freshCache(): void {
		const stamp = store.lastWriteAt();
		if (stamp !== cacheStamp) {
			cacheStamp = stamp;
			windowCache.clear();
			artistCache.clear();
			indexCache = null;
		}
	}

	function aggregateRange(start: number, end: number): Promise<Aggregate> {
		freshCache();
		const key = `${start}:${end}`;
		let p = windowCache.get(key);
		if (!p) {
			p = (async () => {
				const agg = emptyAggregate();
				await store.forEachPlayEventChunk(start, end, (rows) => addRows(agg, rows));
				return agg;
			})();
			p.catch(() => windowCache.delete(key));
			// Windows end at "now", so keys rarely repeat; keep the map small.
			if (windowCache.size > 16) windowCache.delete(windowCache.keys().next().value as string);
			windowCache.set(key, p);
		}
		return p;
	}

	/** Windows ending at "now" change every millisecond; round so widgets share one pass. */
	function stableEnd(end: number): number {
		return Math.ceil(end / 60_000) * 60_000;
	}

	const forWindow = (a: QueryArgs) => aggregateRange(a.window.start, stableEnd(a.window.end));

	/** For the top lists: a list asked for only to compare with is empty when there is nothing fair to compare. */
	async function forList(a: QueryArgs): Promise<Aggregate> {
		const { comparedWith: now, start, end } = a.window;
		if (!now) return forWindow(a);
		const { previous } = comparable({ id: a.window.id, ...now, previous: { start, end } }, await allTimeIndex());
		return previous ? aggregateRange(previous.start, stableEnd(previous.end)) : emptyAggregate();
	}

	function allTimeIndex(): Promise<AllTimeIndex> {
		freshCache();
		if (!indexCache) {
			indexCache = (async () => {
				const idx: AllTimeIndex = {
					firstPlayAt: undefined,
					lastEntryAt: undefined,
					artistFirstSeen: new Map(),
					daily: new Map(),
					memories: new MemoryLog(),
				};
				await store.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
					for (const e of rows) {
						idx.lastEntryAt = e.startedAt;
						if (!isPlay(e)) continue;
						idx.firstPlayAt ??= e.startedAt;
						idx.memories.add(e);
						const ak = artistKey(e);
						if (!idx.artistFirstSeen.has(ak)) idx.artistFirstSeen.set(ak, e.startedAt);
						const k = dateKey(e.startedAt);
						const d = idx.daily.get(k);
						if (d) {
							d.count++;
							d.ms += e.playedMs || 0;
						} else idx.daily.set(k, { count: 1, ms: e.playedMs || 0 });
					}
				});
				return idx;
			})();
			indexCache.catch(() => {
				indexCache = null;
			});
		}
		return indexCache;
	}

	return {
		id,
		// In the browser nothing is tracked; this source holds imported history.
		name,
		periods: [...PERIOD_IDS],
		perItemCounts: () => true,
		rankByMinutes: () => true,

		async summary(a): Promise<Summary> {
			const [agg, idx] = await Promise.all([forWindow(a), allTimeIndex()]);
			const { window: win, previous, dataUntil } = comparable(a.window, idx);
			const prev = previous && (await aggregateRange(previous.start, stableEnd(previous.end)));
			const canTell = canTellNew(a.window, idx.firstPlayAt);
			let newArtists: number | undefined = canTell ? 0 : undefined;
			for (const r of canTell ? agg.artists.values() : []) {
				// Imported rows of this artist are indexed under its name, not its uri.
				const first = Math.min(
					idx.artistFirstSeen.get(r.key) ?? Number.POSITIVE_INFINITY,
					idx.artistFirstSeen.get(artistNameKey(r.name)) ?? Number.POSITIVE_INFINITY,
				);
				if (newArtists !== undefined && first !== Number.POSITIVE_INFINITY && first >= a.window.start) newArtists++;
			}
			const genres = await store.allArtistRecords().then(
				(records) => genreStats(agg, records, a.rank),
				() => undefined,
			);
			const topGenre = genres?.list[0];
			const total = agg.plays + agg.skips;
			return {
				plays: agg.plays,
				durationMs: agg.durationMs,
				previousDurationMs: prev?.durationMs,
				previousPlays: prev?.plays,
				uniqueTracks: agg.tracks.size,
				uniqueArtists: agg.artists.size,
				newArtists,
				activeDays: agg.days.size,
				windowDays: windowDays(win, idx.firstPlayAt),
				firstPlayAt: a.window.id === "all-time" ? idx.firstPlayAt : undefined,
				dataUntil,
				streak: streakFrom(new Set(idx.daily.keys()), Date.now()),
				streakToday: idx.daily.has(dateKey(Date.now())),
				skipRate: total ? agg.skips / total : 0,
				topGenre: topGenre && {
					name: topGenre.name,
					share: topGenre.share,
					playShare: (topGenre.count ?? 0) / (agg.plays || 1),
					tagged: genres?.tagged,
				},
			};
		},

		async topTracks(a) {
			return ranked((await forList(a)).tracks.values(), a.rank, a.limit).map((t, i) => ({
				rank: i + 1,
				key: t.key,
				uri: t.uri,
				name: t.name,
				artistName: t.artistName,
				artistUri: t.artistUri,
				albumName: t.albumName,
				albumUri: t.albumUri,
				image: t.image,
				count: t.count,
				durationMs: t.ms,
			}));
		},

		async topArtists(a) {
			const [agg, records] = await Promise.all([forList(a), store.allArtistRecords()]);
			return ranked(agg.artists.values(), a.rank, a.limit).map((r, i) => {
				const rec = records.get(r.uri);
				return {
					rank: i + 1,
					uri: r.uri,
					name: r.name,
					count: r.count,
					durationMs: r.ms,
					image: rec?.imageUrl ?? undefined,
					genres: rec?.genres,
				};
			});
		},

		async topAlbums(a) {
			return ranked((await forList(a)).albums.values(), a.rank, a.limit).map((r, i) => ({
				rank: i + 1,
				uri: r.uri,
				name: r.name,
				artistName: r.artistName,
				image: r.image,
				trackUri: r.trackUri,
				count: r.count,
				durationMs: r.ms,
			}));
		},

		async topGenres(a) {
			const [agg, records] = await Promise.all([forWindow(a), store.allArtistRecords()]);
			return genreStats(agg, records, a.rank).list.slice(0, a.limit);
		},

		async recent({ limit }) {
			const rows = await store.recentPlayEvents(limit * 2);
			return rows
				.filter(isPlay)
				.slice(0, limit)
				.map((e) => ({
					uri: e.trackUri,
					name: e.trackName,
					artistName: e.artistName,
					albumName: e.albumName || undefined,
					image: e.albumArt,
					playedAt: e.startedAt,
				}));
		},

		async hourly(a): Promise<Buckets> {
			const agg = await forWindow(a);
			return { counts: agg.hourCounts, durationMs: agg.hourMs };
		},

		async weekday(a): Promise<Buckets> {
			const agg = await forWindow(a);
			return { counts: agg.weekdayCounts, durationMs: agg.weekdayMs };
		},

		async daily({ days }): Promise<DayCount[]> {
			const idx = await allTimeIndex();
			const out: DayCount[] = [];
			const today = new Date();
			for (let i = days - 1; i >= 0; i--) {
				const key = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i).getTime());
				const d = idx.daily.get(key);
				out.push({ date: key, count: d?.count ?? 0, durationMs: d?.ms ?? 0 });
			}
			return out;
		},

		async memories() {
			const { firstPlayAt, daily, memories } = await allTimeIndex();
			if (firstPlayAt === undefined) return { days: [] };
			return { days: daysLikeToday(daily, firstPlayAt, Date.now()), milestone: memories.milestone(Date.now()) };
		},

		async yearNews({ window: w }) {
			const [agg, idx] = await Promise.all([aggregateRange(w.start, stableEnd(w.end)), allTimeIndex()]);
			return idx.memories.yearNews(w, agg.artists.values(), canTellNew(w, idx.firstPlayAt));
		},

		artistDetail({ name }) {
			freshCache();
			const want = name.trim().toLowerCase();
			let p = artistCache.get(want);
			if (!p) {
				p = (async () => {
					let plays = 0;
					let ms = 0;
					let first: number | undefined;
					let last: number | undefined;
					const months = new Map<string, number>();
					const tracks = new Map<
						string,
						{ uri: string; name: string; count: number; image?: string; albumName?: string }
					>();
					await store.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
						for (const e of rows) {
							if (e.artistName.toLowerCase() !== want) continue;
							if (!isPlay(e)) continue;
							ms += e.playedMs;
							plays++;
							if (first === undefined || e.startedAt < first) first = e.startedAt;
							if (last === undefined || e.startedAt > last) last = e.startedAt;
							const key = dateKey(e.startedAt).slice(0, 7);
							months.set(key, (months.get(key) ?? 0) + 1);
							const tk = e.trackName.toLowerCase();
							const t = tracks.get(tk);
							if (t) t.count++;
							else
								tracks.set(tk, {
									uri: e.trackUri,
									name: e.trackName,
									count: 1,
									image: e.albumArt,
									albumName: e.albumName || undefined,
								});
						}
					});
					if (!plays || first === undefined) return null;
					// Every month from the first play to now, so quiet months show as gaps.
					const out: { key: string; count: number }[] = [];
					const at = new Date(first);
					let y = at.getFullYear();
					let m = at.getMonth();
					const now = new Date();
					const stop = now.getFullYear() * 12 + now.getMonth();
					while (y * 12 + m <= stop) {
						const key = `${y}-${String(m + 1).padStart(2, "0")}`;
						out.push({ key, count: months.get(key) ?? 0 });
						m++;
						if (m === 12) {
							m = 0;
							y++;
						}
					}
					return {
						plays,
						durationMs: ms,
						firstPlayAt: first,
						lastPlayAt: last,
						months: out,
						tracks: [...tracks.values()].sort((a, b) => b.count - a.count).slice(0, 10),
					};
				})();
				p.catch(() => artistCache.delete(want));
				artistCache.set(want, p);
			}
			return p;
		},

		async playCount({ track, window }) {
			return store.countTrackPlays(track.uri, window?.start ?? 0, window?.end ?? Number.MAX_SAFE_INTEGER);
		},
	};
}

export const localProvider: Provider = makeHistoryProvider(idbStore, "local", IS_WEB ? t("Spotify export") : "Local");
