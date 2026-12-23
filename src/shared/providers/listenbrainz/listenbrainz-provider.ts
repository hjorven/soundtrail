/**
 * ListenBrainz through the provider contract.
 *
 * ListenBrainz precomputes stats for fixed ranges. Where one matches a period
 * exactly it's used; everything else is counted from the listens themselves
 * (paged newest first, capped). When the cap is hit, charts are marked partial;
 * the summary and the top lists say that ListenBrainz isn't done counting
 * instead, because a part of the plays would pass for the real numbers there.
 *
 * Range semantics, checked against live responses (from_ts/to_ts):
 *   this_week  = Monday 00:00 UTC of the current week -> now
 *   this_month = 1st of the current month -> now
 *   this_year  = 1 Jan -> now
 *   month      = the previous calendar month (so it's our "last-month")
 *   week       = the previous Monday-to-Sunday week
 *   half_yearly / quarter = the previous calendar half / quarter, NOT a
 *                rolling window, so "last-6-months" isn't offered: counting
 *                it from listens would mean hundreds of requests for heavy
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
 * Hours and weekdays: ListenBrainz counts them in UTC, and clocks change during a
 * year, so up to MAX_PAGES pages they are counted from the listens. Above that
 * the UTC numbers are shifted by one offset and marked `approx`.
 *
 * No listening time (ranks by plays only), no genres, no artist images.
 */

import { t } from "../../i18n/i18n";
import { LIST_DEPTH, mergeSame, mergeTracks } from "../merge-same";
import { once } from "../once";
import { dateKey, type PeriodId, type PeriodWindow, windowDays } from "../periods";
import { bucketCounts, dayCounts, monthsOf } from "../play-days";
import { PlayLog, type PlaySource, type PlaySpan } from "../play-log";
import type {
	Buckets,
	DayCount,
	MonthCount,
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
/** Enough for a day or two, so "on this day" doesn't load weeks of listens. */
const SMALL_PAGE = 100;
const SMALL_SPAN_S = 2 * 86_400;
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

// --- requests ---------------------------------------------------------------

function stats<T>(what: string, range: LbRange, extra: Record<string, number>, signal?: AbortSignal) {
	const u = user();
	const params = { range, ...extra };
	return once(`${u}|${what}|${JSON.stringify(params)}`, () => lbGet<T>(statsPath(u, what), params), signal);
}

/** What the widgets need from one listen; the full answers would fill the memory. */
interface Listen {
	at: number;
	track: ReturnType<typeof listenTrack>;
	artists: ReturnType<typeof listenArtists>;
	album: ReturnType<typeof listenAlbum>;
}

const listenPages = (u: string): PlaySource<Listen> => ({
	maxPages: MAX_PAGES,
	async load({ anchor, bottom, from, page }) {
		const count = page === 0 && anchor - from <= SMALL_SPAN_S ? SMALL_PAGE : PAGE_SIZE;
		// max_ts is exclusive, so listens sharing the boundary second are skipped; rare enough to accept.
		const r = await lbGet<LbListensPayload>(`${userPath(u)}/listens`, { count, max_ts: bottom });
		const batch = r?.payload.listens ?? [];
		const first = r?.payload.oldest_listen_ts;
		const oldest = batch.at(-1)?.listened_at;
		return {
			plays: batch.map((l) => ({
				at: l.listened_at,
				track: listenTrack(l),
				artists: listenArtists(l),
				album: listenAlbum(l),
			})),
			// By size: a small first page must not cost a tenth of what can be loaded.
			pages: count / PAGE_SIZE,
			// A short page is the last one, unless ListenBrainz names an older listen.
			end: oldest === undefined || (batch.length < count && (!first || oldest <= first)),
		};
	},
});

let log: { user: string; log: PlayLog<Listen> } | undefined;

/** Listens in [fromMs, toMs), newest first, up to MAX_PAGES pages. */
function listens(fromMs: number, toMs: number, signal?: AbortSignal): Promise<PlaySpan<Listen>> {
	const u = user();
	if (log?.user !== u) log = { user: u, log: new PlayLog(listenPages(u)) };
	return log.log.read(sec(Math.max(0, fromMs)), Math.ceil(toMs / 1000), signal);
}

const listensIn = (w: PeriodWindow, signal?: AbortSignal) => listens(w.start, w.end, signal);

const listenCount = (signal?: AbortSignal): Promise<number | undefined> => {
	const u = user();
	return once(
		`${u}|listen-count`,
		() => lbGet<{ payload: { count: number } }>(`${userPath(u)}/listen-count`),
		signal,
	).then((r) => r?.payload.count);
};

/**
 * Every listen of a window, for numbers that are wrong when some are missing.
 * Throws when there are more than the page limit lets us count ourselves.
 */
async function allListens(w: PeriodWindow, signal?: AbortSignal): Promise<Listen[]> {
	// All time: the total says up front that counting won't get there.
	const tooMany = w.id === "all-time" && ((await listenCount(signal)) ?? 0) > PAGE_SIZE * MAX_PAGES;
	const span = tooMany ? null : await listensIn(w, signal);
	if (!span || span.partial)
		throw new Error(t("ListenBrainz is still counting your plays for this period. Shorter periods already work."));
	return span.plays;
}

// --- mapping ----------------------------------------------------------------

const lbUri = (kind: string, mbid: string | null | undefined, ...names: string[]) =>
	mbid ? `listenbrainz:${kind}:${mbid}` : `listenbrainz:${kind}:${names.map((n) => encodeURIComponent(n)).join(":")}`;

/** Names an artist or an album (a release group) in links. */
const ownId = (mbid: string | null | undefined) => (mbid ? `mbid-${mbid}` : undefined);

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
		artistUris: map.artists?.flatMap((a) => (a.artist_mbid ? lbUri("artist", a.artist_mbid) : [])),
		albumName: m.release_name || undefined,
		albumUri: spotifyUri("album", info.spotify_album_id),
		artistId: ownId(map.artists?.[0]?.artist_mbid),
		albumId: ownId(groupOf(m)),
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

const groupOf = (m: LbListen["track_metadata"]) =>
	m.mbid_mapping?.release_group_mbid ?? m.additional_info?.release_group_mbid;

function listenAlbum(l: LbListen) {
	const m = l.track_metadata;
	const map = m.mbid_mapping ?? {};
	if (!m.release_name) return null;
	const group = groupOf(m);
	return {
		key: group ?? `${norm(m.artist_name)}|${norm(m.release_name)}`,
		id: ownId(group),
		uri:
			spotifyUri("album", m.additional_info?.spotify_album_id) ??
			lbUri("release-group", group, m.artist_name, m.release_name),
		name: m.release_name,
		artistName: m.artist_name,
		image: caaImage(map.caa_release_mbid, map.caa_id),
	};
}

/** Counts items, keeping the first (newest) version of each, most played first. */
function tally<T extends { key: string }>(items: T[]): Array<T & { count: number; rank: number }> {
	const by = new Map<string, T & { count: number }>();
	for (const it of items) {
		const hit = by.get(it.key);
		if (hit) hit.count++;
		else by.set(it.key, { ...it, count: 1 });
	}
	return [...by.values()].sort((a, b) => b.count - a.count).map((it, i) => ({ ...it, rank: i + 1 }));
}

const strip = <T extends { key: string }>({ key: _key, ...rest }: T) => rest;

// --- hours and weekdays -----------------------------------------------------

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEK_MIN = 7 * 1440;

/** Daily activity is UTC weekday x hour; shift it into local time (offset taken mid-window, so only roughly right). */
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

const inLocalTime = (plays: Listen[]) => ({
	hours: bucketCounts(plays, "hour"),
	weekdays: bucketCounts(plays, "weekday"),
});

async function activityBuckets(
	a: QueryArgs,
): Promise<Pick<Buckets, "partial" | "coverage" | "approx"> & { hours: number[]; weekdays: number[] }> {
	const range = STATS_RANGE[a.window.id];
	if (range) {
		const r = await stats<LbDailyActivityPayload>("daily-activity", range, {}, a.signal);
		if (r && statsFit(a.window, r.payload.from_ts)) {
			const rough = localBuckets(r.payload.daily_activity ?? {}, a.window);
			const total = rough.hours.reduce((n, c) => n + c, 0);
			const span =
				total <= PAGE_SIZE * MAX_PAGES
					? await listensIn(a.window, a.signal).catch(() => {
							a.signal?.throwIfAborted();
							return null;
						})
					: null;
			return span && !span.partial ? inLocalTime(span.plays) : { ...rough, approx: true };
		}
	}
	const span = await listensIn(a.window, a.signal);
	const out = inLocalTime(span.plays);
	if (!span.partial) return out;
	const total = a.window.id === "all-time" ? await listenCount(a.signal).catch(() => undefined) : undefined;
	return { ...out, partial: true, coverage: { since: span.since * 1000, plays: span.plays.length, total } };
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
					listenCount(a.signal),
					once(`${u}|oldest`, () => lbGet<LbListensPayload>(`${userPath(u)}/listens`, { count: 1 }), a.signal),
				])
			: null,
	]);
	const fits = (p: { payload: { from_ts: number } } | null) => !!p && statsFit(w, p.payload.from_ts);
	const oldest = allTime?.[1]?.payload.oldest_listen_ts;
	// listen-count is live; the all-time activity can be weeks behind.
	const plays = allTime?.[0] ?? (activity ? inWindow.reduce((n, b) => n + b.listen_count, 0) : undefined);
	if (plays === undefined) return null;
	return {
		plays,
		uniqueArtists: fits(artists) ? artists?.payload.total_artist_count : undefined,
		uniqueTracks: fits(recordings) ? recordings?.payload.total_recording_count : undefined,
		activeDays: daysAreBuckets ? inWindow.filter((b) => b.listen_count > 0).length : undefined,
		windowDays: windowDays(w, oldest ? oldest * 1000 : undefined),
		firstPlayAt: oldest ? oldest * 1000 : undefined,
	};
}

async function listensSummary(a: QueryArgs): Promise<Summary> {
	const ls = await allListens(a.window, a.signal);
	const artists = new Set<string>();
	const tracks = new Set<string>();
	const days = new Set<string>();
	for (const l of ls) {
		for (const ar of l.artists) artists.add(ar.key);
		tracks.add(l.track.key);
		days.add(dateKey(l.at * 1000));
	}
	const first = ls.at(-1)?.at;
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
			const r = await stats<LbRecordingsPayload>(
				"recordings",
				range,
				{ count: Math.max(a.limit, LIST_DEPTH) },
				a.signal,
			);
			if (r && statsFit(a.window, r.payload.from_ts))
				return mergeTracks(
					(r.payload.recordings ?? []).map((t, i) => ({
						rank: i + 1,
						uri: lbUri("recording", t.recording_mbid, t.artist_name, t.track_name),
						name: t.track_name,
						artistName: t.artist_name,
						artistUri: t.artist_mbids?.[0] ? lbUri("artist", t.artist_mbids[0]) : undefined,
						artistUris: t.artist_mbids?.map((id) => lbUri("artist", id)),
						albumName: t.release_name || undefined,
						artistId: ownId(t.artist_mbids?.[0]),
						albumUri: t.release_mbid ? lbUri("release", t.release_mbid) : undefined,
						image: caaImage(t.caa_release_mbid, t.caa_id),
						count: t.listen_count,
					})),
					a,
				);
		}
		const ls = await allListens(a.window, a.signal);
		return mergeTracks(tally(ls.map((l) => l.track)).map(strip), a);
	},

	async topArtists(a): Promise<TopArtist[]> {
		const range = STATS_RANGE[a.window.id];
		if (range) {
			const r = await stats<LbArtistsPayload>("artists", range, { count: Math.max(a.limit, LIST_DEPTH) }, a.signal);
			if (r && statsFit(a.window, r.payload.from_ts))
				return mergeSame(
					(r.payload.artists ?? []).map((ar, i) => ({
						rank: i + 1,
						id: ownId(ar.artist_mbid),
						uri: lbUri("artist", ar.artist_mbid, ar.artist_name),
						name: ar.artist_name,
						count: ar.listen_count,
					})),
					a,
				);
		}
		const ls = await allListens(a.window, a.signal);
		return mergeSame(
			tally(ls.flatMap((l) => l.artists)).map((ar) => ({
				rank: ar.rank,
				id: ownId(ar.mbid),
				uri: lbUri("artist", ar.mbid, ar.name),
				name: ar.name,
				count: ar.count,
			})),
			a,
		);
	},

	async topAlbums(a): Promise<TopAlbum[]> {
		const range = STATS_RANGE[a.window.id];
		if (range) {
			// Release groups, so editions of one album count together (as on listenbrainz.org).
			const r = await stats<LbReleaseGroupsPayload>(
				"release-groups",
				range,
				{ count: Math.max(a.limit, LIST_DEPTH) },
				a.signal,
			);
			if (r && statsFit(a.window, r.payload.from_ts))
				return mergeSame(
					(r.payload.release_groups ?? []).map((g, i) => ({
						rank: i + 1,
						id: ownId(g.release_group_mbid),
						uri: lbUri("release-group", g.release_group_mbid, g.artist_name, g.release_group_name),
						name: g.release_group_name,
						artistName: g.artist_name,
						image: caaImage(g.caa_release_mbid, g.caa_id),
						count: g.listen_count,
					})),
					a,
				);
		}
		const ls = await allListens(a.window, a.signal);
		return mergeSame(tally(ls.map((l) => l.album).filter((x) => x !== null)).map(strip), a);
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
		return {
			counts: b.hours,
			durationMs: Array(24).fill(0),
			partial: b.partial,
			coverage: b.coverage,
			approx: b.approx,
		};
	},

	async weekday(a): Promise<Buckets> {
		const b = await activityBuckets(a);
		return {
			counts: b.weekdays,
			durationMs: Array(7).fill(0),
			partial: b.partial,
			coverage: b.coverage,
			approx: b.approx,
		};
	},

	// Listening activity has per-day buckets only for week and month ranges,
	// not for the ~6 months the calendar shows, so days come from listens.
	daily: ({ days, end, signal }): Promise<DayCount[]> => dayCounts(days, end, (from, to) => listens(from, to, signal)),

	/** A year comes in months already; anything else, or a year not computed yet, is counted from the listens. */
	async monthly({ window: w, signal }): Promise<MonthCount[]> {
		const months = monthsOf(w);
		if (w.id === "this-year") {
			const r = await stats<LbListeningActivityPayload>("listening-activity", "this_year", {}, signal);
			const by = new Map(
				(r?.payload.listening_activity ?? []).map((b) => [utcKey(b.from_ts).slice(0, 7), b.listen_count] as const),
			);
			if (by.has(months[0].month)) {
				return months.map(({ month }) => {
					const count = by.get(month);
					return count === undefined ? { month, count: 0, unknown: true } : { month, count };
				});
			}
		}
		const span = await listensIn(w, signal);
		const by = new Map<string, number>();
		for (const l of span.plays) {
			const k = dateKey(l.at * 1000).slice(0, 7);
			by.set(k, (by.get(k) ?? 0) + 1);
		}
		const cut = span.partial ? dateKey(span.since * 1000).slice(0, 7) : "";
		return months.map(({ month }) =>
			month <= cut ? { month, count: 0, unknown: true } : { month, count: by.get(month) ?? 0 },
		);
	},
};
