/**
 * ListenBrainz through the provider contract.
 *
 * ListenBrainz precomputes stats for fixed ranges. Where one matches a period
 * exactly it's used; everything else is counted from the listens themselves
 * (paged newest first, capped, marked partial when the cap is hit).
 *
 * Range semantics, checked against live responses (from_ts/to_ts):
 *   this_week  = Monday 00:00 UTC of the current week -> now
 *   this_month = 1st of the current month -> now
 *   this_year  = 1 Jan -> now
 *   month      = the previous calendar month (so it's our "last-month")
 *   week       = the previous Monday-to-Sunday week
 *   half_yearly / quarter = the previous calendar half / quarter, NOT a
 *                rolling window, so "last-6-months" isn't offered: counting
 *                it from listens would mean thousands of requests for heavy
 *                users, and top lists can't be marked partial.
 *   all_time   = everything
 * Stats lag behind: the "this_*" ranges are recomputed roughly daily from the
 * previous day's data, so right after a week/month/year starts they still
 * describe the old one. Each stats answer is checked against the window's
 * start date and counted from listens instead when it doesn't match (or when
 * the stats haven't been computed, 204).
 *
 * Stats days are UTC days; windows are local. They're compared by calendar
 * date, so a listen near midnight can land on the neighbouring day.
 *
 * No listening time (ranks by plays only), no genres, no artist images.
 */

import { t } from "../../i18n/i18n";
import { dateKey, type PeriodId, type PeriodWindow, weekdayIndex, windowDays } from "../periods";
import type {
	Buckets,
	DayCount,
	Provider,
	QueryArgs,
	RecentPlay,
	Summary,
	TopAlbum,
	TopArtist,
	TopTrack,
} from "../types";
import {
	caaImage,
	type LbArtistsPayload,
	type LbDailyActivityPayload,
	type LbListen,
	type LbListeningActivityPayload,
	type LbListensPayload,
	type LbRecordingsPayload,
	type LbReleaseGroupsPayload,
	lbGet,
	readListenBrainzConfig,
	spotifyUri,
	statsPath,
	userPath,
} from "./client";

/** ListenBrainz's per-request maximum for listens and stats. */
const PAGE_SIZE = 1000;
/** Up to 10,000 listens per window before the result is marked partial. */
export const MAX_PAGES = 10;

type LbRange = "this_week" | "this_month" | "month" | "this_year" | "all_time";

/** Periods with an exactly matching stats range; the others are counted from listens. */
const STATS_RANGE: Partial<Record<PeriodId, LbRange>> = {
	"this-week": "this_week",
	"this-month": "this_month",
	"last-month": "month",
	"this-year": "this_year",
	"all-time": "all_time",
};

function user(): string {
	const c = readListenBrainzConfig();
	if (!c) throw new Error(t("ListenBrainz isn't connected"));
	return c.username;
}

const sec = (ms: number) => Math.floor(ms / 1000);
/** Calendar date of a UTC timestamp (seconds), as stats buckets are UTC days. */
const utcKey = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);
const lastDayKey = (w: PeriodWindow) => dateKey(w.end - 1);

/** Stats describe the window when their range starts on the window's first day (all time always does). */
const statsFit = (w: PeriodWindow, fromTs: number) => w.id === "all-time" || utcKey(fromTs) === dateKey(w.start);

// --- shared requests --------------------------------------------------------

/**
 * Widgets ask for the same thing at the same time (hour + weekday share the
 * daily activity, summary + lists share listens); one request serves all.
 */
const shared = new Map<string, Promise<unknown>>();
const SHARE_MS = 60_000;

function once<T>(key: string, make: () => Promise<T>, signal?: AbortSignal): Promise<T> {
	let p = shared.get(key) as Promise<T> | undefined;
	if (!p) {
		// Not tied to one caller's signal, since others may be waiting on it too.
		p = make();
		shared.set(key, p);
		const drop = () => shared.delete(key);
		p.then(() => setTimeout(drop, SHARE_MS), drop);
	}
	if (!signal) return p;
	const q = p;
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(signal.reason);
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
		q.then(resolve, reject);
	});
}

function stats<T>(what: string, range: LbRange, extra: Record<string, number>, signal?: AbortSignal) {
	const u = user();
	const params = { range, ...extra };
	return once(`${u}|${what}|${JSON.stringify(params)}`, () => lbGet<T>(statsPath(u, what), params), signal);
}

type Listens = { listens: LbListen[]; partial: boolean };

/** Listens with listened_at in [fromMs, toMs), newest first, up to MAX_PAGES pages. */
function listens(fromMs: number, toMs: number, signal?: AbortSignal): Promise<Listens> {
	const u = user();
	const from = sec(Math.max(0, fromMs));
	const to = Math.ceil(toMs / 1000);
	return once(`${u}|listens|${from}|${to}`, () => fetchListens(u, from, to), signal);
}

async function fetchListens(u: string, from: number, to: number): Promise<Listens> {
	const path = `${userPath(u)}/listens`;
	const get = async (params: Record<string, number>) =>
		(await lbGet<LbListensPayload>(path, { count: PAGE_SIZE, ...params }))?.payload.listens ?? [];
	const inWindow = (l: LbListen) => l.listened_at >= from && l.listened_at < to;

	// min_ts returns the OLDEST listens after it (min_ts and max_ts are exclusive,
	// and the docs say not to combine them). If that's under a page, it's everything.
	const first = await get({ min_ts: from - 1 });
	if (first.length < PAGE_SIZE) return { listens: first.filter(inWindow), partial: false };

	// More than a page: walk back from the window's end instead, newest first,
	// so a capped result is missing the oldest days rather than the newest.
	const out: LbListen[] = [];
	let maxTs = to;
	for (let page = 0; page < MAX_PAGES; page++) {
		const batch = await get({ max_ts: maxTs });
		out.push(...batch.filter(inWindow));
		const oldest = batch.at(-1)?.listened_at;
		if (batch.length < PAGE_SIZE || oldest === undefined || oldest < from) return { listens: out, partial: false };
		// Listens sharing the boundary second are skipped (max_ts is exclusive); rare enough to accept.
		maxTs = oldest;
	}
	return { listens: out, partial: true };
}

const listensIn = (w: PeriodWindow, signal?: AbortSignal) => listens(w.start, w.end, signal);

// --- mapping ----------------------------------------------------------------

const lbUri = (kind: string, mbid: string | null | undefined, ...names: string[]) =>
	mbid ? `listenbrainz:${kind}:${mbid}` : `listenbrainz:${kind}:${names.map((n) => encodeURIComponent(n)).join(":")}`;

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();

function listenTrack(l: LbListen) {
	const m = l.track_metadata;
	const info = m.additional_info ?? {};
	const map = m.mbid_mapping ?? {};
	const recording = map.recording_mbid ?? info.recording_mbid;
	return {
		key: recording ?? `${norm(m.artist_name)}|${norm(m.track_name)}`,
		uri: spotifyUri("track", info.spotify_id) ?? lbUri("recording", recording, m.artist_name, m.track_name),
		name: m.track_name,
		artistName: m.artist_name,
		artistUri: spotifyUri("artist", info.spotify_artist_ids?.[0]),
		albumName: m.release_name || undefined,
		albumUri: spotifyUri("album", info.spotify_album_id),
		image: caaImage(map.caa_release_mbid, map.caa_id),
	};
}

/** Each credited artist counts, like ListenBrainz's own artist stats. */
function listenArtists(l: LbListen): Array<{ key: string; name: string; mbid?: string }> {
	const credits = l.track_metadata.mbid_mapping?.artists;
	if (credits?.length)
		return credits.map((a) => ({
			key: a.artist_mbid ?? norm(a.artist_credit_name),
			name: a.artist_credit_name,
			mbid: a.artist_mbid,
		}));
	const name = l.track_metadata.artist_name;
	return [{ key: norm(name), name }];
}

function listenAlbum(l: LbListen) {
	const m = l.track_metadata;
	const map = m.mbid_mapping ?? {};
	if (!m.release_name) return null;
	const group = map.release_group_mbid ?? m.additional_info?.release_group_mbid;
	return {
		key: group ?? `${norm(m.artist_name)}|${norm(m.release_name)}`,
		uri:
			spotifyUri("album", m.additional_info?.spotify_album_id) ??
			lbUri("release-group", group, m.artist_name, m.release_name),
		name: m.release_name,
		artistName: m.artist_name,
		image: caaImage(map.caa_release_mbid, map.caa_id),
	};
}

/** Counts items, keeping the first (newest) version of each, ranked by count. */
function tally<T extends { key: string }>(items: T[], limit: number): Array<T & { count: number; rank: number }> {
	const by = new Map<string, T & { count: number }>();
	for (const it of items) {
		const hit = by.get(it.key);
		if (hit) hit.count++;
		else by.set(it.key, { ...it, count: 1 });
	}
	return [...by.values()]
		.sort((a, b) => b.count - a.count)
		.slice(0, limit)
		.map((it, i) => ({ ...it, rank: i + 1 }));
}

const strip = <T extends { key: string }>({ key: _key, ...rest }: T) => rest;

// --- hours and weekdays -----------------------------------------------------

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEK_MIN = 7 * 1440;

/** Daily activity is UTC weekday x hour; shift it into local time (offset taken mid-window). */
function localBuckets(
	da: Record<string, Array<{ hour: number; listen_count: number }>>,
	w: PeriodWindow,
): { hours: number[]; weekdays: number[] } {
	const hours = Array(24).fill(0);
	const weekdays = Array(7).fill(0);
	const mid = w.start > 0 ? (w.start + w.end) / 2 : w.end;
	const offset = -new Date(mid).getTimezoneOffset(); // minutes east of UTC
	for (const [day, rows] of Object.entries(da)) {
		const d = WEEKDAYS.indexOf(day);
		if (d < 0 || !Array.isArray(rows)) continue;
		for (const r of rows) {
			const local = (((d * 1440 + r.hour * 60 + offset) % WEEK_MIN) + WEEK_MIN) % WEEK_MIN;
			weekdays[Math.floor(local / 1440)] += r.listen_count;
			hours[Math.floor((local % 1440) / 60)] += r.listen_count;
		}
	}
	return { hours, weekdays };
}

async function activityBuckets(a: QueryArgs): Promise<{ hours: number[]; weekdays: number[]; partial: boolean }> {
	const range = STATS_RANGE[a.window.id];
	if (range) {
		const r = await stats<LbDailyActivityPayload>("daily-activity", range, {}, a.signal);
		if (r && statsFit(a.window, r.payload.from_ts))
			return { ...localBuckets(r.payload.daily_activity ?? {}, a.window), partial: false };
	}
	const { listens: ls, partial } = await listensIn(a.window, a.signal);
	const hours = Array(24).fill(0);
	const weekdays = Array(7).fill(0);
	for (const l of ls) {
		const ms = l.listened_at * 1000;
		hours[new Date(ms).getHours()]++;
		weekdays[weekdayIndex(ms)]++;
	}
	return { hours, weekdays, partial };
}

// --- summary ------------------------------------------------------------------

async function statsSummary(a: QueryArgs, range: LbRange): Promise<Summary | null> {
	const w = a.window;
	const u = user();
	const activity = await stats<LbListeningActivityPayload>("listening-activity", range, {}, a.signal);
	// The response covers the previous range too; keep the window's buckets
	// (days for week/month ranges, months for the year, years for all time).
	const buckets = activity?.payload.listening_activity ?? [];
	const startKey = dateKey(w.start);
	if (w.id !== "all-time" && !buckets.some((b) => utcKey(b.from_ts) === startKey)) return null;
	const endKey = lastDayKey(w);
	const inWindow = buckets.filter((b) => {
		const k = utcKey(b.from_ts);
		return (w.id === "all-time" || k >= startKey) && k <= endKey;
	});
	const daysAreBuckets = range !== "this_year" && range !== "all_time";

	const [artists, recordings, allTime] = await Promise.all([
		stats<LbArtistsPayload>("artists", range, { count: 1 }, a.signal),
		stats<LbRecordingsPayload>("recordings", range, { count: 1 }, a.signal),
		w.id === "all-time"
			? Promise.all([
					once(
						`${u}|listen-count`,
						() => lbGet<{ payload: { count: number } }>(`${userPath(u)}/listen-count`),
						a.signal,
					),
					once(`${u}|oldest`, () => lbGet<LbListensPayload>(`${userPath(u)}/listens`, { count: 1 }), a.signal),
				])
			: null,
	]);
	const fits = (p: { payload: { from_ts: number } } | null) => !!p && statsFit(w, p.payload.from_ts);
	const oldest = allTime?.[1]?.payload.oldest_listen_ts;
	return {
		// listen-count is live; the all-time activity can be weeks behind.
		plays: allTime?.[0]?.payload.count ?? inWindow.reduce((n, b) => n + b.listen_count, 0),
		uniqueArtists: fits(artists) ? artists?.payload.total_artist_count : undefined,
		uniqueTracks: fits(recordings) ? recordings?.payload.total_recording_count : undefined,
		activeDays: daysAreBuckets ? inWindow.filter((b) => b.listen_count > 0).length : undefined,
		windowDays: windowDays(w, oldest ? oldest * 1000 : undefined),
	};
}

async function listensSummary(a: QueryArgs): Promise<Summary> {
	const { listens: ls } = await listensIn(a.window, a.signal);
	const artists = new Set<string>();
	const tracks = new Set<string>();
	const days = new Set<string>();
	for (const l of ls) {
		for (const ar of listenArtists(l)) artists.add(ar.key);
		tracks.add(listenTrack(l).key);
		days.add(dateKey(l.listened_at * 1000));
	}
	const first = ls.at(-1)?.listened_at;
	return {
		plays: ls.length,
		uniqueArtists: artists.size,
		uniqueTracks: tracks.size,
		activeDays: days.size,
		windowDays: windowDays(a.window, first ? first * 1000 : undefined),
	};
}

// --- provider -----------------------------------------------------------------

export const listenBrainzProvider: Provider = {
	// Cast until "listenbrainz" is part of ProviderId.
	id: "listenbrainz",
	name: "ListenBrainz",
	// No "last-6-months": see the note at the top.
	periods: ["today", "this-week", "this-month", "last-month", "last-4-weeks", "this-year", "all-time"],
	perItemCounts: () => true,
	rankByMinutes: () => false,

	async summary(a) {
		const range = STATS_RANGE[a.window.id];
		return (range && (await statsSummary(a, range))) || listensSummary(a);
	},

	async topTracks(a): Promise<TopTrack[]> {
		const range = STATS_RANGE[a.window.id];
		if (range) {
			const r = await stats<LbRecordingsPayload>("recordings", range, { count: a.limit }, a.signal);
			if (r && statsFit(a.window, r.payload.from_ts))
				return (r.payload.recordings ?? []).slice(0, a.limit).map((t, i) => ({
					rank: i + 1,
					uri: lbUri("recording", t.recording_mbid, t.artist_name, t.track_name),
					name: t.track_name,
					artistName: t.artist_name,
					artistUri: t.artist_mbids?.[0] ? lbUri("artist", t.artist_mbids[0]) : undefined,
					albumName: t.release_name || undefined,
					albumUri: t.release_mbid ? lbUri("release", t.release_mbid) : undefined,
					image: caaImage(t.caa_release_mbid, t.caa_id),
					count: t.listen_count,
				}));
		}
		const { listens: ls } = await listensIn(a.window, a.signal);
		return tally(ls.map(listenTrack), a.limit).map(strip);
	},

	async topArtists(a): Promise<TopArtist[]> {
		const range = STATS_RANGE[a.window.id];
		if (range) {
			const r = await stats<LbArtistsPayload>("artists", range, { count: a.limit }, a.signal);
			if (r && statsFit(a.window, r.payload.from_ts))
				return (r.payload.artists ?? []).slice(0, a.limit).map((ar, i) => ({
					rank: i + 1,
					uri: lbUri("artist", ar.artist_mbid, ar.artist_name),
					name: ar.artist_name,
					count: ar.listen_count,
				}));
		}
		const { listens: ls } = await listensIn(a.window, a.signal);
		return tally(ls.flatMap(listenArtists), a.limit).map((ar) => ({
			rank: ar.rank,
			uri: lbUri("artist", ar.mbid, ar.name),
			name: ar.name,
			count: ar.count,
		}));
	},

	async topAlbums(a): Promise<TopAlbum[]> {
		const range = STATS_RANGE[a.window.id];
		if (range) {
			// Release groups, so editions of one album count together (as on listenbrainz.org).
			const r = await stats<LbReleaseGroupsPayload>("release-groups", range, { count: a.limit }, a.signal);
			if (r && statsFit(a.window, r.payload.from_ts))
				return (r.payload.release_groups ?? []).slice(0, a.limit).map((g, i) => ({
					rank: i + 1,
					uri: lbUri("release-group", g.release_group_mbid, g.artist_name, g.release_group_name),
					name: g.release_group_name,
					artistName: g.artist_name,
					image: caaImage(g.caa_release_mbid, g.caa_id),
					count: g.listen_count,
				}));
		}
		const { listens: ls } = await listensIn(a.window, a.signal);
		return tally(
			ls.map(listenAlbum).filter((x) => x !== null),
			a.limit,
		).map(strip);
	},

	async recent({ limit, signal }): Promise<RecentPlay[]> {
		const r = await lbGet<LbListensPayload>(
			`${userPath(user())}/listens`,
			{ count: Math.min(Math.max(1, limit), PAGE_SIZE) },
			signal,
		);
		return (r?.payload.listens ?? []).slice(0, limit).map((l) => {
			const t = listenTrack(l);
			return { uri: t.uri, name: t.name, artistName: t.artistName, image: t.image, playedAt: l.listened_at * 1000 };
		});
	},

	async hourly(a): Promise<Buckets> {
		const b = await activityBuckets(a);
		return { counts: b.hours, durationMs: Array(24).fill(0), partial: b.partial || undefined };
	},

	async weekday(a): Promise<Buckets> {
		const b = await activityBuckets(a);
		return { counts: b.weekdays, durationMs: Array(7).fill(0), partial: b.partial || undefined };
	},

	// Listening activity has per-day buckets only for week and month ranges,
	// not for the ~6 months the calendar shows, so days come from listens.
	async daily({ days, signal }): Promise<DayCount[]> {
		const today = new Date();
		const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1));
		// Rounded to the minute so repeated calls share one fetch.
		const to = Math.ceil(Date.now() / 60_000) * 60_000;
		const { listens: ls, partial } = await listens(first.getTime(), to, signal);
		const byDate = new Map<string, number>();
		for (const l of ls) {
			const k = dateKey(l.listened_at * 1000);
			byDate.set(k, (byDate.get(k) ?? 0) + 1);
		}
		// Newest first; when capped, days before the oldest one loaded are unknown.
		const oldest = ls.at(-1)?.listened_at;
		const loadedFrom = partial && oldest !== undefined ? dateKey(oldest * 1000) : "";
		return Array.from({ length: days }, (_, i) => {
			const date = dateKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).getTime());
			return {
				date,
				count: byDate.get(date) ?? 0,
				durationMs: 0,
				...(loadedFrom && date < loadedFrom ? { unknown: true } : {}),
			};
		});
	},
};
