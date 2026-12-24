/**
 * ListenBrainz through the provider contract.
 *
 * Up to MAX_PAGES pages (10,000 plays) in a period, everything is counted from
 * the listens themselves, paged newest first: they are there at once and carry
 * their exact time, so all numbers are up to now and in local days.
 *
 * Above that ListenBrainz's own stats are used where a range matches the
 * period. They differ in two ways, which the summary carries for the pages to
 * say (`service`):
 * - They lag behind. The ranges are recomputed roughly daily, from the days
 *   before; after an import of older plays that can take up to two weeks.
 *   Neither their date nor their size shows it, so they are held against the
 *   live number of plays: with a twentieth missing they aren't used, with
 *   less missing the summary says how many.
 * - Deleted plays leave them only with the full recount on the 2nd and the
 *   16th of a month. The same comparison finds those, the other way round.
 *   An import and a deletion at the same time cancel out and can't be seen,
 *   so the pages always say that recent ones may not be counted yet.
 * - Their days are UTC days, so a listen near midnight can land on the
 *   neighbouring day.
 * Without fitting stats the summary and the top lists say that ListenBrainz
 * isn't done counting, because a part of the plays would pass for the real
 * numbers there; charts are marked partial instead.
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
 * Right after a week/month/year starts the "this_*" ranges still describe the
 * old one, so each answer is checked against the window's start date.
 * to_ts of the lists is the end of the calendar range, not of the data; how
 * old they are is in last_updated.
 *
 * Hours and weekdays above the limit: the UTC numbers are shifted by one
 * offset and marked `approx`, because clocks change during a year.
 *
 * No listening time (ranks by plays only), no genres, no artist images.
 */

import { t } from "../../i18n/i18n";
import { HttpError } from "../../net/http";
import { knownDays, STYLE_DAYS } from "../local/habits";
import { LIST_DEPTH, mergeSame, mergeTracks } from "../merge-same";
import { once } from "../once";
import { dateKey, type PeriodId, type PeriodWindow, periodWindow, windowDays } from "../periods";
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
/** Up to 10,000 listens per window are counted one by one. */
export const MAX_PAGES = 10;
const MAX_PLAYS = PAGE_SIZE * MAX_PAGES;
/** Stats a day old miss a few plays; with less than this part of them, whole years can be missing. */
const NEARLY_ALL = 0.9;
/** With more than this part missing beyond the newest days (an import) or too much (deleted), the wrong artist can be at the top. */
const MAY_MISS = 0.05;
/** So few too many can be plays that came in between two answers. */
const MAY_CROSS = 5;

type LbRange = "this_week" | "this_month" | "month" | "this_year" | "all_time";

/** Periods with an exactly matching stats range; the others can only be counted from listens. */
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

const DAY_S = 86_400;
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

const stillCounting = () =>
	new Error(t("ListenBrainz is still counting your plays for this period. Shorter periods already work."));

/** How many listens there are, live. A missing answer is an error, never a guess. */
async function listenCount(signal?: AbortSignal): Promise<number> {
	const u = user();
	const r = await once(
		`${u}|listen-count`,
		() => lbGet<{ payload: { count?: number } }>(`${userPath(u)}/listen-count`),
		signal,
	);
	const count = r?.payload.count;
	if (typeof count !== "number") throw new HttpError("bad-response", t("ListenBrainz sent something unreadable"));
	return count;
}

/** When the oldest listen was (ms); undefined without any. */
async function oldestListen(signal?: AbortSignal): Promise<number | undefined> {
	const u = user();
	const r = await once(`${u}|oldest`, () => lbGet<LbListensPayload>(`${userPath(u)}/listens`, { count: 1 }), signal);
	const at = r?.payload.oldest_listen_ts;
	return at ? at * 1000 : undefined;
}

/**
 * Every listen of a window when there are few enough to load. Otherwise how many there are: exactly for
 * all time, else at least. The stats can only say that there are too many: they lag behind, so a small
 * number proves nothing.
 */
async function everyListen(w: PeriodWindow, signal?: AbortSignal): Promise<{ plays?: Listen[]; atLeast: number }> {
	const allTime = w.id === "all-time";
	const thisYear = w.id === "this-year";
	const all = allTime || thisYear ? await listenCount(signal).catch(() => undefined) : undefined;
	signal?.throwIfAborted();
	// With few plays in all the year has few too, however many deleted ones its stats still hold.
	const askStats = thisYear && !(all !== undefined && all <= MAX_PLAYS);
	const known = askStats ? (await activityOf(w, signal).catch(() => null))?.plays : all;
	signal?.throwIfAborted();
	if (known !== undefined && known > MAX_PLAYS) return { atLeast: known };
	const span = await listensIn(w, signal);
	if (!span.partial) return { plays: span.plays, atLeast: span.plays.length };
	if (!allTime) return { atLeast: Math.max(known ?? 0, span.plays.length) };
	// What was loaded ends at the limit, so it must never pass for the total: ask again, or fail.
	const total = known ?? (await listenCount(signal));
	if (total < span.plays.length) throw stillCounting();
	return { atLeast: total };
}

// --- stats --------------------------------------------------------------------

interface Activity {
	plays: number;
	/** Of those buckets that lie in the window: days for week and month, months for a year, years for all time. */
	buckets: LbListeningActivityPayload["payload"]["listening_activity"];
	/** The last UTC day counted, as noon of that date here. */
	lastDay?: number;
	/** Where the counting ended at the latest (seconds). */
	end: number;
	countedAt?: number;
}

/** ListenBrainz's own play counts for a window; null when it has none that fit. */
async function activityOf(w: PeriodWindow, signal?: AbortSignal): Promise<Activity | null> {
	const range = STATS_RANGE[w.id];
	const r = range && (await stats<LbListeningActivityPayload>("listening-activity", range, {}, signal));
	if (!r) return null;
	const all = r.payload.listening_activity ?? [];
	// The answer covers the range before too; keep the window's buckets.
	const [first, last] = [dateKey(w.start), lastDayKey(w)];
	const allTime = w.id === "all-time";
	if (!allTime && !all.some((b) => utcKey(b.from_ts) === first)) return null;
	const buckets = all.filter((b) => (allTime || utcKey(b.from_ts) >= first) && utcKey(b.from_ts) <= last);
	const { to_ts, last_updated } = r.payload;
	const end = Math.min(to_ts || Number.POSITIVE_INFINITY, last_updated || Number.POSITIVE_INFINITY);
	const day = new Date((end - 1) * 1000);
	return {
		plays: buckets.reduce((n, b) => n + b.listen_count, 0),
		buckets,
		lastDay: Number.isFinite(end)
			? new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12).getTime()
			: undefined,
		end: Math.min(end, sec(Date.now())),
		countedAt: last_updated ? last_updated * 1000 : undefined,
	};
}

/**
 * How far the stats are from the plays there really are, each at least: `missing` are older than the stats
 * and not in them, because an import can take two weeks to get in while the stats go on being renewed;
 * `removed` are still in them although they were deleted. Only all time has a live number to compare with, so
 * for a shorter period this is how many it can be. The newest days don't count as missing, as stats are a day
 * or two old.
 */
async function gapsInStats(signal?: AbortSignal): Promise<{ missing: number; removed: number }> {
	const [total, counted] = await Promise.all([listenCount(signal), activityOf(periodWindow("all-time"), signal)]);
	if (!counted) return { missing: total, removed: 0 };
	const newest = (Math.floor((counted.end - 1) / DAY_S) - 1) * DAY_S;
	const since = async () => (await listens(newest * 1000, Date.now() + 1, signal)).plays;
	let recent: Listen[] = [];
	if (counted.plays < total) recent = await since();
	// Already too many: the newest plays only make the number more exact.
	else if (counted.end < sec(Date.now())) recent = await since().catch(() => []);
	signal?.throwIfAborted();
	// Later than the stats, so they can't be in them.
	const after = recent.filter((l) => l.at >= counted.end).length;
	const removed = counted.plays + after - total;
	return {
		missing: Math.max(0, total - counted.plays - recent.length),
		removed: removed > MAY_CROSS ? removed : 0,
	};
}

/** ListenBrainz's own counts for a window with at least `atLeast` listens, and whether they are too far off. */
async function checkedActivity(w: PeriodWindow, atLeast: number, signal?: AbortSignal) {
	const [activity, { missing, removed }] = await Promise.all([activityOf(w, signal), gapsInStats(signal)]);
	const plays = activity?.plays ?? 0;
	const behind = !activity || plays < atLeast * NEARLY_ALL || Math.max(missing, removed) > (plays + missing) * MAY_MISS;
	return { activity, missing, removed, behind };
}

/** Each statistic is counted at its own time, the lists of one night an hour or two before the plays per day. */
const countedAt = (p: { last_updated?: number } | undefined) => (p?.last_updated ? p.last_updated * 1000 : undefined);

/** A top list as ListenBrainz counted it, for a window with at least `atLeast` plays. */
async function statsList<T extends { payload: { from_ts: number } }>(
	what: string,
	a: QueryArgs,
	atLeast: number,
): Promise<T["payload"]> {
	const range = STATS_RANGE[a.window.id];
	if (!range) throw stillCounting();
	const [r, { behind }] = await Promise.all([
		stats<T>(what, range, { count: Math.max(a.limit, LIST_DEPTH) }, a.signal),
		checkedActivity(a.window, atLeast, a.signal),
	]);
	if (!r || !statsFit(a.window, r.payload.from_ts) || behind) throw stillCounting();
	return r.payload;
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
	const w = a.window;
	const unknown = () => a.signal?.throwIfAborted();
	const counted = await everyListen(w, a.signal).catch(unknown);
	if (counted?.plays) return inLocalTime(counted.plays);
	const range = STATS_RANGE[w.id];
	if (range) {
		const [r, checked] = await Promise.all([
			stats<LbDailyActivityPayload>("daily-activity", range, {}, a.signal),
			checkedActivity(w, counted?.atLeast ?? 0, a.signal).catch(unknown),
		]);
		if (r && statsFit(w, r.payload.from_ts) && checked && !checked.behind)
			return { ...localBuckets(r.payload.daily_activity ?? {}, w), approx: true };
	}
	const span = await listensIn(w, a.signal);
	if (!span.partial) return inLocalTime(span.plays);
	const total = w.id === "all-time" ? await listenCount(a.signal).catch(() => undefined) : undefined;
	return {
		...inLocalTime(span.plays),
		partial: true,
		coverage: { since: span.since * 1000, plays: span.plays.length, total },
	};
}

// --- summary ------------------------------------------------------------------

/** What ListenBrainz counted, for a window with more listens than are loaded. */
async function statsSummary(a: QueryArgs, atLeast: number): Promise<Summary> {
	const w = a.window;
	const range = STATS_RANGE[w.id];
	const allTime = w.id === "all-time";
	if (!range) throw stillCounting();
	const { activity, missing, removed, behind } = await checkedActivity(w, atLeast, a.signal);
	// All time has a live total, so the plays are right whatever the stats say.
	if (behind && !allTime) throw stillCounting();

	// The lists come without these, so a failure only leaves out what it would have told: never the age of
	// the numbers, or what is wrong with them.
	const orNothing = () => {
		a.signal?.throwIfAborted();
		return null;
	};
	// Years are enough to go on with, should the first play not be known.
	const firstYear = activity?.buckets.find((b) => b.listen_count > 0)?.from_ts;
	const [artists, recordings, firstPlayAt] = await Promise.all([
		behind ? null : stats<LbArtistsPayload>("artists", range, { count: 1 }, a.signal).catch(orNothing),
		behind ? null : stats<LbRecordingsPayload>("recordings", range, { count: 1 }, a.signal).catch(orNothing),
		allTime
			? oldestListen(a.signal).catch((err) => {
					a.signal?.throwIfAborted();
					if (behind || firstYear === undefined) throw err;
					return undefined;
				})
			: undefined,
	]);
	const fits = (p: { payload: { from_ts: number } } | null) => !!p && statsFit(w, p.payload.from_ts);
	const playsAt = activity?.countedAt;
	const mixed = [artists, recordings].some((p) => {
		const at = fits(p) ? countedAt(p?.payload) : undefined;
		return at !== undefined && playsAt !== undefined && utcKey(at / 1000) !== utcKey(playsAt / 1000);
	});
	const until =
		!allTime && activity?.lastDay && dateKey(activity.lastDay) < lastDayKey(w) ? activity.lastDay : undefined;
	const ages = [
		behind ? 0 : activity?.countedAt,
		...[artists, recordings].map((p) => (p?.payload.last_updated ?? 0) * 1000),
	].filter((ms) => !!ms) as number[];
	const days = range !== "this_year" && !allTime ? activity?.buckets : undefined;
	return {
		plays: allTime ? atLeast : (activity?.plays ?? 0),
		uniqueArtists: fits(artists) ? artists?.payload.total_artist_count : undefined,
		uniqueTracks: fits(recordings) ? recordings?.payload.total_recording_count : undefined,
		activeDays: days?.filter((b) => b.listen_count > 0).length,
		windowDays: windowDays(until ? { ...w, end: until } : w, firstPlayAt ?? (firstYear && firstYear * 1000)),
		firstPlayAt,
		dataUntil: until,
		service: ages.length
			? {
					countedAt: Math.min(...ages),
					playsAt,
					mixed: mixed || undefined,
					missing: missing || undefined,
					removed: removed || undefined,
				}
			: undefined,
	};
}

const trackRows = (plays: Listen[], a: Pick<QueryArgs, "rank" | "limit">): TopTrack[] =>
	mergeTracks(tally(plays.map((l) => l.track)).map(strip), a);

/** The days of a window since the account's first listen, asked for only when it isn't clear from those in it. */
async function daysKnown(w: PeriodWindow, first: number, signal?: AbortSignal): Promise<number | undefined> {
	const days = windowDays(w);
	if (days < STYLE_DAYS || dateKey(first) === dateKey(w.start)) return days;
	const oldest = await oldestListen(signal).catch(() => undefined);
	signal?.throwIfAborted();
	return oldest && knownDays(w, oldest);
}

async function listensSummary(plays: Listen[], w: PeriodWindow, signal?: AbortSignal): Promise<Summary> {
	const first = plays.at(-1)?.at;
	const firstPlayAt = first && w.id === "all-time" ? first * 1000 : undefined;
	return {
		plays: plays.length,
		uniqueArtists: new Set(plays.flatMap((l) => l.artists.map((ar) => ar.key))).size,
		// By the rule of the list, which counts two recordings of a song as one.
		uniqueTracks: trackRows(plays, { rank: "streams", limit: Number.POSITIVE_INFINITY }).length,
		activeDays: new Set(plays.map((l) => dateKey(l.at * 1000))).size,
		windowDays: windowDays(w, firstPlayAt),
		knownDays: first && w.id !== "all-time" ? await daysKnown(w, first * 1000, signal) : undefined,
		firstPlayAt,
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
		const { plays, atLeast } = await everyListen(a.window, a.signal);
		return plays ? listensSummary(plays, a.window, a.signal) : statsSummary(a, atLeast);
	},

	async topTracks(a): Promise<TopTrack[]> {
		const { plays, atLeast } = await everyListen(a.window, a.signal);
		if (plays) return trackRows(plays, a);
		const { recordings, last_updated } = await statsList<LbRecordingsPayload>("recordings", a, atLeast);
		return mergeTracks(
			(recordings ?? []).map((t, i) => ({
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
				countedAt: countedAt({ last_updated }),
			})),
			a,
		);
	},

	async topArtists(a): Promise<TopArtist[]> {
		const { plays, atLeast } = await everyListen(a.window, a.signal);
		if (plays)
			return mergeSame(
				tally(plays.flatMap((l) => l.artists)).map((ar) => ({
					rank: ar.rank,
					id: ownId(ar.mbid),
					uri: lbUri("artist", ar.mbid, ar.name),
					name: ar.name,
					count: ar.count,
				})),
				a,
			);
		const { artists, last_updated } = await statsList<LbArtistsPayload>("artists", a, atLeast);
		return mergeSame(
			(artists ?? []).map((ar, i) => ({
				rank: i + 1,
				id: ownId(ar.artist_mbid),
				uri: lbUri("artist", ar.artist_mbid, ar.artist_name),
				name: ar.artist_name,
				count: ar.listen_count,
				countedAt: countedAt({ last_updated }),
			})),
			a,
		);
	},

	async topAlbums(a): Promise<TopAlbum[]> {
		const { plays, atLeast } = await everyListen(a.window, a.signal);
		if (plays) return mergeSame(tally(plays.map((l) => l.album).filter((x) => x !== null)).map(strip), a);
		// Release groups, so editions of one album count together (as on listenbrainz.org).
		const { release_groups, last_updated } = await statsList<LbReleaseGroupsPayload>("release-groups", a, atLeast);
		return mergeSame(
			(release_groups ?? []).map((g, i) => ({
				rank: i + 1,
				id: ownId(g.release_group_mbid),
				uri: lbUri("release-group", g.release_group_mbid, g.artist_name, g.release_group_name),
				name: g.release_group_name,
				artistName: g.artist_name,
				image: caaImage(g.caa_release_mbid, g.caa_id),
				count: g.listen_count,
				countedAt: countedAt({ last_updated }),
			})),
			a,
		);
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

	/** Counted from the listens as far as they are loaded; the months before that as ListenBrainz counted them. */
	async monthly({ window: w, signal }): Promise<MonthCount[]> {
		const span = await listensIn(w, signal);
		const by = new Map<string, number>();
		for (const l of span.plays) {
			const k = dateKey(l.at * 1000).slice(0, 7);
			by.set(k, (by.get(k) ?? 0) + 1);
		}
		const cut = span.partial ? dateKey(span.since * 1000).slice(0, 7) : "";
		const checked =
			cut && w.id === "this-year"
				? await checkedActivity(w, span.plays.length, signal).catch(() => signal?.throwIfAborted())
				: undefined;
		const older = new Map(
			(checked?.behind ? [] : (checked?.activity?.buckets ?? [])).map((b) => [
				utcKey(b.from_ts).slice(0, 7),
				b.listen_count,
			]),
		);
		return monthsOf(w).map(({ month }) => {
			const count = month <= cut ? older.get(month) : (by.get(month) ?? 0);
			return count === undefined ? { month, count: 0, unknown: true } : { month, count };
		});
	},
};
