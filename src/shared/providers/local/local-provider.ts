/**
 * Local provider: everything computed from the play history on this device.
 *
 * Two cached passes, both thrown away when anything writes new plays:
 *  - a window aggregate per period (top lists, hours, weekdays)
 *  - one all-time index (first time each artist was heard, daily totals)
 */
import { IS_WEB } from "../../constants/env";
import { t } from "../../i18n/i18n";
import { getSetting, type ProviderId } from "../../settings/registry";
import { allArtistRecords } from "../../storage/artists";
import { countTrackPlays } from "../../storage/play-events";
import type { ArtistRecord, PlayEvent } from "../../types/play-event";
import { dateKey, PERIOD_IDS, windowDays } from "../periods";
import {
	type ArtistDetail,
	type Buckets,
	type DayCount,
	isPlayableUri,
	type Provider,
	type QueryArgs,
	type Summary,
} from "../types";
import {
	type Aggregate,
	addRows,
	artistNameKey,
	emptyAggregate,
	isPlay,
	isStandIn,
	ranked,
	streakFrom,
} from "./aggregate";
import { readAlbum } from "./album-detail";
import { artistDetailOf, type ReadAll, readArtist } from "./artist-detail";
import { canTellNew, comparable, latest } from "./coverage";
import { rowsInHand, timelineOf } from "./daily";
import { genreDetailOf, readMonths, tracksOf } from "./genre-detail";
import { genreStats } from "./genre-stats";
import { emptyLog, habitsOf, knownDays, logPlay, type PlayLog } from "./habits";
import { daysLikeToday, MemoryLog } from "./memories";
import { historyStamp, knownUntil, oneHistory } from "./one-history";
import { playDots } from "./plays";
import { counted, leavesOutPrivate, privateStamp } from "./private-plays";
import { silences } from "./silence";
import { readTrack } from "./track-detail";

/**
 * Where the history comes from. The real source is IndexedDB; the demo
 * source is a generated year of sample plays held in memory.
 */
export interface HistoryStore {
	/** Changes whenever the rows do. */
	lastWriteAt(): string | number;
	forEachPlayEventChunk(
		start: number,
		end: number,
		onChunk: (rows: PlayEvent[]) => void | Promise<void>,
	): Promise<void>;
	recentPlayEvents(limit: number): Promise<PlayEvent[]>;
	countTrackPlays(trackUri: string, start?: number, end?: number): Promise<number>;
	allArtistRecords(): Promise<Map<string, ArtistRecord>>;
	/** When the newest entry started, where that is known without reading the rows. */
	newestStart?(): Promise<number | undefined>;
	/** Set when plays without a listening time are among the rows: up to when a day without a play had no music. */
	knownUntil?(): number | undefined;
}

const idbStore: HistoryStore = {
	...oneHistory,
	lastWriteAt: historyStamp,
	knownUntil,
	async countTrackPlays(uri, start = 0, end = Number.MAX_SAFE_INTEGER) {
		if (knownUntil() === undefined) return countTrackPlays(uri, start, end);
		let n = 0;
		await oneHistory.forEachPlayEventChunk(start, end, (rows) => {
			for (const e of rows) if (e.trackUri === uri && isPlay(e)) n++;
		});
		return n;
	},
	allArtistRecords,
};

interface AllTimeIndex {
	firstPlayAt: number | undefined;
	/** The newest entry, skips included: imported data says nothing about later days. */
	lastEntryAt: number | undefined;
	/** By `artistNameKey`, as the next one. */
	artistFirstSeen: Map<string, number>;
	/** The first real uri of each artist, for those with several. */
	artistUris: Map<string, string>;
	daily: Map<string, { count: number; ms: number }>;
	memories: MemoryLog;
	log: PlayLog;
}

export function makeHistoryProvider(store: HistoryStore, id: ProviderId, name: string): Provider {
	let cacheStamp = "";
	const windowCache = new Map<string, Promise<Aggregate>>();
	const artistCache = new Map<string, Promise<{ detail: ArtistDetail | null; uris: string[] }>>();
	const details = new Map<string, Promise<unknown>>();
	let indexCache: Promise<AllTimeIndex> | null = null;
	const inHand = rowsInHand(store);

	function freshCache(): void {
		const until = store.knownUntil?.();
		const stamp = `${store.lastWriteAt()}|${privateStamp()}|${until === undefined ? "" : dateKey(until)}`;
		if (stamp !== cacheStamp) {
			cacheStamp = stamp;
			windowCache.clear();
			artistCache.clear();
			details.clear();
			indexCache = null;
			inHand.drop();
		}
	}

	/** For the detail pages: they leave private sessions out themselves and still see where the data ends. */
	const readAll: ReadAll = Object.assign(
		(start: number, end: number, onChunk: (rows: PlayEvent[]) => void) =>
			store.forEachPlayEventChunk(start, end, onChunk),
		{ knownUntil: () => store.knownUntil?.() },
	);
	/** Every play has a listening time. */
	const timed = () => store.knownUntil?.() === undefined;
	const time = (ms: number) => (timed() ? ms : undefined);
	const readCounted: HistoryStore["forEachPlayEventChunk"] = (start, end, onChunk) =>
		store.forEachPlayEventChunk(start, end, (rows) => onChunk(counted(rows)));

	async function aggregateRange(start: number, upTo: number): Promise<Aggregate> {
		// Nothing comes after the newest entry, so a window up to now stays the same pass while time goes on.
		const newest = await store.newestStart?.();
		const end = newest === undefined ? upTo : Math.min(upTo, Math.max(start, newest + 1));
		freshCache();
		const key = `${start}:${end}`;
		let p = windowCache.get(key);
		if (!p) {
			p = (async () => {
				const agg = emptyAggregate();
				const leavesOut = leavesOutPrivate();
				const [{ artistUris }] = await Promise.all([
					allTimeIndex(),
					inHand.each(start, end, (rows) => addRows(agg, rows, leavesOut)),
				]);
				// Genres hang on the uri. With the same one in every period, an artist's genres don't change with it.
				for (const a of agg.artists.values()) a.uri = artistUris.get(a.key) ?? a.uri;
				return agg;
			})();
			p.catch(() => windowCache.delete(key));
			// Windows end at "now", so keys rarely repeat; keep the map small.
			if (windowCache.size > 16) windowCache.delete(windowCache.keys().next().value as string);
			windowCache.set(key, p);
		}
		return p;
	}

	/** One pass per song or album and day: the page asks again when covers come in. */
	function detailOf<T>(id: string[], read: () => Promise<T>): Promise<T> {
		freshCache();
		const key = JSON.stringify([...id, dateKey(Date.now())]);
		const p = (details.get(key) as Promise<T> | undefined) ?? read();
		details.set(key, p);
		p.catch(() => details.delete(key));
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

	/** The index with how far the data reaches now: ListenBrainz can have been asked again without a new play. */
	async function allTimeIndex(): Promise<AllTimeIndex> {
		const idx = await wholeIndex();
		return { ...idx, lastEntryAt: latest(idx.lastEntryAt, store.knownUntil?.()) };
	}

	function wholeIndex(): Promise<AllTimeIndex> {
		freshCache();
		if (!indexCache) {
			indexCache = (async () => {
				const idx: AllTimeIndex = {
					firstPlayAt: undefined,
					lastEntryAt: undefined,
					artistFirstSeen: new Map(),
					artistUris: new Map(),
					daily: new Map(),
					memories: new MemoryLog(),
					log: emptyLog(),
				};
				const leavesOut = leavesOutPrivate();
				await store.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
					for (const e of rows) {
						idx.lastEntryAt = e.startedAt;
						if (!isPlay(e) || (leavesOut && e.incognito)) continue;
						idx.firstPlayAt ??= e.startedAt;
						idx.memories.add(e);
						const ak = artistNameKey(e.artistName);
						if (!idx.artistFirstSeen.has(ak)) idx.artistFirstSeen.set(ak, e.startedAt);
						if (!isStandIn(e.artistUri) && !idx.artistUris.has(ak)) idx.artistUris.set(ak, e.artistUri);
						logPlay(idx.log, e);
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
		rankByMinutes: timed,

		async summary(a): Promise<Summary> {
			const [agg, idx] = await Promise.all([forWindow(a), allTimeIndex()]);
			const { window: win, previous, dataUntil, lastEntryAt } = comparable(a.window, idx);
			const prev = previous && (await aggregateRange(previous.start, stableEnd(previous.end)));
			const canTell = canTellNew(a.window, idx.firstPlayAt);
			let newArtists: number | undefined = canTell ? 0 : undefined;
			for (const r of canTell ? agg.artists.values() : []) {
				const first = idx.artistFirstSeen.get(r.key);
				if (newArtists !== undefined && first !== undefined && first >= a.window.start) newArtists++;
			}
			const genres = await store.allArtistRecords().then(
				(records) => genreStats(agg, records, a.rank),
				() => undefined,
			);
			const topGenre = genres?.list[0];
			const total = agg.plays + agg.skips;
			return {
				plays: agg.plays,
				privatePlays: agg.privatePlays,
				durationMs: time(agg.durationMs),
				previousDurationMs: prev && time(prev.durationMs),
				previousPlays: prev?.plays,
				uniqueTracks: agg.tracks.size,
				uniqueArtists: agg.artists.size,
				newArtists,
				activeDays: agg.days.size,
				windowDays: windowDays(win, idx.firstPlayAt),
				knownDays: idx.firstPlayAt === undefined ? undefined : knownDays(win, idx.firstPlayAt),
				firstPlayAt: a.window.id === "all-time" ? idx.firstPlayAt : undefined,
				dataUntil,
				lastEntryAt,
				streak: streakFrom(new Set(idx.daily.keys()), Date.now()),
				streakToday: idx.daily.has(dateKey(Date.now())),
				// ListenBrainz has no skips, so they would be a share of something else.
				skipRate: timed() ? (total ? agg.skips / total : 0) : undefined,
				topGenre: topGenre && {
					name: topGenre.name,
					share: topGenre.share,
					playShare: (topGenre.count ?? 0) / (agg.plays || 1),
					tagged: genres?.tagged,
				},
			};
		},

		async topTracks(a) {
			const agg = await forList(a);
			const tracks =
				a.genre === undefined ? agg.tracks.values() : tracksOf(agg, await store.allArtistRecords(), a.genre);
			return ranked(tracks, a.rank, a.limit).map((t, i) => ({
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
				durationMs: time(t.ms),
			}));
		},

		async topArtists(a) {
			const [agg, records] = await Promise.all([forList(a), store.allArtistRecords()]);
			return ranked(agg.artists.values(), a.rank, a.limit).map((r, i) => {
				const rec = records.get(r.uri);
				return {
					rank: i + 1,
					key: r.key,
					uri: r.uri,
					name: r.name,
					count: r.count,
					durationMs: time(r.ms),
					image: rec?.imageUrl ?? undefined,
					genres: rec?.genres,
				};
			});
		},

		async topAlbums(a) {
			return ranked((await forList(a)).albums.values(), a.rank, a.limit).map((r, i) => ({
				rank: i + 1,
				key: r.key,
				uri: r.uri,
				name: r.name,
				artistName: r.artistName,
				image: r.image,
				trackUri: r.trackUri,
				count: r.count,
				durationMs: time(r.ms),
			}));
		},

		async topGenres(a) {
			const [agg, records] = await Promise.all([forWindow(a), store.allArtistRecords()]);
			return genreStats(agg, records, a.rank).list.slice(0, a.limit);
		},

		async recent({ limit }) {
			let rows: PlayEvent[];
			let plays: PlayEvent[];
			// Skips and private sessions can fill the newest rows: look further back until there are enough.
			for (let n = limit * 2; ; n *= 4) {
				rows = await store.recentPlayEvents(n);
				plays = counted(rows).filter(isPlay);
				if (plays.length >= limit || rows.length < n) break;
			}
			const quiet = silences(rows, new Set(plays));
			return plays.slice(0, limit).map((e) => ({
				uri: e.trackUri,
				name: e.trackName,
				artistName: e.artistName,
				albumName: e.albumName || undefined,
				image: e.albumArt,
				playedAt: e.startedAt,
				silence: quiet.get(e),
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

		async artistDetail({ name }) {
			freshCache();
			const key = `${name.trim().toLowerCase()}|${dateKey(Date.now())}`;
			let p = artistCache.get(key);
			if (!p) {
				p = readArtist(readAll, name).then((h) => ({
					detail: artistDetailOf(h),
					uris: [...new Set(h.plays.map((e) => e.artistUri))],
				}));
				p.catch(() => artistCache.delete(key));
				artistCache.set(key, p);
			}
			// Photo and genres come in later than the plays, so they are read every time.
			const [{ detail, uris }, records] = await Promise.all([p, store.allArtistRecords()]);
			if (!detail) return null;
			const known = uris.flatMap((uri) => records.get(uri) ?? []);
			return {
				...detail,
				uri: uris.find(isPlayableUri),
				image: known.find((r) => r.imageUrl)?.imageUrl ?? undefined,
				genres: known.find((r) => r.genres.length)?.genres,
			};
		},

		trackDetail: (a) => detailOf(["track", a.name, a.artist], () => readTrack(readAll, a)),
		albumDetail: (a) => detailOf(["album", a.name, a.artist], () => readAlbum(readAll, a)),

		async genreDetail({ name }) {
			const [all, records] = await Promise.all([
				detailOf(["months"], () => readMonths(readAll)),
				store.allArtistRecords(),
			]);
			return genreDetailOf(all, records, name);
		},

		async habits(a) {
			const [idx, records] = await Promise.all([allTimeIndex(), store.allArtistRecords()]);
			return habitsOf(a.window, a.rank, idx, { aggregate: (from, to) => aggregateRange(from, stableEnd(to)), records });
		},

		async playDots(a) {
			const read = (from: number, to: number) => aggregateRange(from, stableEnd(to));
			const { rank, limit } = a;
			return playDots(a.window, await allTimeIndex(), read, { rank, limit, weekStart: getSetting("weekStart") });
		},

		timeline: async () => timelineOf(await allTimeIndex()),

		getReady: () => {
			freshCache();
			return inHand.take();
		},

		async playCount({ track, window }) {
			const [start, end] = [window?.start ?? 0, window?.end ?? Number.MAX_SAFE_INTEGER];
			if (!leavesOutPrivate()) return store.countTrackPlays(track.uri, start, end);
			let n = 0;
			await readCounted(start, end, (rows) => {
				for (const e of rows) if (e.trackUri === track.uri && isPlay(e)) n++;
			});
			return n;
		},
	};
}

const NAME = IS_WEB ? t("Spotify export") : "Local";
export const localProvider: Provider = makeHistoryProvider(idbStore, "local", NAME);
Object.defineProperty(localProvider, "name", {
	get: () => (knownUntil() === undefined ? NAME : t("Spotify export and ListenBrainz")),
});
