/**
 * Share card: a calendar year like the back of a tour shirt, the top artist of each month.
 * Months instead of dates and no places, so nobody takes it for a band's real tour.
 */
import { LOCALE, t } from "../../../shared/i18n/i18n";
import { freeDays, monthWindow, periodWindow, yearWindow } from "../../../shared/providers/periods";
import type { Provider, TopArtist } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { soleWinner } from "../winner";
import { amount } from "./amount";
import { clamp, font, type Palette, sizeFor, whole } from "./canvas";

export interface Stop {
	when: string;
	/** The top artist, or that the month had no plays. Empty while the month is `open`. */
	name: string;
	value?: string;
	/** Nothing is known: still to come, or before or after the history. */
	open?: boolean;
	/** No plays in a month between others. */
	quiet?: boolean;
	/** The month whose top artist had the most plays (or time, when ranked by it) of all twelve. */
	best?: boolean;
}

export interface Tour {
	note: string;
	stops: Stop[];
}

export interface TourData {
	year: number;
	/** January to December; undefined for a month without plays or still to come. */
	months: (TopArtist | undefined)[];
	/** Where an older export ends (ms). */
	dataUntil?: number;
}

/** The year of days picked on the time ruler, when they all lie in one: the tour shows that one. */
export function yearOfDays(periodId: string): number | null {
	const days = freeDays(periodId);
	const year = days?.first.getFullYear();
	return year !== undefined && year === days?.last.getFullYear() ? year : null;
}

/** The year the tour starts from when none is picked: this one, in January the one just finished. */
export function usualYear(now = Date.now()): number {
	const today = new Date(now);
	return today.getFullYear() - (today.getMonth() === 0 ? 1 : 0);
}

/**
 * The top artist of every month of `year`. Without one: this year, in January the one just
 * finished; when that has no plays, the year in which the history ends.
 */
export async function loadTour(
	provider: Provider,
	year: number | null,
	rank: RankMode,
	signal?: AbortSignal,
	now = Date.now(),
): Promise<TourData> {
	const today = new Date(now);
	const load = async (y: number): Promise<TourData> => {
		const months = await Promise.all(
			Array.from({ length: 12 }, async (_, m) => {
				const window = monthWindow(y, m, now);
				if (window.start >= now) return undefined;
				return (await provider.topArtists?.({ window, rank, limit: 1, signal }))?.[0];
			}),
		);
		return { year: y, months };
	};
	const wanted = year ?? usualYear(now);
	let tour = await load(wanted);
	const empty = () => tour.months.every((m) => !m);
	if (year === null && empty()) {
		const all = await provider.summary?.({ window: periodWindow("all-time", now), rank, limit: 1, signal });
		const last = all?.dataUntil === undefined ? today.getFullYear() : new Date(all.dataUntil).getFullYear();
		if (last !== wanted) tour = await load(last);
	}
	// Only a history kept in this browser can end early.
	if ((provider.id === "local" || provider.id === "demo") && !empty()) {
		const window = yearWindow(tour.year, now);
		tour.dataUntil = (await provider.summary?.({ window, rank, limit: 1, signal }))?.dataUntil;
	}
	return tour;
}

/** What the card says; null when the year has nothing to show. */
export function tourOf({ year, months }: TourData, rank: RankMode): Tour | null {
	const first = months.findIndex(Boolean);
	if (first < 0) return null;
	const last = months.reduce((at, m, i) => (m ? i : at), first);
	const byTime = rank === "minutes" && months.every((m) => !m || m.durationMs !== undefined);
	const best = soleWinner(months.map((m) => (byTime ? m?.durationMs : m?.count) ?? 0));
	const name = new Intl.DateTimeFormat(LOCALE, { month: "short" });
	return {
		note: t("My top artist, month by month"),
		stops: months.map((m, i) => {
			const when = name.format(new Date(year, i, 1)).replace(/\.$/, "");
			// Before the first and after the last play nobody knows whether there was music.
			if (i < first || i > last) return { when, name: "", open: true };
			if (!m) return { when, name: t("No plays"), quiet: true };
			return { when, name: m.name, value: amount(m, byTime ? "minutes" : "streams"), best: i === best };
		}),
	};
}

/** Whose colour "Your colour" is: the artist of the biggest month, without one the first on the tour. */
export const tourColour = ({ stops }: Tour): string | undefined =>
	(stops.find((s) => s.best) ?? stops.find((s) => !s.open && !s.quiet))?.name;

/** The tour in a sentence; months in a row with the same artist count as one: "Jan to Mar Queen · Apr Björk". */
export function tourInWords(tour: Tour): string {
	const runs: { from: string; to: string; name: string }[] = [];
	let last: Stop | undefined;
	for (const s of tour.stops) {
		if (!s.open && !s.quiet) {
			if (last?.name === s.name) runs[runs.length - 1].to = s.when;
			else runs.push({ from: s.when, to: s.when, name: s.name });
		}
		last = s;
	}
	return runs
		.map((r) => `${r.from === r.to ? r.from : t("{from} to {to}", { from: r.from, to: r.to })}\u00a0${r.name}`)
		.join(" · ");
}

/** Month, artist and plays per line; the biggest month on a bar. Returns each line's strip. */
export function drawTour(
	ctx: CanvasRenderingContext2D,
	tour: Tour,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	p: Palette,
): [number, number][] {
	const { stops } = tour;
	const noteSize = Math.max(31 * u, Math.min(40 * u, bh * 0.032));
	const noteH = noteSize * 1.7;
	const rowH = (bh - noteH) / stops.length;
	const small = Math.max(31 * u, Math.min(rowH * 0.42, 38 * u));
	const gap = 26 * u;
	ctx.textBaseline = "middle";
	ctx.textAlign = "left";
	ctx.fillStyle = p.sub;
	ctx.font = font(600, noteSize);
	ctx.fillText(clamp(ctx, tour.note, bw, 1)[0] ?? "", bx, by + noteSize * 0.6);

	ctx.font = font(700, small);
	const widest = (texts: string[]) => Math.max(0, ...texts.map((x) => ctx.measureText(x).width));
	const monthW = widest(stops.map((s) => s.when));
	const valueW = widest(stops.map((s) => s.value ?? ""));
	const room = bw - monthW - valueW - 2 * gap;
	// One size for every name. A name too long even for the smallest is cut and doesn't make the others small.
	const names = stops.filter((s) => !s.open && !s.quiet).map((s) => s.name);
	const most = Math.min(rowH * 0.66, 64 * u);
	const least = Math.max(32 * u, small);
	let size = sizeFor(ctx, names, 800, room, 1, most, least);
	ctx.font = font(800, size);
	if (!names.every((x) => whole(ctx, x, room, 1))) size = Math.max(least, Math.min(most, 48 * u));

	stops.forEach((s, i) => {
		const cy = by + noteH + rowH * (i + 0.5);
		if (s.best) {
			ctx.fillStyle = p.accent;
			ctx.beginPath();
			ctx.roundRect(bx - 20 * u, cy - rowH * 0.46, bw + 40 * u, rowH * 0.92, 14 * u);
			ctx.fill();
		}
		const quiet = s.best ? p.onAccent : p.sub;
		ctx.fillStyle = quiet;
		ctx.font = font(700, small);
		ctx.fillText(s.when, bx, cy);
		const x = bx + monthW + gap;
		if (s.open) {
			// The trail that is still to come.
			for (let d = 0; d < 3; d++) {
				ctx.beginPath();
				ctx.arc(x + (6 + d * 24) * u, cy, 5 * u, 0, Math.PI * 2);
				ctx.fill();
			}
			return;
		}
		if (s.value) {
			ctx.textAlign = "right";
			ctx.fillText(s.value, bx + bw, cy);
			ctx.textAlign = "left";
		}
		if (!s.quiet) {
			ctx.fillStyle = s.best ? p.onAccent : p.fg;
			ctx.font = font(800, size);
		}
		ctx.fillText(clamp(ctx, s.name, room, 1)[0] ?? "", x, cy);
	});
	// The note arrives with January.
	return stops.map((_, i) => [i ? by + noteH + rowH * i : by, by + noteH + rowH * (i + 1)]);
}
