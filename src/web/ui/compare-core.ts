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
 */

import { t } from "../../shared/i18n/i18n";
import type { PeriodId } from "../../shared/providers/periods";
import { PERIOD_IDS } from "../../shared/providers/periods";

export interface Taste {
	/** Display name the sender chose, if any. */
	name?: string;
	period: PeriodId;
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
		p: t.period,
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
		return { name, period, artists, genres };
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

/** Words for the score; plain, never a verdict on anyone's taste. */
export function matchWords(match: number): string {
	if (match >= 0.85) return t("Practically the same playlist");
	if (match >= 0.6) return t("Very close");
	if (match >= 0.35) return t("A lot in common");
	if (match >= 0.15) return t("Some common ground");
	if (match > 0) return t("A few crossings");
	return t("Two different trails");
}
