/**
 * The data trail for the sample history: the made-up plays from
 * demo-store.ts, dressed as Spotify export entries with made-up devices,
 * trips and addresses, then counted by the same code as a real export.
 *
 * Every address comes from the ranges set aside for documentation
 * (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 and 2001:db8::/32), so none
 * of them belongs to anyone.
 */
import { type DataTrail, DataTrailCollector } from "../../io/data-trail";
import type { PlayEvent } from "../../types/play-event";
import { demoStore } from "./demo-store";

const DAY = 86_400_000;
const HOME = "NL";

/** Trips, in days before today: [from, to, country]. */
const TRIPS: [number, number, string][] = [
	[312, 309, "EE"],
	[308, 304, "LV"],
	[303, 300, "LT"],
	[148, 146, "BE"],
	[61, 57, "FR"],
	[56, 53, "CH"],
];

const PHONE_OLD = "Android OS 13 API 33 (Google, Pixel 7)";
const PHONE_NEW = "Android OS 15 API 35 (Google, Pixel 9)";
const LAPTOP = "Windows 11 (10.0.22631; x64)";

/** Same generator as the sample history, with its own seed. */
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

/** Counting the whole sample history takes a moment; hand the page a frame every few milliseconds meanwhile. */
const SLICE_MS = 8;
const BATCH = 400;
const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

let cache: { trail: Promise<DataTrail | null>; builtFor: number } | null = null;

export function demoDataTrail(): Promise<DataTrail | null> {
	const stamp = Number(demoStore.lastWriteAt());
	if (cache && cache.builtFor === stamp) return cache.trail;
	const trail = build(stamp);
	cache = { trail, builtFor: stamp };
	// A failed count isn't kept, so the next visit tries again.
	trail.catch(() => {
		if (cache?.trail === trail) cache = null;
	});
	return trail;
}

async function build(stamp: number): Promise<DataTrail | null> {
	const rows: PlayEvent[] = [];
	await demoStore.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (chunk) => {
		for (const r of chunk) rows.push(r);
	});
	const rand = rng(20261215);
	const today = stamp || Date.now();
	const collector = new DataTrailCollector();
	let records: Record<string, unknown>[] = [];
	let sliceStart = performance.now();
	let prevEnd = 0;
	let prevSkipped = false;
	let sessionShuffle = true;
	for (const r of rows) {
		const daysAgo = Math.floor((today + DAY - r.startedAt) / DAY);
		const date = new Date(r.startedAt);
		const hour = date.getHours();
		const weekend = date.getDay() === 0 || date.getDay() === 6;
		const trip = TRIPS.find(([from, to]) => daysAgo <= from && daysAgo >= to);
		const newSession = r.startedAt - prevEnd > 20 * 60_000;
		if (newSession) sessionShuffle = rand() < 0.62;

		// Where and on what: the laptop at work, the phone on the way and on trips, a few others at home.
		const phone = daysAgo > 190 ? PHONE_OLD : PHONE_NEW;
		let platform = phone;
		let ip: string;
		const pick = rand();
		if (trip) {
			ip = pick < 0.5 ? `192.0.2.${(daysAgo * 7) % 250}` : `198.51.100.${(daysAgo * 3) % 250}`;
		} else if (!weekend && hour >= 9 && hour < 17) {
			platform = pick < 0.7 ? LAPTOP : phone;
			ip = pick < 0.7 ? "203.0.113.24" : `198.51.100.${(daysAgo * 3 + hour) % 250}`;
		} else if (hour >= 7 && hour < 9) {
			ip = `198.51.100.${(daysAgo * 3 + hour) % 250}`;
		} else {
			platform =
				pick < 0.55
					? phone
					: pick < 0.8
						? LAPTOP
						: pick < 0.9
							? "osx"
							: pick < 0.96
								? "Partner sonos_ppc Sonos;One"
								: weekend
									? "playstation"
									: "web_player linux;firefox 128.0;desktop";
			// The home connection gets a new prefix every couple of weeks.
			const block = Math.floor(daysAgo / 16).toString(16);
			const host = platform === phone ? "a1" : platform === LAPTOP ? "b2" : "c3";
			ip = `2001:db8:${block}:1::${host}`;
		}

		const skipped = r.type === "skip";
		const crash = !skipped && rand() < 0.004;
		const lastOfSession = rand() < 0.07;
		const start = newSession
			? rand() < 0.5
				? "clickrow"
				: rand() < 0.6
					? "playbtn"
					: "appload"
			: prevSkipped
				? "fwdbtn"
				: rand() < 0.08
					? "clickrow"
					: rand() < 0.03
						? "backbtn"
						: "trackdone";
		const end = skipped
			? "fwdbtn"
			: crash
				? "unexpected-exit"
				: lastOfSession
					? rand() < 0.7
						? "endplay"
						: "logout"
					: "trackdone";
		const offline = trip ? rand() < 0.35 : hour >= 7 && hour < 9 && rand() < 0.2;
		records.push({
			ts: new Date(r.endedAt).toISOString(),
			platform,
			ms_played: r.playedMs,
			conn_country: trip ? trip[2] : HOME,
			ip_addr: ip,
			master_metadata_track_name: r.trackName,
			master_metadata_album_artist_name: r.artistName,
			master_metadata_album_album_name: r.albumName,
			spotify_track_uri: r.trackUri,
			reason_start: start,
			reason_end: end,
			shuffle: sessionShuffle,
			skipped,
			offline,
			offline_timestamp: Math.floor(r.startedAt / 1000),
			incognito_mode: hour >= 23 && daysAgo % 9 === 0,
		});
		prevEnd = r.endedAt;
		prevSkipped = skipped;
		if (records.length === BATCH) {
			collector.add(records);
			records = [];
			if (performance.now() - sliceStart > SLICE_MS) {
				await breathe();
				sliceStart = performance.now();
			}
		}
	}
	collector.add(records);
	return collector.finish(today);
}
