/**
 * Data trail: what Spotify's "Extended streaming history" holds besides the
 * song. Every entry carries the device, the country, the IP address, why the
 * play started and why it ended, and a few switches (shuffle, offline,
 * private session). This module turns those fields into totals.
 *
 * Privacy decisions:
 * - The page reads totals, plus a handful of sample entries for its "one
 *   play" card. Beside them the browser keeps every entry once, in short form
 *   (the ledger), so that a file imported later adds to the picture and an
 *   entry in two files counts once. A backup file takes them along (trail-backup.ts).
 * - IP addresses are cut before anything is saved: IPv4 keeps its first two
 *   numbers, IPv6 its first two groups. To tell whether two entries had the
 *   same address, storage/data-trail.ts keeps a keyed code in place of it.
 * - Titles from private sessions are listed apart, never among the others.
 * - Usernames and user agents are never copied; the result only says how
 *   many entries carry them.
 * - Nothing is looked up anywhere. An address is never sent to a geo or
 *   provider service.
 * - Files come from anywhere, so every text is cleaned and capped, and an
 *   entry with an impossible date or length is left out, as among the plays.
 */
import { possiblePlay } from "./validate";

/** Raising this hides every saved trail until the next import. New fields are optional instead. */
export const DATA_TRAIL_VERSION = 1;
/**
 * How the totals were counted. 2 (December 2026): each entry once, days in
 * local time, home by period, private plays apart. Trails without it are older.
 */
export const TRAIL_RULES = 2;

const DAY_MS = 86_400_000;
/** Entries counted between two pauses. */
const STEP = 2_000;
/** Foreign plays less than this apart belong to one journey. */
const JOURNEY_GAP_MS = 48 * 3_600_000;
/** Home is the country that leads over this many days; staying shorter is a journey. */
const HOME_WINDOW_DAYS = 90;
const MAX_TEXT = 160;
/** Entries without a platform have a lane beside these. */
const MAX_DEVICES = 40;
const MAX_JOURNEYS = 60;
const MAX_STOPS = 12;
const MAX_NETWORKS = 12;
const MAX_SAMPLES = 12;
const MAX_FIELDS = 40;

export type DeviceFamily =
	| "android"
	| "ios"
	| "windows"
	| "mac"
	| "linux"
	| "web"
	| "playstation"
	| "xbox"
	| "tv"
	| "cast"
	| "speaker"
	| "car"
	| "watch"
	| "unknown"
	| "other";

export interface TrailDevice {
	family: DeviceFamily;
	/** The model as logged ("Google Pixel 7", "iPhone14,5"); absent when the entry only names the system. */
	model?: string;
	/** System versions seen with it ("Android 11"), oldest first, at most six. */
	systems: string[];
	systemCount: number;
	/** One platform value exactly as it stands in the file. */
	raw: string;
	plays: number;
	ms: number;
	first: number;
	last: number;
	/** Months with plays as [monthOf, plays], oldest first; absent on trails counted before December 2026. */
	months?: [number, number][];
}

/** Whether the file says which model it was. "Other" devices only have their raw text in that place. */
export const namesModel = (d: Pick<TrailDevice, "family" | "model">): boolean => !!d.model && d.family !== "other";

/** A calendar month as one number, in local time: neighbours are 1 apart, also over New Year. */
export function monthOf(ts: number): number {
	const d = new Date(ts);
	return d.getFullYear() * 12 + d.getMonth();
}

export interface TrailCountry {
	code: string;
	plays: number;
	/** Different days, in local time, with at least one play from there. */
	days: number;
	first: number;
	last: number;
}

/**
 * A stretch away from home, with its countries in the order they
 * first appeared. Each country once: a connection that flips between two
 * countries (roaming, a VPN) would otherwise read as twenty border crossings.
 */
export interface TrailJourney {
	from: number;
	to: number;
	plays: number;
	stops: string[];
	/** All countries, when the list above was cut. */
	stopCount: number;
}

/** A country that was home for a while, from its first to its last day with plays. */
export interface TrailHome {
	code: string;
	from: number;
	to: number;
}

export interface TrailNetwork {
	/** The cut address: "192.0" or "2001:db8". */
	prefix: string;
	v6: boolean;
	plays: number;
	/** Different full addresses inside it. */
	addresses: number;
	/** The addresses may be fewer, see `ips.atMost`. */
	atMost?: true;
	first: number;
	last: number;
}

export type EntryKind = "track" | "episode" | "audiobook" | "other";

/** One entry for the "one play" card. The address is already cut. */
export interface TrailEntry {
	ts: number;
	kind: EntryKind;
	title: string;
	by: string;
	ms: number;
	device: number;
	country: string;
	ip: string;
	ipV6: boolean;
	reasonStart: string;
	reasonEnd: string;
	shuffle: boolean | null;
	skipped: boolean | null;
	offline: boolean | null;
}

export interface Tri {
	yes: number;
	no: number;
	unknown: number;
}

export interface TrailTrack {
	title: string;
	by: string;
	plays: number;
	/** Times "next" was pressed on it (only in the pressed-next list). */
	nexted?: number;
}

export interface DataTrail {
	version: typeof DATA_TRAIL_VERSION;
	/** See TRAIL_RULES; absent on trails saved before it. */
	rules?: number;
	builtAt: number;
	entries: number;
	first: number;
	last: number;
	ms: number;
	/** Field names as they stand in the file, with how many entries fill them. */
	fields: { name: string; filled: number }[];
	kinds: Record<EntryKind, number>;
	/** By plays, most first: the most used ones, see `deviceCount`. */
	devices: TrailDevice[];
	/** All devices, also those the list above leaves out. */
	deviceCount: number;
	/** Devices whose model the file names, of all of them; absent on trails counted by an earlier version. */
	namedCount?: number;
	/** Country with the most plays; null when no entry has one. */
	home: string | null;
	/** Home over time, oldest first; more than one after a move. */
	homes?: TrailHome[];
	countries: TrailCountry[];
	/** Newest first. */
	journeys: TrailJourney[];
	journeyCount: number;
	ips: {
		entries: number;
		distinct: number;
		/**
		 * Some addresses are known only by codes of another browser (from a backup), so one of them
		 * can be the same as one counted here: there are `distinct` or fewer.
		 */
		atMost?: true;
		v4: number;
		v6: number;
		/** How often the address differed from the play before. */
		changes: number;
		networks: TrailNetwork[];
		networkCount: number;
	};
	/** [code, count], most first. */
	starts: [string, number][];
	ends: [string, number][];
	shuffle: Tri;
	skipped: Tri;
	offline: Tri;
	incognito: Tri;
	/** Plays that ended because the app quit unexpectedly. */
	crashes: number;
	private: { plays: number; ms: number; first: number; last: number; top: TrailTrack[] };
	nexted: TrailTrack[];
	samples: TrailEntry[];
}

/* ---------------- cleaning ---------------- */

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f]/g;
const text = (v: unknown, max = MAX_TEXT): string =>
	typeof v === "string" ? v.replace(CONTROL, " ").trim().slice(0, max) : "";
const bool = (v: unknown): boolean | null => (v === true ? true : v === false ? false : null);
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const REASON = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

/** "DE", or "" when the value is no country (Spotify writes ZZ for unknown). */
function country(v: unknown): string {
	const c = typeof v === "string" ? v.trim().toUpperCase() : "";
	return /^[A-Z]{2}$/.test(c) && c !== "ZZ" ? c : "";
}

/* ---------------- addresses ---------------- */

export interface CutIp {
	/** The whole address, normalised; never stored, only counted. */
	full: string;
	prefix: string;
	v6: boolean;
}

/**
 * Reads an address and cuts it. IPv4 "192.0.2.7" keeps "192.0"; IPv6
 * "2001:db8:ab::1" keeps "2001:db8". Anything that isn't an address is null.
 */
export function cutIp(v: unknown): CutIp | null {
	if (typeof v !== "string") return null;
	let s = v.trim().toLowerCase();
	if (!s || s.length > 45) return null;
	// IPv4 written inside IPv6 ("::ffff:192.0.2.7") is an IPv4 address.
	const mapped = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
	if (mapped) s = mapped[1];
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
		const parts = s.split(".").map(Number);
		if (parts.some((n) => n > 255)) return null;
		return { full: parts.join("."), prefix: `${parts[0]}.${parts[1]}`, v6: false };
	}
	if (!/^[0-9a-f:]+$/.test(s) || !s.includes(":")) return null;
	const groups = s.split(":");
	if (groups.length < 3 || groups.length > 8 || groups.some((g) => g.length > 4)) return null;
	const head = groups.slice(0, 2).map((g) => g.replace(/^0+(?=.)/, ""));
	if (!head[0]) return null;
	return { full: s, prefix: head[1] ? `${head[0]}:${head[1]}` : head[0], v6: true };
}

/* ---------------- devices ---------------- */

export interface ParsedPlatform {
	family: DeviceFamily;
	model?: string;
	system?: string;
}

const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

// Spotify joins words with underscores ("sony_tv", "android_auto"), and "_"
// counts as a letter for \b, so the short words are matched between
// non-letters instead. No lookbehind: Safari before 16.4 can't read one, and
// a pattern it can't read stops the whole app from loading.
const CONSOLE = /playstation|xbox|(?:^|[^a-z])ps[345](?![a-z])/;
const TV = /tizen|webos|roku|(?:^|[^a-z])tv(?![a-z])/;
const CAR = /carplay|tesla|polestar|(?:^|[^a-z])(?:car|auto|bmw|volvo)(?![a-z])/;

/**
 * Reads Spotify's platform value. It comes in two styles: a bare word
 * ("android", "ios", "osx") or a full description
 * ("Android OS 13 API 33 (Google, Pixel 7)", "iOS 17.4 (iPhone14,5)",
 * "Windows 11 (10.0.22631; x64)", "web_player windows 11;chrome 120.0;desktop",
 * "Partner sonos_ppc Sonos;One").
 */
export function parsePlatform(raw: string): ParsedPlatform {
	const s = raw.toLowerCase();
	// To the last bracket: "(motorola, moto g(6) plus)" has one inside.
	const paren = raw.match(/\((.*)\)/)?.[1] ?? "";
	// "(Google, Pixel 7)" reads better without the comma.
	const parenModel = paren
		.split(",")
		.map((p) => p.trim())
		.filter(Boolean)
		.join(" ");
	if (!s || s === "not_applicable" || s === "unknown") return { family: "unknown" };
	if (/web[_ ]?player|^chrome$|^firefox$|^safari$|^edge$|^web$/.test(s)) {
		const browser = s.match(/(firefox|chrome|safari|edge|opera)[ /]?(\d+)?/);
		return { family: "web", system: browser ? title(browser[1]) + (browser[2] ? ` ${browser[2]}` : "") : undefined };
	}
	// An Echo with a screen describes itself like a phone: "Android OS 13 API 33 (Amazon, Echo Show)".
	if (/^android\b.*\bos\b/.test(s) && /echo|alexa/.test(s))
		return { family: "speaker", model: parenModel || undefined };
	if (/partner|cast|sonos|echo|alexa|speaker|receiver|avr|homepod/.test(s)) {
		if (/cast/.test(s)) return { family: "cast" };
		if (CONSOLE.test(s)) return { family: /xbox/.test(s) ? "xbox" : "playstation" };
		if (TV.test(s)) return { family: "tv" };
		if (CAR.test(s)) return { family: "car" };
		// "Partner <id> <maker>;<model>;…": the maker and model after the id.
		const rest = raw
			.replace(/^partner\s+\S+\s*/i, "")
			.split(";")
			.map((p) => p.replace(/_/g, " ").trim())
			.filter(Boolean);
		return { family: "speaker", model: rest.slice(0, 2).join(" ").slice(0, 60) || undefined };
	}
	if (CONSOLE.test(s)) return { family: /xbox/.test(s) ? "xbox" : "playstation" };
	if (TV.test(s)) return { family: "tv" };
	if (CAR.test(s)) return { family: "car" };
	if (/watch|wear_?os|garmin|fitbit/.test(s)) return { family: "watch" };
	if (/android/.test(s)) {
		const os = raw.match(/OS\s+([\d.]+)/i)?.[1];
		return { family: "android", model: parenModel || undefined, system: os ? `Android ${os}` : undefined };
	}
	if (/^ios|iphone|ipad|ipod/.test(s)) {
		const os = raw.match(/iOS\s+([\d.]+)/i)?.[1];
		return { family: "ios", model: paren.trim() || undefined, system: os ? `iOS ${os}` : undefined };
	}
	if (/windows/.test(s)) {
		const os = raw.match(/Windows\s+([\d.]+)/i)?.[1];
		return { family: "windows", system: os ? `Windows ${os}` : undefined };
	}
	if (/os ?x|macos|^mac\b/.test(s)) {
		const os = raw.match(/(?:OS X|macOS)\s+([\d.]+)/i)?.[1];
		return { family: "mac", system: os ? `macOS ${os}` : undefined };
	}
	if (/linux/.test(s)) return { family: "linux" };
	return { family: "other", model: raw.slice(0, 60) };
}

/* ---------------- collecting ---------------- */

/** What was played, once per song, episode or chapter. */
interface TrailItem {
	kind: EntryKind;
	title: string;
	by: string;
	uri: string;
}

/**
 * An address: `id` is the whole one, or storage's code for it. `key` names the key a code was made
 * with, because the same address has another code in every browser. A whole address has none, and
 * neither have codes kept before keys were named; those count as this browser's own.
 */
export interface TrailAddress {
	id: string;
	prefix: string;
	v6: boolean;
	key?: string;
}

/** An entry that came twice, with a different code for its address each time: how often for these two. */
interface SameAddress {
	a: TrailAddress;
	b: TrailAddress;
	n: number;
}

type Column = Uint8Array | Uint16Array | Uint32Array;

/**
 * Every entry once, as columns: text values stand in a list and the column
 * holds their place in it. It is what a later import is added to, so five
 * files picked one after another count like all five at once.
 *
 * Straight from the collector, `addresses` holds whole addresses. Storage
 * replaces each with a code before anything is written (storage/data-trail.ts).
 */
export interface TrailLedger {
	v: 1;
	ts: Float64Array;
	ms: Float64Array;
	items: TrailItem[];
	item: Column;
	/** The platform values as logged, so a better reading of them reaches entries kept earlier. */
	platforms: string[];
	platform: Column;
	/** In these four columns 0 is "not there" and n is the list's entry n - 1. */
	countries: string[];
	country: Column;
	addresses: TrailAddress[];
	address: Column;
	reasons: string[];
	start: Column;
	end: Column;
	/** Which fields an entry fills: the names, separated by commas. */
	shapes: string[];
	shape: Column;
	/** Two bits each for shuffle, skipped, offline and private session: 0 unknown, 1 no, 2 yes. */
	flags: Column;
}

const tri = (): Tri => ({ yes: 0, no: 0, unknown: 0 });
const count = (t: Tri, v: boolean | null) => {
	if (v === true) t.yes++;
	else if (v === false) t.no++;
	else t.unknown++;
};
const bump = <K>(m: Map<K, number>, k: K, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

const toBits = (v: boolean | null) => (v === null ? 0 : v ? 2 : 1);
const fromBits = (flags: number, shift: number): boolean | null => {
	const b = (flags >> shift) & 3;
	return b === 0 ? null : b === 2;
};

/** Numbers each new value, so the columns hold small integers instead of texts. */
class Ids<T = string> {
	private map = new Map<string, number>();
	readonly values: T[] = [];
	of(key: string, value: () => T): number {
		let id = this.map.get(key);
		if (id === undefined) {
			id = this.values.length;
			this.map.set(key, id);
			this.values.push(value());
		}
		return id;
	}
}
const textId = (ids: Ids, v: string) => ids.of(v, () => v);

/** The smallest column that holds the values: a long history is a few megabytes, not dozens. */
function pack(values: number[]): Column {
	let max = 0;
	for (const v of values) if (v > max) max = v;
	return max < 256 ? Uint8Array.from(values) : max < 65_536 ? Uint16Array.from(values) : Uint32Array.from(values);
}

/** Hands out the local calendar day of rising times; a day ends at local midnight, also when the clocks change. */
function dayCounter(): (ts: number) => number {
	let from = 1;
	let to = 0;
	let key = 0;
	return (ts) => {
		if (ts < from || ts >= to) {
			const d = new Date(ts);
			const [y, m, date] = [d.getFullYear(), d.getMonth(), d.getDate()];
			from = new Date(y, m, date).getTime();
			to = new Date(y, m, date + 1).getTime();
			// Days since 1970 on the calendar, whatever the hours: neighbours are always 1 apart.
			key = Date.UTC(y, m, date) / DAY_MS;
		}
		return key;
	};
}

/** One day's plays by country, each day adding up to 1, so one long evening doesn't outweigh a week. */
interface CountryDay {
	day: number;
	first: number;
	last: number;
	weight: Map<number, number>;
}

interface HomeSpan {
	country: number;
	/** Indices into the days, both included. */
	from: number;
	to: number;
}

/**
 * Where home was, over time. For each day it is the country that leads in the
 * 90 days around it. A stretch has to last 90 days itself to count as a move;
 * anything shorter is a journey and stays with the home beside it.
 */
function findHomes(days: CountryDay[]): HomeSpan[] {
	const spans: HomeSpan[] = [];
	const sum = new Map<number, number>();
	const half = HOME_WINDOW_DAYS / 2;
	let lo = 0;
	let hi = 0;
	for (let i = 0; i < days.length; i++) {
		for (; hi < days.length && days[hi].day <= days[i].day + half; hi++)
			for (const [c, w] of days[hi].weight) bump(sum, c, w);
		for (; days[lo].day < days[i].day - half; lo++) for (const [c, w] of days[lo].weight) bump(sum, c, -w);
		const before = spans[spans.length - 1];
		let best = before?.country ?? -1;
		// The small margin keeps rounding from flipping a tie back and forth.
		for (const [c, w] of sum) if (best < 0 || w > (sum.get(best) ?? 0) + 1e-6) best = c;
		if (before?.country === best) before.to = i;
		else spans.push({ country: best, from: i, to: i });
	}

	const length = (s: HomeSpan) => days[s.to].day - days[s.from].day + 1;
	while (spans.length > 1) {
		let short = 0;
		for (let i = 1; i < spans.length; i++) if (length(spans[i]) < length(spans[short])) short = i;
		if (length(spans[short]) >= HOME_WINDOW_DAYS) break;
		const [before, after] = [spans[short - 1], spans[short + 1]];
		if (before && after && before.country === after.country) {
			before.to = after.to;
			spans.splice(short, 2);
		} else if (before && (!after || length(before) >= length(after))) {
			before.to = spans[short].to;
			spans.splice(short, 1);
		} else {
			after.from = spans[short].from;
			spans.splice(short, 1);
		}
	}

	// The window blurs the day of a move; put it where it splits the two countries best.
	for (let i = 1; i < spans.length; i++) {
		const [a, b] = [spans[i - 1], spans[i]];
		const near = days[b.from].day;
		let score = 0;
		let top = Number.NEGATIVE_INFINITY;
		let cut = b.from;
		for (let d = a.from; d < b.to; d++) {
			if (days[d].day < near - HOME_WINDOW_DAYS) continue;
			if (days[d].day > near + HOME_WINDOW_DAYS) break;
			score += (days[d].weight.get(a.country) ?? 0) - (days[d].weight.get(b.country) ?? 0);
			if (score > top) {
				top = score;
				cut = d + 1;
			}
		}
		a.to = cut - 1;
		b.from = cut;
	}
	return spans;
}

/**
 * Takes entries in any order and any number of files, each entry once, then
 * `finish()` returns the totals. The same entry is the same moment, the same
 * song and the same length: a file picked twice, or a zip together with a
 * file unpacked from it, adds nothing.
 */
export class DataTrailCollector {
	/** Every entry's place, by what makes it the same entry. */
	private seen = new Map<string, number>();
	private items = new Ids<TrailItem>();
	private platforms = new Ids();
	private countries = new Ids();
	private addresses = new Ids<TrailAddress>();
	private same = new Map<string, SameAddress>();
	private reasons = new Ids();
	private shapes = new Ids();
	private fieldNames = new Set<string>();
	private ts: number[] = [];
	private ms: number[] = [];
	private item: number[] = [];
	private platform: number[] = [];
	private country: number[] = [];
	private address: number[] = [];
	private start: number[] = [];
	private end: number[] = [];
	private shape: number[] = [];
	private flags: number[] = [];
	private readonly now = Date.now();
	/** Kept entries left out because their date or length is impossible. */
	dropped = 0;

	/** `own` is the name of this browser's key for address codes, where the entries hold codes. */
	constructor(private own?: string) {}

	add(records: unknown[]): void {
		for (const r of records) if (r && typeof r === "object") this.one(r as Record<string, unknown>);
	}

	/** Adds entries kept from an earlier import, or a part of them so the caller can pause in between. */
	addLedger(l: TrailLedger, from = 0, to = l.ts.length): void {
		const end = Math.min(to, l.ts.length);
		for (let i = from; i < end; i++) {
			// Kept before such entries were left out.
			if (!possiblePlay(l.ts[i] - l.ms[i], l.ms[i], this.now)) {
				this.dropped++;
				continue;
			}
			const item = l.items[l.item[i]];
			const id = this.itemId(item);
			const address = l.addresses[l.address[i] - 1];
			if (this.known(l.ts[i], id, l.ms[i], address)) continue;
			const country = l.countries[l.country[i] - 1];
			const start = l.reasons[l.start[i] - 1];
			const stop = l.reasons[l.end[i] - 1];
			this.push(l.ts[i], l.ms[i], id, l.platforms[l.platform[i]], country, address, start, stop, l.shapes[l.shape[i]]);
			this.flags.push(l.flags[i]);
		}
	}

	private itemId(item: TrailItem): number {
		return this.items.of(`${item.kind}|${item.uri}|${item.title}|${item.by}`, () => item);
	}

	private known(ts: number, item: number, ms: number, address: TrailAddress | undefined): boolean {
		const { uri, title } = this.items.values[item];
		// By uri where there is one: an album renamed between two exports is still the same entry.
		const key = `${ts}|${ms}|${uri || item}`;
		const at = this.seen.get(key);
		if (at === undefined) {
			this.seen.set(key, this.ts.length);
			return false;
		}
		const before = this.addresses.values[this.address[at] - 1];
		if (before && address && before.id !== address.id && (uri || title)) this.pair(before, address);
		return true;
	}

	/** The same entry has the same address: two codes for it from different keys mean one address. */
	private pair(a: TrailAddress, b: TrailAddress): void {
		if (a.key === b.key || a.prefix !== b.prefix || a.v6 !== b.v6) return;
		const key = `${a.id}|${b.id}`;
		const pair = this.same.get(key);
		if (pair) pair.n++;
		else this.same.set(key, { a, b, n: 1 });
	}

	/** This browser's own codes first, then those without a key's name, then a backup's. */
	private rank(a: TrailAddress): number {
		return a.key === this.own ? 2 : a.key === undefined ? 1 : 0;
	}

	/**
	 * Puts one code in place of two that mean the same address. The pairs seen most often go first,
	 * and a code stands for one address per key, so a stray entry can't join two real addresses.
	 */
	private joinAddresses(): void {
		if (this.same.size === 0) return;
		const into = new Map<string, TrailAddress>();
		const taken = new Set<string>();
		const end = (a: TrailAddress): TrailAddress => {
			let at = a;
			for (let next = into.get(at.id); next; next = into.get(at.id)) at = next;
			return at;
		};
		for (const { a, b } of [...this.same.values()].sort((x, y) => y.n - x.n)) {
			// Towards the higher rank, then the smaller id, so the order of the files doesn't matter.
			const swap = this.rank(a) - this.rank(b) || (a.id < b.id ? 1 : -1);
			const [to, from] = swap > 0 ? [a, b] : [b, a];
			const place = `${to.id}|${from.key ?? ""}`;
			if (into.has(from.id) || taken.has(place) || end(to).id === from.id) continue;
			into.set(from.id, to);
			taken.add(place);
		}
		this.same.clear();
		const joined = new Ids<TrailAddress>();
		const places = this.addresses.values.map((a) => {
			const to = end(a);
			return joined.of(to.id, () => to) + 1;
		});
		this.addresses = joined;
		for (let i = 0; i < this.address.length; i++) if (this.address[i]) this.address[i] = places[this.address[i] - 1];
	}

	private addressId(address: TrailAddress): number {
		const id = this.addresses.of(address.id, () => address);
		// The same code again, now with its key's name.
		if (this.rank(address) > this.rank(this.addresses.values[id])) this.addresses.values[id] = address;
		return id;
	}

	/** Networks with addresses from more than one key: the same address can be in there twice. */
	private unsure(): Set<string> {
		const keys = new Map<string, string>();
		const out = new Set<string>();
		for (const a of this.addresses.values) {
			const key = this.rank(a) > 0 ? "" : (a.key ?? "");
			const had = keys.get(a.prefix);
			if (had === undefined) keys.set(a.prefix, key);
			else if (had !== key) out.add(a.prefix);
		}
		return out;
	}

	private push(
		ts: number,
		ms: number,
		item: number,
		platform: string,
		country: string | undefined,
		address: TrailAddress | undefined,
		start: string | undefined,
		end: string | undefined,
		shape: string,
	): void {
		this.ts.push(ts);
		this.ms.push(ms);
		this.item.push(item);
		this.platform.push(textId(this.platforms, platform));
		this.country.push(country ? textId(this.countries, country) + 1 : 0);
		this.address.push(address ? this.addressId(address) + 1 : 0);
		this.start.push(start ? textId(this.reasons, start) + 1 : 0);
		this.end.push(end ? textId(this.reasons, end) + 1 : 0);
		this.shape.push(textId(this.shapes, shape));
	}

	private one(r: Record<string, unknown>): void {
		const ts = typeof r.ts === "string" ? Date.parse(r.ts) : Number.NaN;
		const played = typeof r.ms_played === "number" ? r.ms_played : 0;
		// `ts` is when the play ended.
		if (!possiblePlay(ts - played, played, this.now)) return;

		// What was played.
		const item: TrailItem = { kind: "other", title: "", by: "", uri: "" };
		if (text(r.master_metadata_track_name)) {
			item.kind = "track";
			item.title = text(r.master_metadata_track_name);
			item.by = text(r.master_metadata_album_artist_name);
			item.uri = text(r.spotify_track_uri);
		} else if (text(r.episode_name)) {
			item.kind = "episode";
			item.title = text(r.episode_name);
			item.by = text(r.episode_show_name);
			item.uri = text(r.spotify_episode_uri);
		} else if (text(r.audiobook_title)) {
			item.kind = "audiobook";
			item.title = text(r.audiobook_chapter_title) || text(r.audiobook_title);
			item.by = text(r.audiobook_title);
			item.uri = text(r.audiobook_chapter_uri) || text(r.audiobook_uri);
		}
		const id = this.itemId(item);
		const ip = cutIp(r.ip_addr ?? r.ip_addr_decrypted);
		const address = ip ? { id: ip.full, prefix: ip.prefix, v6: ip.v6 } : undefined;
		if (this.known(ts, id, played, address)) return;

		const filled: string[] = [];
		for (const k of Object.keys(r)) {
			const v = r[k];
			if (v === null || v === undefined || v === "" || !FIELD_NAME.test(k)) continue;
			if (!this.fieldNames.has(k)) {
				if (this.fieldNames.size >= MAX_FIELDS) continue;
				this.fieldNames.add(k);
			}
			filled.push(k);
		}

		const start = text(r.reason_start, 40).toLowerCase();
		const end = text(r.reason_end, 40).toLowerCase();
		this.push(
			ts,
			played,
			id,
			text(r.platform, 120),
			country(r.conn_country),
			address,
			REASON.test(start) ? start : "",
			REASON.test(end) ? end : "",
			filled.join(","),
		);
		this.flags.push(
			toBits(bool(r.shuffle)) |
				(toBits(bool(r.skipped)) << 2) |
				(toBits(bool(r.offline)) << 4) |
				(toBits(bool(r.incognito_mode)) << 6),
		);
	}

	/** Every entry taken in, for storage to add to what it has; null when none could be read. */
	entries(): TrailLedger | null {
		if (this.ts.length === 0) return null;
		this.joinAddresses();
		return {
			v: 1,
			ts: Float64Array.from(this.ts),
			ms: Float64Array.from(this.ms),
			items: this.items.values,
			item: pack(this.item),
			platforms: this.platforms.values,
			platform: pack(this.platform),
			countries: this.countries.values,
			country: pack(this.country),
			addresses: this.addresses.values,
			address: pack(this.address),
			reasons: this.reasons.values,
			start: pack(this.start),
			end: pack(this.end),
			shapes: this.shapes.values,
			shape: pack(this.shape),
			flags: pack(this.flags),
		};
	}

	/** The totals, or null when no entry could be read. */
	finish(now = Date.now()): DataTrail | null {
		const steps = this.steps(now);
		for (;;) {
			const step = steps.next();
			if (step.done) return step.value;
		}
	}

	/** The same in short steps: the caller can let the page breathe after each. */
	*steps(now = Date.now()): Generator<void, DataTrail | null> {
		if (this.ts.length === 0) return null;
		this.joinAddresses();
		const { ts: at, ms: length } = this;
		const itemOf = (i: number) => this.items.values[this.item[i]];
		// In time order, and never by which file came first: the same entries always give the same page.
		const order = at
			.map((_, i) => i)
			.sort((a, b) => {
				const d = at[a] - at[b] || length[a] - length[b];
				if (d) return d;
				const [x, y] = [itemOf(a), itemOf(b)];
				return x.uri < y.uri ? -1 : x.uri > y.uri ? 1 : x.title < y.title ? -1 : x.title > y.title ? 1 : 0;
			});
		const first = at[order[0]];
		const last = at[order[order.length - 1]];

		const parsed = this.platforms.values.map((raw) => {
			const p = parsePlatform(raw);
			// One device per family and model: a phone stays one device across system updates.
			return { ...p, key: `${p.family}|${(p.model ?? "").toLowerCase()}` };
		});
		type DeviceAcc = TrailDevice & { key: string; months: [number, number][] };
		const devices = new Map<string, DeviceAcc>();
		const perCountry = new Map<number, TrailCountry & { lastDay: number }>();
		const countryDays: CountryDay[] = [];
		const nets = new Map<string, TrailNetwork & { set: Set<number> }>();
		const tracks = new Map<string, TrailTrack & { nexted: number; private: number }>();
		const samples = new Map<string, number>();
		const shapeCounts = new Map<number, number>();
		const startCounts = new Map<number, number>();
		const endCounts = new Map<number, number>();
		const kinds: Record<EntryKind, number> = { track: 0, episode: 0, audiobook: 0, other: 0 };
		const [shuffle, skipped, offline, incognito] = [tri(), tri(), tri(), tri()];
		const secret = { ms: 0, first: 0, last: 0 };
		let ms = 0;
		let ipEntries = 0;
		let changes = 0;
		let prevAddress = 0;
		const dayOf = dayCounter();

		for (let n = 0; n < order.length; n++) {
			if (n % STEP === 0) yield;
			const i = order[n];
			const ts = at[i];
			const played = length[i];
			const item = itemOf(i);
			ms += played;
			kinds[item.kind]++;
			bump(shapeCounts, this.shape[i]);
			if (this.start[i]) bump(startCounts, this.start[i]);
			if (this.end[i]) bump(endCounts, this.end[i]);
			const flags = this.flags[i];
			const hidden = fromBits(flags, 6);
			count(shuffle, fromBits(flags, 0));
			count(skipped, fromBits(flags, 2));
			count(offline, fromBits(flags, 4));
			count(incognito, hidden);
			if (hidden) {
				secret.ms += played;
				secret.first ||= ts;
				secret.last = ts;
			}

			// Device.
			const platform = parsed[this.platform[i]];
			let dev = devices.get(platform.key);
			if (!dev) {
				const { key, family, model } = platform;
				const raw = this.platforms.values[this.platform[i]];
				dev = {
					key,
					family,
					model,
					systems: [],
					systemCount: 0,
					raw,
					plays: 0,
					ms: 0,
					first: ts,
					last: ts,
					months: [],
				};
				devices.set(key, dev);
			}
			dev.plays++;
			dev.ms += played;
			dev.last = ts;
			const month = monthOf(ts);
			const latest = dev.months[dev.months.length - 1];
			if (latest?.[0] === month) latest[1]++;
			else dev.months.push([month, 1]);
			if (platform.system && !dev.systems.includes(platform.system)) dev.systems.push(platform.system);

			// Country.
			const c = this.country[i];
			if (c) {
				const day = dayOf(ts);
				let acc = perCountry.get(c);
				if (!acc) {
					acc = { code: this.countries.values[c - 1], plays: 0, days: 0, first: ts, last: ts, lastDay: -1 };
					perCountry.set(c, acc);
				}
				acc.plays++;
				acc.last = ts;
				if (acc.lastDay !== day) {
					acc.days++;
					acc.lastDay = day;
				}
				let today = countryDays[countryDays.length - 1];
				if (today?.day !== day) {
					today = { day, first: ts, last: ts, weight: new Map() };
					countryDays.push(today);
				}
				today.last = ts;
				bump(today.weight, c);
			}

			// Address.
			const a = this.address[i];
			if (a) {
				ipEntries++;
				if (prevAddress && a !== prevAddress) changes++;
				prevAddress = a;
				const { prefix, v6 } = this.addresses.values[a - 1];
				let net = nets.get(prefix);
				if (!net) {
					net = { prefix, v6, plays: 0, addresses: 0, first: ts, last: ts, set: new Set() };
					nets.set(prefix, net);
				}
				net.plays++;
				net.last = ts;
				net.set.add(a);
			}

			if (item.kind === "track") {
				const key = item.uri || `${item.title}|${item.by}`;
				let tr = tracks.get(key);
				if (!tr) {
					tr = { title: item.title, by: item.by, plays: 0, nexted: 0, private: 0 };
					tracks.set(key, tr);
				}
				// Private plays are only ever counted as private: a title from a private
				// session must not turn up in the open list of songs you pressed next on.
				if (hidden) tr.private++;
				else {
					tr.plays++;
					if (this.reasons.values[this.end[i] - 1] === "fwdbtn") tr.nexted++;
				}
			}

			// Sample entries: the latest one per device, country and offline state.
			// Private-session plays are left out; the card is for looking at, also over a shoulder.
			if (item.title && !hidden && a) samples.set(`${platform.key}|${c}|${fromBits(flags, 4) === true}`, i);
		}

		yield;
		for (const d of countryDays) {
			let sum = 0;
			for (const n of d.weight.values()) sum += n;
			for (const [c, n] of d.weight) d.weight.set(c, n / sum);
		}
		const countries: TrailCountry[] = [...perCountry.values()]
			.map(({ lastDay, ...c }) => c)
			.sort((a, b) => b.plays - a.plays);
		const homes = findHomes(countryDays);
		const journeys = this.journeys(order, countryDays, homes);
		yield;

		const unsure = this.unsure();
		const networks = [...nets.values()]
			.map(
				({ set, ...net }): TrailNetwork => ({
					...net,
					addresses: set.size,
					...(unsure.has(net.prefix) && { atMost: true }),
				}),
			)
			.sort((a, b) => b.plays - a.plays);
		const v6 = this.addresses.values.filter((x) => x.v6).length;

		const deviceList = [...devices.values()].sort((a, b) => b.plays - a.plays);
		// Entries without a platform get a lane of their own, but that lane is no device.
		const real = deviceList.filter((d) => d.family !== "unknown");
		const inList = new Set(real.slice(0, MAX_DEVICES));
		const kept = deviceList.filter((d) => d.family === "unknown" || inList.has(d));
		const indexOfKey = new Map(kept.map((d, i) => [d.key, i]));

		// Samples: the latest entry first, then whatever adds a device, a country or an offline play.
		const deviceKey = (i: number) => parsed[this.platform[i]].key;
		const pool = [...samples.values()].filter((i) => indexOfKey.has(deviceKey(i))).sort((a, b) => at[b] - at[a]);
		const picked: number[] = [];
		const seenDevice = new Set<string>();
		const seenCountry = new Set<number>();
		let hasOffline = false;
		for (const i of pool) {
			if (picked.length >= MAX_SAMPLES) break;
			const off = fromBits(this.flags[i], 4) === true;
			const adds =
				picked.length === 0 ||
				!seenDevice.has(deviceKey(i)) ||
				!seenCountry.has(this.country[i]) ||
				(off && !hasOffline);
			if (!adds) continue;
			picked.push(i);
			seenDevice.add(deviceKey(i));
			seenCountry.add(this.country[i]);
			if (off) hasOffline = true;
		}

		const trackList = [...tracks.values()];
		const nexted = trackList
			.filter((t) => t.nexted >= 3)
			.sort((a, b) => b.nexted - a.nexted || a.plays - b.plays)
			.slice(0, 5)
			.map((t) => ({ title: t.title, by: t.by, plays: t.plays, nexted: t.nexted }));
		const privateTop = trackList
			.filter((t) => t.private > 0)
			.sort((a, b) => b.private - a.private)
			.slice(0, 5)
			.map((t) => ({ title: t.title, by: t.by, plays: t.private }));

		const fields = new Map<string, number>();
		for (const [shape, n] of shapeCounts)
			for (const name of this.shapes.values[shape].split(",")) if (name) bump(fields, name, n);
		const byCount = (m: Map<number, number>) =>
			[...m].sort((a, b) => b[1] - a[1]).map(([id, n]): [string, number] => [this.reasons.values[id - 1], n]);
		const ends = byCount(endCounts);
		return {
			version: DATA_TRAIL_VERSION,
			rules: TRAIL_RULES,
			builtAt: now,
			entries: order.length,
			first,
			last,
			ms,
			fields: [...fields].map(([name, filled]) => ({ name, filled })),
			kinds,
			devices: kept.map(({ key, ...d }) => ({
				...d,
				systems: d.systems.slice(-6),
				systemCount: d.systems.length,
			})),
			deviceCount: real.length,
			namedCount: real.filter(namesModel).length,
			home: countries[0]?.code ?? null,
			homes: homes.map((h) => ({
				code: this.countries.values[h.country - 1],
				from: countryDays[h.from].first,
				to: countryDays[h.to].last,
			})),
			countries,
			journeys: journeys.slice(0, MAX_JOURNEYS),
			journeyCount: journeys.length,
			ips: {
				entries: ipEntries,
				distinct: this.addresses.values.length,
				...(unsure.size > 0 && { atMost: true as const }),
				v4: this.addresses.values.length - v6,
				v6,
				changes,
				networks: networks.slice(0, MAX_NETWORKS),
				networkCount: networks.length,
			},
			starts: byCount(startCounts),
			ends,
			shuffle,
			skipped,
			offline,
			incognito,
			crashes: ends.reduce((n, [code, c]) => (code.startsWith("unexpected-exit") ? n + c : n), 0),
			private: { plays: incognito.yes, ...secret, top: privateTop },
			nexted,
			samples: picked.map((i) => {
				const { kind, title, by } = itemOf(i);
				const { prefix, v6 } = this.addresses.values[this.address[i] - 1];
				return {
					ts: at[i],
					kind,
					title,
					by,
					ms: length[i],
					device: indexOfKey.get(deviceKey(i)) ?? 0,
					country: this.countries.values[this.country[i] - 1] ?? "",
					ip: prefix,
					ipV6: v6,
					reasonStart: this.reasons.values[this.start[i] - 1] ?? "",
					reasonEnd: this.reasons.values[this.end[i] - 1] ?? "",
					shuffle: fromBits(this.flags[i], 0),
					skipped: fromBits(this.flags[i], 2),
					offline: fromBits(this.flags[i], 4),
				};
			}),
		};
	}

	/**
	 * Runs of plays away from home, newest first. A run ends when no play came
	 * from abroad for 48 hours, so a play that goes through the home country in
	 * between (roaming, a VPN) doesn't cut a journey in two. Where the plays at
	 * home outnumber those abroad it was no journey but a connection that jumps
	 * now and then; there every play at home ends a run.
	 */
	private journeys(order: number[], days: CountryDay[], homes: HomeSpan[]): TrailJourney[] {
		interface Run {
			abroad: number[];
			/** Plays at home between the first and the last one abroad; `breaks` says after which. */
			home: number;
			breaks: Set<number>;
		}
		const runs: Run[] = [];
		let cur: Run | null = null;
		let day = 0;
		let span = 0;
		let homeSince = 0;
		for (const i of order) {
			const c = this.country[i];
			if (!c) continue;
			while (this.ts[i] > days[day].last) day++;
			while (day > homes[span].to) span++;
			if (c === homes[span].country) {
				homeSince++;
				continue;
			}
			if (!cur || this.ts[i] - this.ts[cur.abroad[cur.abroad.length - 1]] > JOURNEY_GAP_MS) {
				cur = { abroad: [], home: 0, breaks: new Set() };
				runs.push(cur);
			} else if (homeSince) {
				cur.home += homeSince;
				cur.breaks.add(cur.abroad.length);
			}
			homeSince = 0;
			cur.abroad.push(i);
		}
		const out: TrailJourney[] = [];
		const keep = (abroad: number[]) => {
			if (abroad.length < 3) return;
			const codes = [...new Set(abroad.map((i) => this.countries.values[this.country[i] - 1]))];
			out.push({
				from: this.ts[abroad[0]],
				to: this.ts[abroad[abroad.length - 1]],
				plays: abroad.length,
				stops: codes.slice(0, MAX_STOPS),
				stopCount: codes.length,
			});
		};
		for (const run of runs) {
			if (run.home <= run.abroad.length) {
				keep(run.abroad);
				continue;
			}
			let from = 0;
			for (const at of [...run.breaks, run.abroad.length]) {
				keep(run.abroad.slice(from, at));
				from = at;
			}
		}
		return out.reverse();
	}
}

/** Whether the devices were counted the way they are today; a trail saved earlier can lack their months or, with many, a total. */
export const hasDeviceTotals = (t: DataTrail): boolean =>
	t.devices.every((d) => d.months) && (t.namedCount !== undefined || t.devices.length < MAX_DEVICES);

/** What a stored value must look like before the page trusts it. */
export function isDataTrail(v: unknown): v is DataTrail {
	if (!v || typeof v !== "object") return false;
	const t = v as Partial<DataTrail>;
	return (
		t.version === DATA_TRAIL_VERSION &&
		typeof t.entries === "number" &&
		Array.isArray(t.devices) &&
		Array.isArray(t.countries) &&
		Array.isArray(t.journeys) &&
		Array.isArray(t.samples) &&
		Array.isArray(t.fields) &&
		!!t.ips &&
		Array.isArray(t.ips.networks)
	);
}

/** The same for kept entries: every column must be as long as the first. */
export function isTrailLedger(v: unknown): v is TrailLedger {
	if (!v || typeof v !== "object") return false;
	const l = v as TrailLedger;
	if (l.v !== 1 || !(l.ts instanceof Float64Array)) return false;
	const columns = [l.ms, l.item, l.platform, l.country, l.address, l.start, l.end, l.shape, l.flags];
	const lists = [l.items, l.platforms, l.countries, l.addresses, l.reasons, l.shapes];
	return columns.every((c) => ArrayBuffer.isView(c) && c.length === l.ts.length) && lists.every(Array.isArray);
}
