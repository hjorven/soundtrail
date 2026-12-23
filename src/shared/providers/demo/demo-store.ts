/**
 * Sample history for the demo: about 14 months of made-up listening by
 * made-up artists, generated in memory from a fixed seed so every visitor
 * sees the same story. Nothing is written to IndexedDB. Like an import it
 * stands still while it is looked at: every page counts the same plays, also
 * hours later. It begins anew with a reload or when it is switched on again.
 *
 * The shape follows real listening: a few artists carry most plays, evenings
 * are busier than mornings, weekends start later, and newer artists show up
 * over the year so "new to you" and the rank changes have something to show.
 */
import type { ArtistRecord, PlayEvent } from "../../types/play-event";
import type { HistoryStore } from "../local/local-provider";
import { demoArt } from "./demo-art";

interface DemoArtist {
	name: string;
	genres: string[];
	/** Relative weight; the list is roughly Zipf-shaped. */
	weight: number;
	/** 0..1: share of the year before this artist appears (0 = from the start). */
	from: number;
	albums: { name: string; tracks: string[] }[];
}

/** Every name here is invented. Any likeness to a real act is accidental. */
const ARTISTS: DemoArtist[] = [
	{
		name: "Night Ferry",
		genres: ["synthwave", "electronic"],
		weight: 30,
		from: 0,
		albums: [
			{ name: "Harbour Lights", tracks: ["Harbour Lights", "Low Tide", "Signal Fires", "Last Crossing"] },
			{ name: "Afterglow Route", tracks: ["Afterglow", "Route 9", "Cold Engines"] },
		],
	},
	{
		name: "Mara Okafor",
		genres: ["neo soul", "r&b"],
		weight: 24,
		from: 0,
		albums: [{ name: "Slow Bloom", tracks: ["Slow Bloom", "Honey Hours", "Paper Moon", "Stay a While"] }],
	},
	{
		name: "The Lantern Club",
		genres: ["indie rock", "indie"],
		weight: 20,
		from: 0,
		albums: [
			{ name: "Basement Tapes Vol. 2", tracks: ["Static Heart", "Common Ground", "Fireworks in June"] },
			{ name: "Weekend Ghosts", tracks: ["Weekend Ghosts", "Neon Pharmacy"] },
		],
	},
	{
		name: "Kiko Lindqvist",
		genres: ["electronic", "house"],
		weight: 17,
		from: 0.15,
		albums: [{ name: "Polar Days", tracks: ["Polar Days", "Ice Rink Disco", "Midsommar 4am", "Driftwood"] }],
	},
	{
		name: "Saint Juniper",
		genres: ["folk", "indie"],
		weight: 13,
		from: 0,
		albums: [{ name: "Wild Garlic", tracks: ["Wild Garlic", "Rivermouth", "Old Pines"] }],
	},
	{
		name: "Coastline Theory",
		genres: ["french house", "electronic"],
		weight: 12,
		from: 0.35,
		albums: [{ name: "Riviera Tapes", tracks: ["Riviera", "Sunscreen", "Mistral", "Postcard"] }],
	},
	{
		name: "Dela Moon",
		genres: ["hip-hop", "rap"],
		weight: 11,
		from: 0,
		albums: [{ name: "Concrete Garden", tracks: ["Concrete Garden", "Bus Stop Prophet", "Late Rent"] }],
	},
	{
		name: "Velvet Static",
		genres: ["shoegaze", "indie rock"],
		weight: 9,
		from: 0.1,
		albums: [{ name: "Blur the Lines", tracks: ["Blur the Lines", "Haze", "Ocean Static"] }],
	},
	{
		name: "Ana Ferreira Trio",
		genres: ["jazz"],
		weight: 8,
		from: 0,
		albums: [{ name: "Late Set", tracks: ["Late Set", "Blue Tram", "Rua Nova"] }],
	},
	{
		name: "Bright Atlas",
		genres: ["pop", "synthpop"],
		weight: 8,
		from: 0.55,
		albums: [{ name: "Glow Up", tracks: ["Glow Up", "Satellite Hearts", "Every Summer"] }],
	},
	{
		name: "Hollow Pines",
		genres: ["ambient", "electronic"],
		weight: 6,
		from: 0,
		albums: [{ name: "Fieldnotes", tracks: ["Fieldnotes I", "Fieldnotes II", "Morning Fog"] }],
	},
	{
		name: "Rosa Nightingale",
		genres: ["pop", "singer-songwriter"],
		weight: 6,
		from: 0.2,
		albums: [{ name: "Small Hours", tracks: ["Small Hours", "Kitchen Light"] }],
	},
	{
		name: "Tidal Kids",
		genres: ["indie", "dream pop"],
		weight: 5,
		from: 0.7,
		albums: [{ name: "Saltwater", tracks: ["Saltwater", "Sea Glass", "Lifeguard"] }],
	},
	{
		name: "Oskar Brandt",
		genres: ["techno", "electronic"],
		weight: 5,
		from: 0,
		albums: [{ name: "Halle 7", tracks: ["Halle 7", "Ringbahn", "Tegel"] }],
	},
	{
		name: "Paper Satellites",
		genres: ["indie rock"],
		weight: 4,
		from: 0.4,
		albums: [{ name: "Orbit Club", tracks: ["Orbit Club", "Payphone"] }],
	},
	{
		name: "Lumi Vale",
		genres: ["dream pop", "pop"],
		weight: 4,
		from: 0.85,
		albums: [{ name: "Northern", tracks: ["Northern", "Aurora Static"] }],
	},
	{
		name: "Big Sur Choir",
		genres: ["folk"],
		weight: 3,
		from: 0,
		albums: [{ name: "Coast Road", tracks: ["Coast Road", "Fog Bell"] }],
	},
	{
		name: "Gold Teeth Society",
		genres: ["hip-hop", "jazz rap"],
		weight: 3,
		from: 0.25,
		albums: [{ name: "Brass Knuckles", tracks: ["Brass Knuckles", "Blue Notes Only"] }],
	},
];

const DAY = 86_400_000;
const SPAN_DAYS = 430;
/** Whoever comes to look finds a milestone: this artist's 100 hours are full before yesterday begins. The play that does it can be a few days older. */
const HUNDRED_HOURS = { artist: "Kiko Lindqvist", ms: 100 * 3_600_000, daysAgo: 1 };

/** Mulberry32: small, fast, good enough for sample data. */
function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Hours weighted the way people listen: commute, afternoon, a long evening. */
const HOUR_WEIGHTS = [2, 1, 0.5, 0.3, 0.2, 0.3, 1, 3, 5, 4, 3, 3, 4, 4, 3, 4, 5, 7, 8, 9, 9, 8, 6, 4];

function pick<T>(items: T[], weights: number[], r: number): T {
	const total = weights.reduce((s, w) => s + w, 0);
	let x = r * total;
	for (let i = 0; i < items.length; i++) {
		x -= weights[i];
		if (x <= 0) return items[i];
	}
	return items[items.length - 1];
}

/**
 * Gets an artist who has about 100 hours before `until` to just that, with the last play before it.
 * Skipped songs become played ones or the other way round; every fifth one first, so no month stands out.
 */
function fillHundredHours(rows: PlayEvent[], until: number): void {
	const { artist, ms } = HUNDRED_HOURS;
	const theirs = rows.filter((e) => e.artistName === artist && e.startedAt < until);
	let missing = theirs.reduce((left, e) => (e.type === "skip" ? left : left - e.playedMs), ms);
	const tooFew = missing > 0;
	const set = (e: PlayEvent, type: "play" | "skip", playedMs: number) => {
		e.type = type;
		e.playedMs = playedMs;
		e.endedAt = e.startedAt + playedMs;
	};
	for (let first = 0; first < 5; first++)
		for (let i = first; i < theirs.length; i += 5) {
			const e = theirs[i];
			if (tooFew && missing > 0 && e.type === "skip") {
				set(e, "play", e.durationMs);
				missing -= e.durationMs;
			} else if (!tooFew && e.type === "play" && missing + e.durationMs <= 0) {
				set(e, "skip", 15_000);
				missing += e.durationMs;
			}
		}
}

let cache: { rows: PlayEvent[]; artists: Map<string, ArtistRecord> } | null = null;

/** The next look at the sample history builds it up to that moment, so "today" has plays again. */
export function restartDemo(): void {
	cache = null;
}

function build(): { rows: PlayEvent[]; artists: Map<string, ArtistRecord> } {
	if (cache) return cache;
	const now = Date.now();
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	const stamp = today.getTime();

	const rand = rng(20261214);
	const start = stamp - (SPAN_DAYS - 1) * DAY;
	const rows: PlayEvent[] = [];
	const artists = new Map<string, ArtistRecord>();
	for (const a of ARTISTS) {
		const uri = `soundtrail:demo:artist:${slug(a.name)}`;
		artists.set(uri, { uri, name: a.name, genres: a.genres, imageUrl: demoArt(a.name, true), updatedAt: stamp });
	}

	for (let d = 0; d < SPAN_DAYS; d++) {
		const dayStart = start + d * DAY;
		const progress = d / SPAN_DAYS;
		const weekday = new Date(dayStart).getDay();
		const weekend = weekday === 0 || weekday === 6;
		// A quiet day now and then breaks the streak in a believable way.
		if (rand() < 0.04) continue;
		// Listening grows a little over the year, with a summer bump.
		const season = 1 + 0.35 * Math.sin((progress - 0.15) * Math.PI * 2);
		const plays = Math.round((18 + rand() * 30) * season * (weekend ? 1.3 : 1) * (0.8 + progress * 0.5));
		const pool = ARTISTS.filter((a) => a.from <= progress);
		// Each artist's weight drifts across the year, so ranks move between periods.
		const weights = pool.map((a, i) => a.weight * (1 + 0.6 * Math.sin(progress * 6 + i * 1.7)));
		for (let p = 0; p < plays; p++) {
			const hours = weekend ? HOUR_WEIGHTS.map((w, h) => (h < 10 ? w * 0.4 : w)) : HOUR_WEIGHTS;
			const hour = pick(
				hours.map((_, h) => h),
				hours,
				rand(),
			);
			const at = dayStart + hour * 3_600_000 + Math.floor(rand() * 3_600_000);
			const artist = pick(pool, weights, rand());
			const album = artist.albums[Math.floor(rand() * artist.albums.length)];
			// The first track of an album is played most.
			const ti = Math.min(album.tracks.length - 1, Math.floor(rand() ** 1.8 * album.tracks.length));
			const track = album.tracks[ti];
			// A song keeps its length on every play, so ranking by time differs from ranking by plays.
			const length = songLength(artist.name + track);
			const skipped = rand() < 0.09;
			const played = skipped ? Math.floor(5_000 + rand() * 20_000) : length;
			rows.push({
				trackUri: `soundtrail:demo:track:${slug(artist.name)}:${slug(track)}`,
				trackName: track,
				artistName: artist.name,
				artistUri: `soundtrail:demo:artist:${slug(artist.name)}`,
				albumName: album.name,
				albumUri: `soundtrail:demo:album:${slug(artist.name)}:${slug(album.name)}`,
				albumArt: demoArt(album.name, false),
				durationMs: length,
				playedMs: played,
				startedAt: at,
				endedAt: at + played,
				type: skipped ? "skip" : "play",
			});
		}
	}
	rows.sort((a, b) => a.startedAt - b.startedAt);
	fillHundredHours(rows, stamp - HUNDRED_HOURS.daysAgo * DAY);
	// What has been played by now.
	cache = { rows: rows.slice(0, lowerBound(rows, now + 1)), artists };
	return cache;
}

/** First index with startedAt >= t (rows are sorted). */
function lowerBound(rows: PlayEvent[], t: number): number {
	let lo = 0;
	let hi = rows.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (rows[mid].startedAt < t) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

export const demoStore: HistoryStore = {
	lastWriteAt: () => {
		return build().rows.at(-1)?.startedAt ?? 0;
	},
	async forEachPlayEventChunk(start, end, onChunk) {
		const { rows } = build();
		const from = lowerBound(rows, start);
		const to = lowerBound(rows, end);
		if (to > from) await onChunk(rows.slice(from, to));
	},
	async recentPlayEvents(limit) {
		const { rows } = build();
		return rows.slice(-limit).reverse();
	},
	async countTrackPlays(trackUri, start = 0, end = Number.MAX_SAFE_INTEGER) {
		const { rows } = build();
		return rows.filter((r) => r.trackUri === trackUri && r.type !== "skip" && r.startedAt >= start && r.startedAt < end)
			.length;
	},
	async allArtistRecords() {
		return build().artists;
	},
};

/** A fixed length per song between 2:00 and 6:00, from its name. */
function songLength(key: string): number {
	let h = 2166136261;
	for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
	return 120_000 + ((h >>> 0) % 240_000);
}
