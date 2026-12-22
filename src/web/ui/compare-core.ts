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
 * "Last month" means another month every month, so a taste also says which
 * days it covers. The page only calls two periods the same when the days are.
 */

import { LOCALE, t } from "../../shared/i18n/i18n";
import {
	dateKey,
	freeDays,
	PERIOD_IDS,
	type PeriodId,
	type PeriodWindow,
	periodLabel,
	periodWindow,
	type WeekStart,
	yearWindow,
} from "../../shared/providers/periods";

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
	artists: [name: string, count: number][];
	genres: [name: string, count: number][];
}

const MAX_ARTISTS = 50;
const MAX_GENRES = 10;
const MAX_TEXT = 120;
export const MAX_NAME = 40;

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
		return out;
	} catch {
		return null;
	}
}

/* ---------------- Matching ---------------- */

/**
 * "Beyoncé" = "beyonce", "The xx" = "xx", "Simon & Garfunkel" = "simon and garfunkel".
 * A name made only of signs ("!!!") stays as it is, or it would match nothing.
 */
export function normName(name: string): string {
	const plain = name
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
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
}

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
	const a = overlap(mine.artists, theirs.artists);
	const g = overlap(mine.genres, theirs.genres);
	return {
		match: a.score,
		shared: a.shared,
		onlyMine: a.onlyA,
		onlyTheirs: a.onlyB,
		sharedGenres: g.shared.map((x) => x.name),
		genreMatch: g.score,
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

/** "Nov 1 – 30, 2026", or "All time up to Dec 3, 2026"; the period's name when the days aren't known. */
export function spanDates(s: Span): string {
	const label = periodLabel(s.period);
	if (!s.to) return label;
	const medium = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium" });
	return s.from
		? medium.formatRange(localDate(s.from), localDate(s.to))
		: t("{period} up to {date}", { period: label, date: medium.format(localDate(s.to)) });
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
	return localDate(`${id.slice(1)}-15`).toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
}

export interface SideOptions {
	periods: PeriodId[];
	years: SideId[];
	months: SideId[];
}

/** How many past months are offered one by one. */
const MONTHS_BACK = 24;

/**
 * What can be chosen: the source's own periods, and for sources that answer for any span the
 * past years and months back to the first play. This year and the running and last month are
 * periods already.
 */
export function sideOptions(periods: PeriodId[], firstPlayAt: number | undefined, now: number): SideOptions {
	const years: SideId[] = [];
	const months: SideId[] = [];
	if (firstPlayAt !== undefined) {
		const d = new Date(now);
		for (let y = d.getFullYear() - 1; y >= new Date(firstPlayAt).getFullYear(); y--) years.push(`y${y}`);
		for (let i = 2; i <= MONTHS_BACK; i++) {
			if (new Date(d.getFullYear(), d.getMonth() - i + 1, 1).getTime() <= firstPlayAt) break;
			months.push(`m${dateKey(new Date(d.getFullYear(), d.getMonth() - i, 1).getTime()).slice(0, 7)}`);
		}
	}
	return { periods, years, months };
}

/** The pair to start with: this year against the last one, or the two nearest things the source has. */
export function firstSides({ periods, years }: SideOptions): [SideId, SideId] {
	if (periods.includes("this-year") && years.length) return ["this-year", years[0]];
	if (periods.includes("this-month") && periods.includes("last-month")) return ["this-month", "last-month"];
	const long = [...periods].reverse();
	return [long[1] ?? long[0], long[0]];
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
		return ok(a) && ok(b) && a !== b ? { kind: "me", a, b } : null;
	}
	const taste = decodeTaste(stored);
	return taste && { kind: "link", taste };
}

export const listenBrainzPartner = (name: string): string => `lb:${name}`;
export const ownPartner = (a: SideId, b: SideId): string => `me:${a}~${b}`;
