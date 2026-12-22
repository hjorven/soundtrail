/** The arithmetic behind the artist page: whose song it is, plays in a period, and the steps of the trail. */
import { mainArtist } from "../../shared/enrichment/art-match";
import { dateKey, type TimeSpan } from "../../shared/providers/periods";
import type { ArtistDetail, TopTrack } from "../../shared/providers/types";

export const sameArtist = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a song is by this artist, as a guest too: by the credited ids, else by the name ("A feat. B & C"). */
export function isBy(
	track: Pick<TopTrack, "artistName" | "artistUri" | "artistUris">,
	artist: { name: string; uri?: string },
): boolean {
	const credit = track.artistName;
	if (sameArtist(credit, artist.name)) return true;
	if (artist.uri && (track.artistUri === artist.uri || track.artistUris?.includes(artist.uri))) return true;
	const main = mainArtist(credit);
	if (main === credit.trim()) return false;
	const guests = credit
		.trim()
		.slice(main.length)
		.replace(/^\s+[([]?(?:feat|ft|featuring)\b\.?\s+/i, "")
		.replace(/[)\]]\s*$/, "");
	return [main, guests, ...guests.split(/\s*,\s*|\s+(?:&|and|x)\s+/i)].some((n) => sameArtist(n, artist.name));
}

/** Plays and time inside a period. Periods begin and end with a day, or now. */
export function playsIn(
	days: NonNullable<ArtistDetail["days"]>,
	span: TimeSpan,
): { count: number; durationMs: number } {
	const from = dateKey(span.start);
	const to = dateKey(span.end - 1);
	const sum = { count: 0, durationMs: 0 };
	for (const d of days) {
		if (d.date < from || d.date > to) continue;
		sum.count += d.count;
		sum.durationMs += d.durationMs;
	}
	return sum;
}

/** More months than this are shown as quarters. */
const MAX_MONTHS = 60;

export interface Trail {
	/** Months per step: 1, or 3 for a long history. */
	size: 1 | 3;
	/** First month of the first step, counted from year 0. */
	start: number;
	counts: number[];
	/** The last step isn't over yet, so its value is still growing. */
	running: boolean;
}

const monthOf = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;

export function trailOf(d: Pick<ArtistDetail, "months" | "dataUntil">, now = Date.now()): Trail {
	const size = d.months.length > MAX_MONTHS ? 3 : 1;
	const start = Math.floor(monthOf(d.months[0].key) / size) * size;
	const counts: number[] = [];
	for (const m of d.months) {
		const i = Math.floor((monthOf(m.key) - start) / size);
		counts[i] = (counts[i] ?? 0) + m.count;
	}
	const t = new Date(d.dataUntil ?? now);
	const tomorrow = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
	const next = Math.floor((tomorrow.getFullYear() * 12 + tomorrow.getMonth() - start) / size);
	return { size, start, counts, running: next < counts.length };
}

/** The first day of a step. */
export function stepStart(t: Trail, i: number): Date {
	const m = t.start + i * t.size;
	return new Date(Math.floor(m / 12), m % 12, 1);
}

/** Where a moment lies on the trail, in steps: a step's point stands in its middle. */
export function placeOf(t: Trail, at: number): number {
	const d = new Date(at);
	const month = d.getFullYear() * 12 + d.getMonth();
	const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
	const to = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
	const place = (month + (at - from) / (to - from) - t.start) / t.size - 0.5;
	return Math.max(0, Math.min(t.counts.length - 1, place));
}

/** The part of the trail a period covers, in steps. Null when the trail has nothing of it. */
export function stretchOf(t: Trail, span: TimeSpan, first: number, end: number): [number, number] | null {
	if (span.end <= first || span.start > end) return null;
	// Up to the end of the data is up to the last point, however young its month is.
	const to = span.end > end ? t.counts.length - 1 : placeOf(t, span.end);
	// A period from before the first play has the trail from its very start.
	return [span.start <= first ? 0 : Math.min(to, placeOf(t, span.start)), to];
}

/** The value of the line between two points. */
export function heightAt(counts: number[], place: number): number {
	const i = Math.min(counts.length - 1, Math.floor(place));
	const next = counts[i + 1] ?? counts[i];
	return counts[i] + (next - counts[i]) * (place - i);
}

/** [place, value] of the line from one place to another, with its points in between. */
export function pieceOf(counts: number[], from: number, to: number): [number, number][] {
	if (to <= from) return [];
	const out: [number, number][] = [[from, heightAt(counts, from)]];
	for (let i = Math.floor(from) + 1; i < to; i++) out.push([i, counts[i]]);
	out.push([to, heightAt(counts, to)]);
	return out;
}
