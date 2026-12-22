/** Counting single plays into hours, weekdays, days and months, in local time. */

import { dateKey, type PeriodWindow, weekdayIndex } from "./periods";
import type { PlaySpan } from "./play-log";
import type { DayCount } from "./types";

type Play = { at: number };

export function bucketCounts(plays: Play[], kind: "hour" | "weekday"): number[] {
	const out: number[] = Array(kind === "hour" ? 24 : 7).fill(0);
	for (const p of plays) out[kind === "hour" ? new Date(p.at * 1000).getHours() : weekdayIndex(p.at * 1000)]++;
	return out;
}

/**
 * The last `days` local days before `end`. When the loading stopped early, the
 * day it stopped in is only half there, so it counts as unknown like the older ones.
 */
export async function dayCounts(
	days: number,
	end: number | undefined,
	load: (from: number, to: number) => Promise<PlaySpan<Play>>,
): Promise<DayCount[]> {
	const to = end ?? Date.now() + 1;
	const last = new Date(to - 1);
	const dayAt = (i: number) => new Date(last.getFullYear(), last.getMonth(), last.getDate() - (days - 1) + i).getTime();
	const { plays, partial, since } = await load(dayAt(0), to);
	const by = new Map<string, number>();
	for (const p of plays) {
		const k = dateKey(p.at * 1000);
		by.set(k, (by.get(k) ?? 0) + 1);
	}
	const cut = partial ? dateKey(since * 1000) : "";
	return Array.from({ length: days }, (_, i) => {
		const date = dateKey(dayAt(i));
		if (date <= cut) return { date, count: 0, durationMs: 0, unknown: true };
		return { date, count: by.get(date) ?? 0, durationMs: 0 };
	});
}

/** The calendar months a window touches, cut to the window. */
export function monthsOf(w: PeriodWindow): { month: string; start: number; end: number }[] {
	const out: { month: string; start: number; end: number }[] = [];
	const d = new Date(w.start);
	for (let m = new Date(d.getFullYear(), d.getMonth(), 1); m.getTime() < w.end; ) {
		const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
		out.push({
			month: dateKey(m.getTime()).slice(0, 7),
			start: Math.max(m.getTime(), w.start),
			end: Math.min(next.getTime(), w.end),
		});
		m = next;
	}
	return out;
}
