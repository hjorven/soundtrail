/**
 * Compare with a friend, without a server.
 *
 * A "taste" is your top artists (and genres) with their play counts for one
 * period. It travels inside the link itself (#/compare?t=...), so nothing is
 * stored anywhere but in the two browsers. A ListenBrainz username works too:
 * its public stats are read straight from the API.
 *
 * The match is the overlap of the two listening shares: for every artist both
 * of you play, the smaller of your two shares counts. 100% means the same
 * artists in the same proportions; 0% means no artist in common. It is the
 * same number from both sides, so two friends always see the same score.
 *
 * Plays are the measure on both sides, whatever the lists are sorted by: a ListenBrainz profile
 * has nothing else, and shares of plays say nothing about shares of time.
 *
 * A source that only tells the order (stats.fm without Plus) has no shares. Then
 * the place in the list counts, on both sides: the same list is still 100%.
 *
 * "Last month" means another month every month, so a taste also says which
 * days it covers. The page only calls two periods the same when the days are.
 */
import { monthYear, shortDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import {
	dateKey,
	freeDays,
	PERIOD_IDS,
	type PeriodId,
	type PeriodWindow,
	periodLabel,
	periodWindow,
	spanText,
	type WeekStart,
	yearWindow,
} from "../../shared/providers/periods";
import type { Summary } from "../../shared/providers/types";
import type { RankMode } from "../../shared/settings/registry";

/** What both sides are ranked and counted by. */
export const MEASURE: RankMode = "streams";

export interface Taste {
	/** Display name the sender chose, if any. */
	name?: string;
	period: PeriodId;
	/**
	 * First and last day covered, as calendar dates (YYYY-MM-DD), so time zones don't matter.
	 * Both are missing in links made before they were added; all time has no first day.
	 */
	from?: string;
	to?: string;
	/** Made from the sample data: the artists don't exist. */
	sample?: boolean;
	/** Only the order is known; the counts are stand-ins made from it (see `rankWeight`). */
	ranks?: boolean;
	/** From a link whose artists were picked by listening time, as links could be before `MEASURE`. */
	byTime?: boolean;
	/** ListenBrainz wasn't done counting: some plays are missing, or deleted ones are still in. */
	incomplete?: boolean;
	artists: [name: string, count: number][];
	genres: [name: string, count: number][];
}

const MAX_ARTISTS = 50;
const MAX_GENRES = 10;
const MAX_TEXT = 120;
export const MAX_NAME = 40;

/** What a place in a list counts for when nobody knows the plays: 50 for the first, 1 for the 50th. */
export const rankWeight = (index: number): number => Math.max(1, MAX_ARTISTS - index);

/** Links from before `ranks` was in them: 50, 49, 48 ... all the way down is no one's listening. */
const looksRanked = (list: [string, number][]) => list.length >= 5 && list.every(([, c], i) => c === rankWeight(i));

/** By plays no artist has more than the one before, so this list was sorted by something else. */
const looksByTime = (list: [string, number][]) => list.some(([, c], i) => i > 0 && c > list[i - 1][1]);

/* ---------------- Link encoding ---------------- */

function toBase64Url(bytes: Uint8Array): string {
	let s = "";
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
	const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
	const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
	return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function encodeTaste(t: Taste): string {
	const body = {
		v: 1,
		n: t.name?.trim().slice(0, MAX_NAME) || undefined,
		// Browsers with an older version don't know free periods; the days beside it say which ones are meant.
		p: freeDays(t.period) ? "last-month" : t.period,
		f: t.from,
		u: t.to,
		s: t.sample ? 1 : undefined,
		r: t.ranks ? 1 : undefined,
		i: t.incomplete ? 1 : undefined,
		a: t.artists.slice(0, MAX_ARTISTS).map(([n, c]) => [n.slice(0, MAX_TEXT), Math.round(c)]),
		g: t.genres.slice(0, MAX_GENRES).map(([n, c]) => [n.slice(0, MAX_TEXT), Math.round(c)]),
	};
	return toBase64Url(new TextEncoder().encode(JSON.stringify(body)));
}

function pairs(v: unknown, max: number): [string, number][] | null {
	if (!Array.isArray(v)) return null;
	const out: [string, number][] = [];
	for (const x of v.slice(0, max)) {
		if (!Array.isArray(x) || typeof x[0] !== "string" || typeof x[1] !== "number") return null;
		const name = x[0].trim().slice(0, MAX_TEXT);
		if (!name || !Number.isFinite(x[1]) || x[1] <= 0) continue;
		out.push([name, x[1]]);
	}
	return out;
}

/** A real calendar date, or undefined ("2026-02-31" is none). */
function day(v: unknown): string | undefined {
	if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d$/.test(v)) return undefined;
	const ms = Date.parse(`${v}T00:00:00Z`);
	return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(v) ? v : undefined;
}

/** The link comes from anyone: every field is checked, and anything odd means "not a taste". */
export function decodeTaste(text: string): Taste | null {
	if (!text || text.length > 20_000) return null;
	try {
		const body = JSON.parse(new TextDecoder().decode(fromBase64Url(text))) as Record<string, unknown>;
		if (body?.v !== 1) return null;
		const period = (PERIOD_IDS as readonly string[]).includes(body.p as string) ? (body.p as PeriodId) : null;
		const artists = pairs(body.a, MAX_ARTISTS);
		const genres = body.g === undefined ? [] : pairs(body.g, MAX_GENRES);
		if (!period || !artists?.length || !genres) return null;
		const name = typeof body.n === "string" ? body.n.trim().slice(0, MAX_NAME) || undefined : undefined;
		const out: Taste = { name, period, artists, genres };
		const from = day(body.f);
		const to = day(body.u);
		if (to && (period === "all-time" || (from && from <= to))) {
			out.to = to;
			if (period !== "all-time") out.from = from;
		}
		if (body.s === 1) out.sample = true;
		if (body.i === 1) out.incomplete = true;
		if (body.r === 1 || looksRanked(artists)) out.ranks = true;
		else if (looksByTime(artists)) {
			out.byTime = true;
			artists.sort((a, b) => b[1] - a[1]);
		}
		return out;
	} catch {
		return null;
	}
}

/* ---------------- Matching ---------------- */

/**
 * "Beyoncé" = "beyonce", "The xx" = "xx", "Simon & Garfunkel" = "simon and garfunkel".
 * A name made only of signs ("!!!") stays as it is, or it would match nothing. Only accents on
 * Latin, Greek and Cyrillic letters go: in Japanese, Hindi or Thai the marks are part of the
 * letter ("パ" is not "ハ").
 */
export function normName(name: string): string {
	const plain = name
		.normalize("NFKD")
		.replace(/[\u0300-\u036f\ufe00-\ufe0f]/g, "")
		.normalize("NFC")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
		.trim()
		.replace(/^the /, "");
	return plain || name.trim().toLowerCase();
}

function shares(list: [string, number][]): Map<string, { name: string; share: number; rank: number }> {
	const total = list.reduce((s, [, c]) => s + c, 0) || 1;
	const m = new Map<string, { name: string; share: number; rank: number }>();
	list.forEach(([name, c], i) => {
		const k = normName(name);
		if (!k) return;
		const had = m.get(k);
		if (had) had.share += c / total;
		else m.set(k, { name, share: c / total, rank: i + 1 });
	});
	return m;
}

export interface SharedItem {
	name: string;
	mine: number;
	theirs: number;
	weight: number;
}

export interface Comparison {
	/** 0 to 1. */
	match: number;
	shared: SharedItem[];
	onlyMine: string[];
	onlyTheirs: string[];
	sharedGenres: string[];
	genreMatch: number;
	/** The place in the lists was compared, because one side doesn't know the plays. */
	byRank: boolean;
}

const byPlace = (list: [string, number][]) => list.map(([name], i): [string, number] => [name, rankWeight(i)]);

function overlap(a: [string, number][], b: [string, number][]) {
	const ma = shares(a);
	const mb = shares(b);
	let score = 0;
	const shared: SharedItem[] = [];
	for (const [k, x] of ma) {
		const y = mb.get(k);
		if (!y) continue;
		const w = Math.min(x.share, y.share);
		score += w;
		shared.push({ name: x.name, mine: x.rank, theirs: y.rank, weight: w });
	}
	shared.sort((p, q) => q.weight - p.weight || p.mine - q.mine);
	const only = (m: typeof ma, other: typeof mb) =>
		[...m.entries()].filter(([k]) => !other.has(k)).map(([, v]) => v.name);
	return { score: Math.min(1, score), shared, onlyA: only(ma, mb), onlyB: only(mb, ma) };
}

export function compareTastes(mine: Taste, theirs: Taste): Comparison {
	const byRank = !!(mine.ranks || theirs.ranks);
	const of = (list: [string, number][]) => (byRank ? byPlace(list) : list);
	const a = overlap(of(mine.artists), of(theirs.artists));
	const g = overlap(of(mine.genres), of(theirs.genres));
	return {
		match: a.score,
		shared: a.shared,
		onlyMine: a.onlyA,
		onlyTheirs: a.onlyB,
		sharedGenres: g.shared.map((x) => x.name),
		genreMatch: g.score,
		byRank,
	};
}

/**
 * The match as a whole number. 100 only for a full match and 0 only for none or less than
 * half a percent (then `match` is above 0), so number and words never contradict each other.
 */
export function matchPercent(match: number): number {
	const pct = Math.round(match * 100);
	return pct === 100 && match < 1 - 1e-9 ? 99 : pct;
}

/** Words for the score; plain, never a verdict on anyone's taste. */
export function matchWords(match: number): string {
	const pct = matchPercent(match);
	if (pct >= 85) return t("Practically the same playlist");
	if (pct >= 60) return t("Very close");
	if (pct >= 35) return t("A lot in common");
	if (pct >= 15) return t("Some common ground");
	if (match > 0) return t("A few crossings");
	return t("Two different trails");
}

/* ---------------- Which days ---------------- */

export type Span = Pick<Taste, "period" | "from" | "to">;

const DAY = 86_400_000;
const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / DAY;
/** Noon, so no clock change moves the date. */
const localDate = (key: string) => new Date(`${key}T12:00:00`);

/**
 * Where the counted plays end, when that is before today: with the data, or with the last time the
 * service counted. Its days are UTC days, so that time stands for noon of its UTC date. A list counted at
 * another time (`listAt`) than the plays per day, which say where the data ends, ends as many days earlier or later.
 */
export function countedUntil(
	{ dataUntil, lastEntryAt, service }: Pick<Summary, "dataUntil" | "lastEntryAt" | "service">,
	listAt?: number,
): number | undefined {
	if (!service) return dataUntil ?? lastEntryAt;
	const playsAt = service.playsAt;
	if (dataUntil !== undefined && listAt !== undefined && playsAt !== undefined) {
		const end = new Date(dataUntil);
		const days = Math.floor(listAt / DAY) - Math.floor(playsAt / DAY);
		if (days) return end.setDate(end.getDate() + days);
	}
	const d = new Date(service.countedAt - 1);
	const noon = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).getTime();
	return Math.min(noon, dataUntil ?? Number.POSITIVE_INFINITY);
}

/** The days a window covers; `dataUntil` when the data ends before the window does. */
export function spanOf(w: PeriodWindow, dataUntil?: number): Span {
	const to = dateKey(Math.min(w.end - 1, dataUntil ?? Number.POSITIVE_INFINITY));
	return w.id === "all-time" ? { period: w.id, to } : { period: w.id, from: dateKey(w.start), to };
}

/**
 * The days a list covers that was fetched at `fetchedAt`. Without a network that can be a saved
 * copy from another day, and its "last month" is the one before that day.
 */
export function spanOfList(w: PeriodWindow, fetchedAt: number, weekStart: WeekStart, dataUntil?: number): Span {
	const older = dateKey(fetchedAt) < dateKey(w.end - 1);
	return spanOf(older ? periodWindow(w.id, fetchedAt, weekStart) : w, dataUntil);
}

/**
 * The days a ListenBrainz profile's numbers cover, in UTC as it counts them. `to_ts` is where the
 * calendar period ends, often still ahead; the numbers only go as far as `last_updated`.
 */
export function statsSpan(
	period: PeriodId,
	{ from_ts, to_ts, last_updated }: { from_ts?: number; to_ts?: number; last_updated?: number },
	now: number,
): Span {
	if (!from_ts || !to_ts || to_ts <= from_ts) return { period };
	const day = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
	const counted = Math.min(to_ts - 1, now / 1000, last_updated || Number.POSITIVE_INFINITY);
	const to = day(Math.max(from_ts, counted));
	return period === "all-time" ? { period, to } : { period, from: day(from_ts), to };
}

/** Days in both spans as a share of the days in either; undefined when a link doesn't say its days. */
export function sharedDays(a: Span, b: Span): number | undefined {
	if (a.period === "all-time" && b.period === "all-time") return 1;
	if (a.period === "all-time" || b.period === "all-time") return 0;
	if (!a.from || !a.to || !b.from || !b.to) return undefined;
	const [a0, a1, b0, b1] = [a.from, a.to, b.from, b.to].map(dayNumber);
	const both = Math.min(a1, b1) - Math.max(a0, b0) + 1;
	return Math.max(0, both) / (Math.max(a1, b1) - Math.min(a0, b0) + 1);
}

/** The same days, give or take one at either end of a longer period (a link from yesterday). */
function sameDays(a: Span, b: Span): boolean {
	if (!a.to || !b.to || Math.abs(dayNumber(a.to) - dayNumber(b.to)) > 1) return false;
	if (a.period === "all-time" && b.period === "all-time") return true;
	return a.from !== undefined && b.from !== undefined
		? Math.abs(dayNumber(a.from) - dayNumber(b.from)) <= 1 && (sharedDays(a, b) ?? 0) >= 0.9
		: false;
}

/**
 * What to call a span today: "Last month" only while that still means those days, else the
 * dates themselves. `known` is false for an old link that names a period but no days.
 */
export function spanLabel(s: Span, now: number, weekStart: WeekStart): { text: string; known: boolean } {
	const label = periodLabel(s.period);
	if (!s.to) return { text: label, known: s.period === "all-time" };
	if (sameDays(s, spanOf(periodWindow(s.period, now, weekStart)))) return { text: label, known: true };
	return { text: spanDates(s), known: true };
}

/** "Nov 1 to 20, 2026", or "All time up to Dec 3, 2026"; the period's name when the days aren't known. */
export function spanDates(s: Span): string {
	const label = periodLabel(s.period);
	if (!s.to) return label;
	if (s.from) return spanText(localDate(s.from).getTime(), localDate(s.to).getTime());
	return t("{period} up to {date}", { period: label, date: shortDate(localDate(s.to)) });
}

/** The window for exactly these days; undefined when they aren't known or it's all time. */
export function windowOfDays(s: Span): PeriodWindow | undefined {
	if (!s.from || !s.to) return undefined;
	const start = new Date(`${s.from}T00:00:00`).getTime();
	const last = localDate(s.to);
	return {
		id: s.period,
		start,
		end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime(),
	};
}

/* ---------------- Two periods of your own ---------------- */

/** A period, a year ("y2025") or a month ("m2025-11"). */
export type SideId = string;

export function sideWindow(id: SideId, now: number, weekStart: WeekStart): PeriodWindow | null {
	if ((PERIOD_IDS as readonly string[]).includes(id) || freeDays(id))
		return periodWindow(id as PeriodId, now, weekStart);
	const year = /^y(\d{4})$/.exec(id);
	if (year) return yearWindow(Number(year[1]), now);
	const month = /^m(\d{4})-(0[1-9]|1[0-2])$/.exec(id);
	if (!month) return null;
	const [y, m] = [Number(month[1]), Number(month[2]) - 1];
	return {
		id: "last-month",
		start: new Date(y, m, 1).getTime(),
		end: Math.min(new Date(y, m + 1, 1).getTime(), now + 1),
	};
}

export function sideLabel(id: SideId): string {
	if ((PERIOD_IDS as readonly string[]).includes(id) || freeDays(id)) return periodLabel(id as PeriodId);
	if (id[0] === "y") return id.slice(1);
	return monthYear(localDate(`${id.slice(1)}-15`), "long");
}

/** From the first to the last play of the history, where that is known. */
export interface DataSpan {
	first?: number;
	/** Only when the data ends before today. */
	until?: number;
}

/**
 * Whether two choices mean the same days ("2025" and 1 January to 31 December 2025 on the
 * ruler). With `data` only the days that have plays count: for someone who started this year,
 * "This year" and "All time" are the same.
 */
export function sameSide(a: SideId, b: SideId, now: number, weekStart: WeekStart, data: DataSpan = {}): boolean {
	if (a === b) return true;
	const [x, y] = [sideWindow(a, now, weekStart), sideWindow(b, now, weekStart)];
	if (!x || !y) return false;
	const days = (w: PeriodWindow, { first = w.start, until = w.end }: DataSpan) => {
		const [from, to] = [dateKey(Math.max(w.start, first)), dateKey(Math.min(w.end - 1, until))];
		return from <= to ? `${from} ${to}` : undefined;
	};
	const inData = [days(x, data), days(y, data)];
	return inData[0] && inData[1] ? inData[0] === inData[1] : days(x, {}) === days(y, {});
}

export interface SideOptions {
	periods: PeriodId[];
	years: SideId[];
	months: SideId[];
	/** Two of them that hold the same plays make no comparison. */
	same: (a: SideId, b: SideId) => boolean;
}

/** How many past months are offered one by one. */
const MONTHS_BACK = 24;

/**
 * What can be chosen: the source's own periods, and for sources that answer for any span the
 * past years and months from the first play to the last. This year and the running and last
 * month are periods already. Nothing that lies outside the data as a whole is offered: an
 * export is often older than "this month", and in January than "this year".
 */
export function sideOptions(
	periods: PeriodId[],
	data: DataSpan,
	now: number,
	weekStart: WeekStart = "monday",
): SideOptions {
	const { first, until = now } = data;
	const holds = (id: SideId) => {
		const w = sideWindow(id, now, weekStart);
		return !!w && w.start <= until && (first === undefined || w.end > first);
	};
	const years: SideId[] = [];
	const months: SideId[] = [];
	if (first !== undefined) {
		const d = new Date(now);
		const end = new Date(until);
		const ago = (d.getFullYear() - end.getFullYear()) * 12 + d.getMonth() - end.getMonth();
		for (let y = d.getFullYear() - 1; y >= new Date(first).getFullYear(); y--) years.push(`y${y}`);
		for (let i = Math.max(2, ago); i <= ago + MONTHS_BACK; i++)
			months.push(`m${dateKey(new Date(d.getFullYear(), d.getMonth() - i, 1).getTime()).slice(0, 7)}`);
	}
	return {
		periods: periods.filter(holds),
		years: years.filter(holds),
		months: months.filter(holds),
		same: (a, b) => sameSide(a, b, now, weekStart, data),
	};
}

/**
 * The pair to start with: this year against the last one, or the two nearest things the source
 * has. Undefined when there are no two that differ (all plays from one day).
 */
export function firstSides({ periods, years, months, same }: SideOptions): [SideId, SideId] | undefined {
	const has = (...ids: PeriodId[]): SideId[] => ids.filter((id) => periods.includes(id));
	const long = [...periods].reverse();
	const pairs = [
		[...has("this-year"), ...years],
		has("this-month", "last-month"),
		months,
		...long.slice(1).map((id) => [id, long[0]]),
	];
	const pair = pairs.find(([a, b]) => a && b && !same(a, b));
	return pair && [pair[0], pair[1]];
}

/* ---------------- Who you compare with, as remembered in this browser ---------------- */

export type Partner =
	| { kind: "link"; taste: Taste }
	| { kind: "listenbrainz"; name: string }
	| { kind: "me"; a: SideId; b: SideId };

/** A link's code as it came, "lb:name" or "me:this-year~y2025"; ":" and "~" never occur in a code. */
export function readPartner(stored: string): Partner | null {
	if (stored.startsWith("lb:")) return stored.length > 3 ? { kind: "listenbrainz", name: stored.slice(3) } : null;
	if (stored.startsWith("me:")) {
		const [a, b] = stored.slice(3).split("~");
		const ok = (id: string | undefined) => !!id && sideWindow(id, Date.now(), "monday") !== null;
		return ok(a) && ok(b) && !sameSide(a, b, Date.now(), "monday") ? { kind: "me", a, b } : null;
	}
	const taste = decodeTaste(stored);
	return taste && { kind: "link", taste };
}

export const listenBrainzPartner = (name: string): string => `lb:${name}`;
export const ownPartner = (a: SideId, b: SideId): string => `me:${a}~${b}`;
