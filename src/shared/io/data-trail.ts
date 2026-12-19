/**
 * Data trail: what Spotify's "Extended streaming history" holds besides the
 * song. Every entry carries the device, the country, the IP address, why the
 * play started and why it ended, and a few switches (shuffle, offline,
 * private session). This module turns those fields into totals.
 *
 * Privacy decisions:
 * - Only totals leave this module, plus a handful of sample entries for the
 *   page's "one play" card. No per-play log is kept.
 * - IP addresses are cut before anything is kept: IPv4 keeps its first two
 *   numbers, IPv6 its first two groups. Full addresses are only counted.
 * - Usernames and user agents are never copied; the result only says how
 *   many entries carry them.
 * - Nothing is looked up anywhere. An address is never sent to a geo or
 *   provider service.
 * - Files come from anywhere, so every text is cleaned and capped.
 */

export const DATA_TRAIL_VERSION = 1;

/** Foreign plays less than this apart belong to one journey. */
const JOURNEY_GAP_MS = 48 * 3_600_000;
const MAX_TEXT = 160;
const MAX_DEVICES = 40;
const MAX_JOURNEYS = 60;
const MAX_STOPS = 12;
const MAX_NETWORKS = 12;
const MAX_SAMPLES = 12;
const MAX_SAMPLE_KEYS = 400;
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
}

export interface TrailCountry {
	code: string;
	plays: number;
	/** Different days with at least one play from there. */
	days: number;
	first: number;
	last: number;
}

/**
 * A stretch away from the home country, with its countries in the order they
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

export interface TrailNetwork {
	/** The cut address: "192.0" or "2001:db8". */
	prefix: string;
	v6: boolean;
	plays: number;
	/** Different full addresses inside it. */
	addresses: number;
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
	builtAt: number;
	entries: number;
	first: number;
	last: number;
	ms: number;
	/** Field names as they stand in the file, with how many entries fill them. */
	fields: { name: string; filled: number }[];
	kinds: Record<EntryKind, number>;
	/** By plays, most first. */
	devices: TrailDevice[];
	deviceCount: number;
	/** Country with the most plays; null when no entry has one. */
	home: string | null;
	countries: TrailCountry[];
	/** Newest first. */
	journeys: TrailJourney[];
	journeyCount: number;
	ips: {
		entries: number;
		distinct: number;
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
	const paren = raw.match(/\(([^)]*)\)/)?.[1] ?? "";
	if (!s || s === "not_applicable" || s === "unknown") return { family: "unknown" };
	if (/web[_ ]?player|^chrome$|^firefox$|^safari$|^edge$|^web$/.test(s)) {
		const browser = s.match(/(firefox|chrome|safari|edge|opera)[ /]?(\d+)?/);
		return { family: "web", system: browser ? title(browser[1]) + (browser[2] ? ` ${browser[2]}` : "") : undefined };
	}
	if (/partner|cast|sonos|echo|alexa|speaker|receiver|avr|homepod/.test(s)) {
		if (/cast/.test(s)) return { family: "cast" };
		if (CONSOLE.test(s)) return { family: /xbox/.test(s) ? "xbox" : "playstation" };
		if (TV.test(s)) return { family: "tv" };
		if (CAR.test(s)) return { family: "car" };
		// "Partner <id> <maker>;<model>;…": the maker and model after the id.
		const rest = raw
			.replace(/^partner\s+\S+\s*/i, "")
			.split(";")
			.map((p) => p.trim())
			.filter(Boolean);
		return { family: "speaker", model: rest.slice(0, 2).join(" ").slice(0, 60) || undefined };
	}
	if (CONSOLE.test(s)) return { family: /xbox/.test(s) ? "xbox" : "playstation" };
	if (TV.test(s)) return { family: "tv" };
	if (CAR.test(s)) return { family: "car" };
	if (/watch|wear_?os|garmin|fitbit/.test(s)) return { family: "watch" };
	if (/android/.test(s)) {
		const os = raw.match(/OS\s+([\d.]+)/i)?.[1];
		// "(Google, Pixel 7)" reads better without the comma.
		const model = paren
			.split(",")
			.map((p) => p.trim())
			.filter(Boolean)
			.join(" ");
		return { family: "android", model: model || undefined, system: os ? `Android ${os}` : undefined };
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

interface DeviceAcc extends TrailDevice {
	systemSet: Map<string, number>;
}

interface TrackAcc {
	title: string;
	by: string;
	plays: number;
	nexted: number;
	private: number;
}

const tri = (): Tri => ({ yes: 0, no: 0, unknown: 0 });
const count = (t: Tri, v: boolean | null) => {
	if (v === true) t.yes++;
	else if (v === false) t.no++;
	else t.unknown++;
};

/** Numbers each new value, so the per-entry columns hold small integers instead of strings. */
class Ids {
	private map = new Map<string, number>();
	readonly values: string[] = [];
	of(v: string): number {
		let id = this.map.get(v);
		if (id === undefined) {
			id = this.values.length;
			this.map.set(v, id);
			this.values.push(v);
		}
		return id;
	}
}

/**
 * Takes the entries file by file, then `finish()` returns the totals. The
 * columns kept while collecting (time, address, country, device per entry)
 * exist only until then: journeys and address changes need the entries in
 * time order, and the files don't come in that order.
 */
export class DataTrailCollector {
	private n = 0;
	private ms = 0;
	private fields = new Map<string, number>();
	private kinds: Record<EntryKind, number> = { track: 0, episode: 0, audiobook: 0, other: 0 };
	private devices = new Map<string, DeviceAcc>();
	private countryIds = new Ids();
	private ipIds = new Ids();
	private prefixOfIp: string[] = [];
	private v6OfIp: boolean[] = [];
	private starts = new Map<string, number>();
	private ends = new Map<string, number>();
	private shuffle = tri();
	private skipped = tri();
	private offline = tri();
	private incognito = tri();
	private crashes = 0;
	private privateMs = 0;
	private privateFirst = 0;
	private privateLast = 0;
	private tracks = new Map<string, TrackAcc>();
	private samples = new Map<string, TrailEntry & { deviceKey: string }>();
	// One value per entry, until finish().
	private colTs: number[] = [];
	private colIp: number[] = [];
	private colCountry: number[] = [];

	add(records: unknown[]): void {
		for (const r of records) if (r && typeof r === "object") this.one(r as Record<string, unknown>);
	}

	private one(r: Record<string, unknown>): void {
		const ts = typeof r.ts === "string" ? Date.parse(r.ts) : Number.NaN;
		if (!Number.isFinite(ts) || ts <= 0) return;
		const played = typeof r.ms_played === "number" && r.ms_played > 0 ? r.ms_played : 0;
		this.n++;
		this.ms += played;

		for (const k of Object.keys(r)) {
			const v = r[k];
			if (v === null || v === undefined || v === "" || !FIELD_NAME.test(k)) continue;
			if (this.fields.has(k) || this.fields.size < MAX_FIELDS) this.fields.set(k, (this.fields.get(k) ?? 0) + 1);
		}

		// What was played.
		let kind: EntryKind = "other";
		let name = "";
		let by = "";
		let uri = "";
		if (text(r.master_metadata_track_name)) {
			kind = "track";
			name = text(r.master_metadata_track_name);
			by = text(r.master_metadata_album_artist_name);
			uri = text(r.spotify_track_uri);
		} else if (text(r.episode_name)) {
			kind = "episode";
			name = text(r.episode_name);
			by = text(r.episode_show_name);
			uri = text(r.spotify_episode_uri);
		} else if (text(r.audiobook_title)) {
			kind = "audiobook";
			name = text(r.audiobook_chapter_title) || text(r.audiobook_title);
			by = text(r.audiobook_title);
			uri = text(r.audiobook_chapter_uri) || text(r.audiobook_uri);
		}
		this.kinds[kind]++;

		// Device.
		const rawPlatform = text(r.platform, 120);
		const parsed = parsePlatform(rawPlatform);
		// One device per family and model: a phone stays one device across system updates.
		const deviceKey = `${parsed.family}|${(parsed.model ?? "").toLowerCase()}`;
		let dev = this.devices.get(deviceKey);
		if (!dev) {
			dev = {
				family: parsed.family,
				model: parsed.model,
				systems: [],
				systemCount: 0,
				raw: rawPlatform,
				plays: 0,
				ms: 0,
				first: ts,
				last: ts,
				systemSet: new Map(),
			};
			this.devices.set(deviceKey, dev);
		}
		dev.plays++;
		dev.ms += played;
		dev.first = Math.min(dev.first, ts);
		dev.last = Math.max(dev.last, ts);
		if (parsed.system) {
			const seen = dev.systemSet.get(parsed.system);
			if (seen === undefined || ts < seen) dev.systemSet.set(parsed.system, ts);
		}

		// Country and address.
		const cc = country(r.conn_country);
		const ip = cutIp(r.ip_addr ?? r.ip_addr_decrypted);
		let ipId = -1;
		if (ip) {
			ipId = this.ipIds.of(ip.full);
			this.prefixOfIp[ipId] = ip.prefix;
			this.v6OfIp[ipId] = ip.v6;
		}
		const countryId = cc ? this.countryIds.of(cc) : -1;
		this.colTs.push(ts);
		this.colIp.push(ipId);
		this.colCountry.push(countryId);

		// Why it started and ended.
		const start = text(r.reason_start, 40).toLowerCase();
		const end = text(r.reason_end, 40).toLowerCase();
		if (REASON.test(start)) this.starts.set(start, (this.starts.get(start) ?? 0) + 1);
		if (REASON.test(end)) this.ends.set(end, (this.ends.get(end) ?? 0) + 1);
		if (end.startsWith("unexpected-exit")) this.crashes++;

		const shuffle = bool(r.shuffle);
		const skipped = bool(r.skipped);
		const offline = bool(r.offline);
		const incognito = bool(r.incognito_mode);
		count(this.shuffle, shuffle);
		count(this.skipped, skipped);
		count(this.offline, offline);
		count(this.incognito, incognito);

		if (kind === "track") {
			const key = uri || `${name}|${by}`;
			let tr = this.tracks.get(key);
			if (!tr) {
				tr = { title: name, by, plays: 0, nexted: 0, private: 0 };
				this.tracks.set(key, tr);
			}
			tr.plays++;
			if (end === "fwdbtn") tr.nexted++;
			if (incognito) tr.private++;
		}
		if (incognito) {
			this.privateMs += played;
			this.privateFirst = this.privateFirst ? Math.min(this.privateFirst, ts) : ts;
			this.privateLast = Math.max(this.privateLast, ts);
		}

		// Sample entries: the latest one per device, country and offline state.
		// Private-session plays are left out; the card is for looking at, also over a shoulder.
		if (name && incognito !== true && ip) {
			const key = `${deviceKey}|${cc}|${offline === true}`;
			const had = this.samples.get(key);
			if (had ? ts > had.ts : this.samples.size < MAX_SAMPLE_KEYS) {
				this.samples.set(key, {
					ts,
					kind,
					title: name,
					by,
					ms: played,
					device: 0,
					deviceKey,
					country: cc,
					ip: ip.prefix,
					ipV6: ip.v6,
					reasonStart: REASON.test(start) ? start : "",
					reasonEnd: REASON.test(end) ? end : "",
					shuffle,
					skipped,
					offline,
				});
			}
		}
	}

	/** The totals, or null when no entry could be read. */
	finish(now = Date.now()): DataTrail | null {
		if (this.n === 0) return null;
		const order = this.colTs.map((_, i) => i).sort((a, b) => this.colTs[a] - this.colTs[b]);
		const first = this.colTs[order[0]];
		const last = this.colTs[order[order.length - 1]];

		// Countries: plays, days and span.
		const codes = this.countryIds.values;
		const perCountry = codes.map((code) => ({ code, plays: 0, daySet: new Set<number>(), first: 0, last: 0 }));
		for (const i of order) {
			const c = this.colCountry[i];
			if (c < 0) continue;
			const acc = perCountry[c];
			const ts = this.colTs[i];
			acc.plays++;
			acc.daySet.add(Math.floor(ts / 86_400_000));
			acc.first ||= ts;
			acc.last = ts;
		}
		const countries: TrailCountry[] = perCountry
			.map(({ daySet, ...c }) => ({ ...c, days: daySet.size }))
			.sort((a, b) => b.plays - a.plays);
		const home = countries[0]?.code ?? null;
		const homeId = home ? codes.indexOf(home) : -1;

		// Journeys: runs of plays outside the home country.
		const journeys: TrailJourney[] = [];
		let cur: (TrailJourney & { all: string[] }) | null = null;
		const close = () => {
			if (cur && cur.plays >= 3) {
				const { all, ...j } = cur;
				journeys.push({ ...j, stops: all.slice(0, MAX_STOPS), stopCount: all.length });
			}
			cur = null;
		};
		for (const i of order) {
			const c = this.colCountry[i];
			if (c < 0) continue;
			// A play back home ends the journey, as does a long pause abroad.
			if (c === homeId) {
				close();
				continue;
			}
			const ts = this.colTs[i];
			if (cur && ts - cur.to > JOURNEY_GAP_MS) close();
			if (!cur) cur = { from: ts, to: ts, plays: 0, stops: [], stopCount: 0, all: [] };
			cur.to = ts;
			cur.plays++;
			if (!cur.all.includes(codes[c])) cur.all.push(codes[c]);
		}
		close();
		journeys.reverse();

		// Addresses.
		const nets = new Map<string, TrailNetwork & { set: Set<number> }>();
		let ipEntries = 0;
		let changes = 0;
		let prev = -1;
		for (const i of order) {
			const id = this.colIp[i];
			if (id < 0) continue;
			ipEntries++;
			if (prev >= 0 && id !== prev) changes++;
			prev = id;
			const ts = this.colTs[i];
			const key = this.prefixOfIp[id];
			let net = nets.get(key);
			if (!net) {
				net = { prefix: key, v6: this.v6OfIp[id], plays: 0, addresses: 0, first: ts, last: ts, set: new Set() };
				nets.set(key, net);
			}
			net.plays++;
			net.last = ts;
			net.set.add(id);
		}
		const networks = [...nets.values()]
			.map(({ set, ...net }) => ({ ...net, addresses: set.size }))
			.sort((a, b) => b.plays - a.plays);
		const v6 = this.v6OfIp.filter(Boolean).length;

		// Devices.
		const deviceList = [...this.devices.entries()]
			.map(([key, { systemSet, ...d }]) => {
				const systems = [...systemSet.entries()].sort((a, b) => a[1] - b[1]).map(([s]) => s);
				return { key, device: { ...d, systems: systems.slice(-6), systemCount: systems.length } };
			})
			.sort((a, b) => b.device.plays - a.device.plays);
		const kept = deviceList.slice(0, MAX_DEVICES);
		const indexOfKey = new Map(kept.map((d, i) => [d.key, i]));

		// Samples: the latest entry first, then whatever adds a device, a country or an offline play.
		const pool = [...this.samples.values()].filter((s) => indexOfKey.has(s.deviceKey)).sort((a, b) => b.ts - a.ts);
		const picked: typeof pool = [];
		const seenDevice = new Set<string>();
		const seenCountry = new Set<string>();
		let hasOffline = false;
		for (const s of pool) {
			if (picked.length >= MAX_SAMPLES) break;
			const adds =
				picked.length === 0 ||
				!seenDevice.has(s.deviceKey) ||
				!seenCountry.has(s.country) ||
				(s.offline === true && !hasOffline);
			if (!adds) continue;
			picked.push(s);
			seenDevice.add(s.deviceKey);
			seenCountry.add(s.country);
			if (s.offline === true) hasOffline = true;
		}
		const samples: TrailEntry[] = picked.map(({ deviceKey, ...s }) => ({
			...s,
			device: indexOfKey.get(deviceKey) ?? 0,
		}));

		const trackList = [...this.tracks.values()];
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

		const byCount = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
		return {
			version: DATA_TRAIL_VERSION,
			builtAt: now,
			entries: this.n,
			first,
			last,
			ms: this.ms,
			fields: [...this.fields.entries()].map(([name, filled]) => ({ name, filled })),
			kinds: this.kinds,
			devices: kept.map((d) => d.device),
			// Entries without a platform get a lane of their own, but that lane is no device.
			deviceCount: deviceList.filter((d) => d.device.family !== "unknown").length,
			home,
			countries,
			journeys: journeys.slice(0, MAX_JOURNEYS),
			journeyCount: journeys.length,
			ips: {
				entries: ipEntries,
				distinct: this.ipIds.values.length,
				v4: this.ipIds.values.length - v6,
				v6,
				changes,
				networks: networks.slice(0, MAX_NETWORKS),
				networkCount: networks.length,
			},
			starts: byCount(this.starts),
			ends: byCount(this.ends),
			shuffle: this.shuffle,
			skipped: this.skipped,
			offline: this.offline,
			incognito: this.incognito,
			crashes: this.crashes,
			private: {
				plays: this.incognito.yes,
				ms: this.privateMs,
				first: this.privateFirst,
				last: this.privateLast,
				top: privateTop,
			},
			nexted,
			samples,
		};
	}
}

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
