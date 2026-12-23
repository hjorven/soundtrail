/**
 * Last.fm through the provider contract.
 *
 * Top lists use the weekly chart methods, which accept any from/to window;
 * all time uses the overall top lists. Last.fm has no listening time, so it
 * ranks by plays only. Hour/weekday/heatmap data comes from paging through
 * scrobbles, capped so a big library doesn't fire hundreds of requests; the
 * result is marked partial when the cap is hit. Totals (the period, each
 * month) are one small request each and always complete.
 */

import { t } from "../../i18n/i18n";
import { withSpotify } from "../../spotify/resolve";
import { knownDays, STYLE_DAYS } from "../local/habits";
import { dayInYear } from "../local/memories";
import { mergeSame, mergeTracks } from "../merge-same";
import { once } from "../once";
import { PERIOD_IDS, windowDays } from "../periods";
import { bucketCounts, dayCounts, monthsOf } from "../play-days";
import { PlayLog, type PlaySource, type PlaySpan } from "../play-log";
import type { Buckets, DayCount, MonthCount, Provider, QueryArgs, RecentPlay } from "../types";
import {
	asArray,
	type LastFmConfig,
	type LfmAlbum,
	type LfmArtist,
	type LfmTrack,
	lfmArtistName,
	lfmCall,
	lfmCount,
	lfmImage,
	oldestScrobble,
	readLastFmConfig,
} from "./client";

const PAGE_SIZE = 200;

export const MAX_PAGES = 15;

function cfg(): LastFmConfig {
	const c = readLastFmConfig();
	if (!c) throw new Error(t("Last.fm isn't connected"));
	return c;
}

const sec = (ms: number) => Math.floor(ms / 1000);
const count = (s: string | undefined) => Number.parseInt(s ?? "", 10) || 0;
const isAllTime = (a: QueryArgs) => a.window.id === "all-time";
const win = (a: QueryArgs) => ({ from: sec(Math.max(0, a.window.start)), to: sec(a.window.end) });

/** A call several widgets make: the summary and the artist list share one chart, all share the totals. */
const shared: typeof lfmCall = (method, params, c, signal) =>
	once(
		`lastfm|${c.username}|${c.apiKey}|${method}|${JSON.stringify(params)}`,
		() => lfmCall(method, params, c),
		signal,
	);

/** Scrobbles in [from, to): one small request, whatever the size of the library. */
function totalIn(from: number, to: number, signal?: AbortSignal): Promise<number> {
	return shared<{ recenttracks?: { "@attr"?: { total?: string } } }>(
		"user.getrecenttracks",
		{ from, to, limit: 1 },
		cfg(),
		signal,
	).then((r) => lfmCount(r.recenttracks?.["@attr"]?.total));
}

type Scrobble = { at: number };
type RecentPage = {
	recenttracks?: { track?: LfmTrack | LfmTrack[]; "@attr"?: { total?: string; totalPages?: string } };
};

/**
 * Pages count back from one fixed moment, so new plays don't move them. Late ones, from before that
 * moment, still do; the total tells by how many.
 */
const scrobblePages = (c: LastFmConfig): PlaySource<Scrobble> => ({
	maxPages: MAX_PAGES,
	pageSize: PAGE_SIZE,
	async load({ anchor, bottom, from, page, room }) {
		// After the first page, guess from the pace so far how many are needed, a few at a time:
		// Last.fm allows roughly 5 requests a second per key.
		const guess = page ? Math.ceil(((bottom - from) * page) / Math.max(1, anchor - bottom)) : 1;
		const pages = Math.min(Math.max(guess, 1), 4, room);
		const got = await Promise.all(
			Array.from({ length: pages }, (_, i) =>
				lfmCall<RecentPage>("user.getrecenttracks", { from: 1, to: anchor, limit: PAGE_SIZE, page: page + 1 + i }, c),
			),
		);
		const total = lfmCount(got[0].recenttracks?.["@attr"]?.totalPages);
		return {
			// A playing track has no date yet and isn't a scrobble.
			plays: got
				.flatMap((pg) => asArray(pg.recenttracks?.track))
				.filter((x) => x.date?.uts && x["@attr"]?.nowplaying !== "true")
				.map((x) => ({ at: Number(x.date?.uts) })),
			pages,
			end: page + pages >= total,
			total: count(got[0].recenttracks?.["@attr"]?.total) || undefined,
		};
	},
});

let log: { key: string; log: PlayLog<Scrobble> } | undefined;

function scrobbles(from: number, to: number, signal?: AbortSignal): Promise<PlaySpan<Scrobble>> {
	const c = cfg();
	const key = `${c.username}|${c.apiKey}`;
	if (log?.key !== key) log = { key, log: new PlayLog(scrobblePages(c)) };
	return log.log.read(from, to, signal);
}

async function buckets(a: QueryArgs, kind: "hour" | "weekday"): Promise<Buckets> {
	const w = win(a);
	const span = await scrobbles(w.from, w.to, a.signal);
	const counts = bucketCounts(span.plays, kind);
	const out: Buckets = { counts, durationMs: counts.map(() => 0), partial: span.partial };
	if (span.partial) {
		// Only to say how much is missing; without it the note names the date alone.
		const total = await totalIn(w.from, w.to, a.signal).catch(() => undefined);
		out.coverage = { since: span.since * 1000, plays: span.plays.length, total };
	}
	return out;
}

/** Plays on a finished day, kept for this visit: the refresh every few minutes needn't ask again. */
const pastDays = new Map<string, Promise<number>>();

function pastDay(from: number, to: number): Promise<number> {
	const c = cfg();
	const key = `${c.username}|${c.apiKey}|${from}`;
	let p = pastDays.get(key);
	if (!p) {
		p = totalIn(from, to);
		p.catch(() => pastDays.delete(key));
		pastDays.set(key, p);
	}
	return p;
}

const userInfo = (signal?: AbortSignal) =>
	shared<{ user?: { artist_count?: string; registered?: { unixtime?: string } } }>("user.getinfo", {}, cfg(), signal);

export const lastFmProvider: Provider = {
	id: "lastfm",
	name: "Last.fm",
	periods: [...PERIOD_IDS],
	perItemCounts: () => true,
	rankByMinutes: () => false,

	async summary(a) {
		const c = cfg();
		const w = win(a);
		// A period too short for a listening style doesn't need to know where the scrobbles begin.
		const long = isAllTime(a) || windowDays(a.window) >= STYLE_DAYS;
		const [plays, first, info] = await Promise.all([
			totalIn(w.from, w.to, a.signal),
			long ? oldestScrobble(c).catch(() => undefined) : undefined,
			isAllTime(a)
				? userInfo(a.signal).then(({ user }) => ({
						artists: count(user?.artist_count) || undefined,
						since: count(user?.registered?.unixtime) * 1000 || undefined,
					}))
				: shared<{ weeklyartistchart: { artist: LfmArtist[] } }>("user.getweeklyartistchart", w, c, a.signal).then(
						(r) => ({ artists: asArray(r.weeklyartistchart.artist).length, since: undefined }),
					),
		]);
		return {
			plays,
			uniqueArtists: info.artists,
			windowDays: windowDays(a.window, first ?? 0),
			knownDays: first && !isAllTime(a) ? knownDays(a.window, first) : undefined,
			// The day the account was made stands in when the oldest scrobble can't be asked for.
			firstPlayAt: isAllTime(a) ? (first ?? info.since) : undefined,
		};
	},

	async topTracks(a) {
		const c = cfg();
		const items = isAllTime(a)
			? asArray(
					(
						await shared<{ toptracks: { track: LfmTrack[] } }>(
							"user.gettoptracks",
							{ period: "overall", limit: a.limit },
							c,
							a.signal,
						)
					).toptracks.track,
				)
			: asArray(
					(await shared<{ weeklytrackchart: { track: LfmTrack[] } }>("user.getweeklytrackchart", win(a), c, a.signal))
						.weeklytrackchart.track,
				);
		return withSpotify(
			"track",
			mergeTracks(
				items.map((t, i) => ({
					rank: i + 1,
					uri: "",
					name: t.name,
					artistName: lfmArtistName(t.artist),
					image: lfmImage(t.image),
					count: count(t.playcount),
				})),
				a,
			),
		);
	},

	async topArtists(a) {
		const c = cfg();
		const items = isAllTime(a)
			? asArray(
					(
						await shared<{ topartists: { artist: LfmArtist[] } }>(
							"user.gettopartists",
							{ period: "overall", limit: a.limit },
							c,
							a.signal,
						)
					).topartists.artist,
				)
			: asArray(
					(
						await shared<{ weeklyartistchart: { artist: LfmArtist[] } }>(
							"user.getweeklyartistchart",
							win(a),
							c,
							a.signal,
						)
					).weeklyartistchart.artist,
				);
		return withSpotify(
			"artist",
			mergeSame(
				items.map((r, i) => ({
					rank: i + 1,
					uri: "",
					name: r.name,
					image: lfmImage(r.image),
					count: count(r.playcount),
				})),
				a,
			),
		);
	},

	async topAlbums(a) {
		const c = cfg();
		const items = isAllTime(a)
			? asArray(
					(
						await shared<{ topalbums: { album: LfmAlbum[] } }>(
							"user.gettopalbums",
							{ period: "overall", limit: a.limit },
							c,
							a.signal,
						)
					).topalbums.album,
				)
			: asArray(
					(await shared<{ weeklyalbumchart: { album: LfmAlbum[] } }>("user.getweeklyalbumchart", win(a), c, a.signal))
						.weeklyalbumchart.album,
				);
		return withSpotify(
			"album",
			mergeSame(
				items.map((r, i) => ({
					rank: i + 1,
					uri: "",
					name: r.name,
					artistName: lfmArtistName(r.artist),
					image: lfmImage(r.image),
					count: count(r.playcount),
				})),
				a,
			),
		);
	},

	async recent({ limit, signal }): Promise<RecentPlay[]> {
		const r = await lfmCall<{ recenttracks: { track: LfmTrack[] } }>(
			"user.getrecenttracks",
			{ limit: limit + 1 },
			cfg(),
			signal,
		);
		return withSpotify(
			"track",
			asArray(r.recenttracks.track)
				.filter((t) => t.date?.uts)
				.slice(0, limit)
				.map((t) => ({
					uri: "",
					name: t.name,
					artistName: lfmArtistName(t.artist),
					image: lfmImage(t.image),
					playedAt: Number(t.date?.uts) * 1000,
				})),
		);
	},

	hourly: (a) => buckets(a, "hour"),
	weekday: (a) => buckets(a, "weekday"),

	async playCount({ track, window, signal }) {
		const c = cfg();
		// Last.fm and Spotify's player both give one artist; splitting on "," would
		// turn "Tyler, The Creator" into "Tyler".
		const artist = track.artistName.trim();
		if (window) {
			// Scrobbles of this one track inside the window; only the total is needed.
			const r = await lfmCall<{ trackscrobbles?: { "@attr"?: { total?: string } } }>(
				"user.getTrackScrobbles",
				{ artist, track: track.name, limit: 1, ...win({ window } as QueryArgs) },
				c,
				signal,
			);
			const total = r.trackscrobbles?.["@attr"]?.total;
			return total === undefined ? null : count(total);
		}
		const r = await lfmCall<{ track?: { userplaycount?: string } }>(
			"track.getInfo",
			{ artist, track: track.name, autocorrect: 1, username: c.username },
			c,
			signal,
		);
		return r.track?.userplaycount !== undefined ? count(r.track.userplaycount) : null;
	},

	daily: ({ days, end, signal }): Promise<DayCount[]> =>
		dayCounts(days, end, (from, to) => scrobbles(sec(from), Math.ceil(to / 1000), signal)),

	/** One small request per year since the oldest scrobble, which can be older than the account. */
	async memories({ signal }) {
		const now = Date.now();
		const thisYear = new Date(now).getFullYear();
		const since = await oldestScrobble(cfg()).catch(
			async () => count((await userInfo(signal)).user?.registered?.unixtime) * 1000,
		);
		signal?.throwIfAborted();
		const first = since ? new Date(since).getFullYear() : thisYear - 1;
		const years = Array.from({ length: Math.max(0, thisYear - first) }, (_, i) => thisYear - 1 - i);
		const days = await Promise.all(
			years.map(async (year) => {
				const day = dayInYear(year, now);
				return { year, count: await pastDay(sec(day.start), sec(day.end)) };
			}),
		);
		return { days: days.filter((d) => d.count > 0) };
	},

	/** The first scrobble of a year that has only just begun; a longer one doesn't fit on one page. */
	async yearNews({ window, signal }) {
		const w = win({ window } as QueryArgs);
		const { recenttracks: r } = await lfmCall<RecentPage>(
			"user.getrecenttracks",
			{ ...w, limit: PAGE_SIZE },
			cfg(),
			signal,
		);
		const first = asArray(r?.track)
			.filter((x) => x.date?.uts)
			.pop();
		if (!first || lfmCount(r?.["@attr"]?.totalPages) > 1) return {};
		const artistName = lfmArtistName(first.artist);
		return { firstPlay: { uri: "", name: first.name, artistName, playedAt: Number(first.date?.uts) * 1000 } };
	},

	monthly: ({ window, signal }): Promise<MonthCount[]> =>
		Promise.all(
			monthsOf(window).map(async ({ month, start, end }) => ({
				month,
				count: await totalIn(sec(start), sec(end), signal),
			})),
		),
};
