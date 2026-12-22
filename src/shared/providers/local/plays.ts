/**
 * Every play of a period as a dot, for the showpiece on Home: the same dots by date, by hour and by
 * artist. Up to `limit` plays each has its own dot. Beyond that a dot stands for a round number of
 * plays (`each`): the columns still hold as many dots as their exact count asks for, and which dot
 * goes where follows a play picked evenly from the whole period.
 */
import type { RankMode } from "../../settings/registry";
import { type PeriodWindow, type WeekStart, windowDays } from "../periods";
import { type Aggregate, artistNameKey, ranked } from "./aggregate";
import { comparable } from "./coverage";
import { type History, indexAt } from "./habits";

/** Artists with a column of their own; everyone else shares the last one. */
const ARTISTS = 6;

export type DotOrder = "date" | "hour" | "artist";
export type DateUnit = "day" | "week" | "month" | "year";

export interface PlayDots {
	plays: number;
	/** How many plays one dot stands for. */
	each: number;
	unit: DateUnit;
	/** Where each date column begins (ms). */
	dates: number[];
	/** The artists with a column. With more artists than that, `counts.artist` has one value more: the others. */
	artists: string[];
	/** Exact plays per column. */
	counts: Record<DotOrder, number[]>;
	/** The column of each dot; the dots are in order of time. */
	columns: Record<DotOrder, number[]>;
	/** What each dot is, when it is a single play. */
	single?: { at: number; song: string; artist: string }[];
}

/** 1, 2, 5, 10, 20, 50 ...: the first one that needs no more than `limit` dots. */
export function playsPerDot(plays: number, limit: number): number {
	for (let ten = 1; ; ten *= 10) for (const n of [1, 2, 5]) if (plays <= n * ten * limit) return n * ten;
}

/** Shares `dots` out by the counts, so the sum fits and no column is off by a whole dot (largest remainder). */
export function shareOut(counts: readonly number[], dots: number): number[] {
	const sum = counts.reduce((a, n) => a + n, 0);
	const exact = counts.map((n) => (sum ? (n * dots) / sum : 0));
	const out = exact.map(Math.floor);
	const missing = Math.min(dots, sum) - out.reduce((a, n) => a + n, 0);
	const byRest = exact.map((_, i) => i).sort((a, b) => exact[b] - out[b] - (exact[a] - out[a]) || a - b);
	for (const i of byRest.slice(0, missing)) out[i]++;
	return out;
}

/** Few enough columns to tell apart: days up to six weeks, then weeks, months and years. */
const unitFor = (days: number): DateUnit =>
	days <= 45 ? "day" : days <= 315 ? "week" : days <= 4 * 366 ? "month" : "year";

/** The start of every date column from `start` to `end`; the first one begins with the period. */
export function dateColumns(start: number, end: number, unit: DateUnit, weekStart: WeekStart): number[] {
	const d = new Date(start);
	const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
	const into = weekStart === "monday" ? (d.getDay() + 6) % 7 : d.getDay();
	const begin = (i: number) =>
		unit === "day"
			? new Date(y, m, day + i)
			: unit === "week"
				? new Date(y, m, day - into + 7 * i)
				: unit === "month"
					? new Date(y, m + i, 1)
					: new Date(y + i, 0, 1);
	const out = [start];
	for (let i = 1; begin(i).getTime() < end; i++) out.push(begin(i).getTime());
	return out;
}

export async function playDots(
	asked: PeriodWindow,
	idx: History,
	read: (start: number, end: number) => Promise<Aggregate>,
	o: { rank: RankMode; limit: number; weekStart: WeekStart },
): Promise<PlayDots> {
	// An older export ends somewhere: the days after it are not days without music.
	const { window: w } = comparable(asked, idx);
	const { log, firstPlayAt } = idx;
	const agg = await read(w.start, w.end);
	const from = indexAt(log.at, w.start);
	const plays = indexAt(log.at, w.end) - from;
	const each = playsPerDot(plays, o.limit);
	const dots = each === 1 ? plays : Math.round(plays / each);

	const first = new Date(firstPlayAt ?? w.start);
	const start =
		w.id === "all-time" ? new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime() : w.start;
	const unit = unitFor(windowDays(w, firstPlayAt));
	const dates = dateColumns(start, w.end, unit, o.weekStart);
	const edges = dates.map((t) => indexAt(log.at, t) - from);
	const byDate = edges.map((at, i) => (edges[i + 1] ?? plays) - at);

	// The log knows artists by name, so one with several Spotify ids is one column.
	const names = new Map<number, string>();
	for (const a of ranked(agg.artists.values(), o.rank, ARTISTS * 2)) {
		const id = log.artists.get(artistNameKey(a.name));
		if (id !== undefined && names.size < ARTISTS && !names.has(id)) names.set(id, a.name);
	}
	const column = new Map([...names.keys()].map((id, i) => [id, i]));
	const byArtist: number[] = Array(names.size + 1).fill(0);
	const byHour: number[] = Array(24).fill(0);
	const hours = new Uint8Array(plays);
	const artists = new Uint8Array(plays);
	for (let i = 0; i < plays; i++) {
		hours[i] = new Date(log.at[from + i]).getHours();
		artists[i] = column.get(log.artist[from + i]) ?? names.size;
		byHour[hours[i]]++;
		byArtist[artists[i]]++;
	}
	if (byArtist[names.size] === 0) byArtist.pop();

	const picks = Array.from({ length: dots }, (_, i) => Math.floor(((i + 0.5) * plays) / dots));
	/** Dots in the order of what they were picked for, dealt into the columns by their exact share. */
	const deal = (counts: number[], of: (play: number) => number): number[] => {
		const sorted = picks.map((_, i) => i).sort((a, b) => of(picks[a]) - of(picks[b]) || a - b);
		const out: number[] = Array(dots).fill(0);
		let at = 0;
		shareOut(counts, dots).forEach((n, col) => {
			for (let k = 0; k < n; k++) out[sorted[at++]] = col;
		});
		return out;
	};
	const song = each === 1 ? [...log.songs.keys()] : [];
	return {
		plays,
		each,
		unit,
		dates,
		artists: [...names.values()],
		counts: { date: byDate, hour: byHour, artist: byArtist },
		columns: {
			date: deal(byDate, (p) => p),
			hour: deal(byHour, (p) => hours[p]),
			artist: deal(byArtist, (p) => artists[p]),
		},
		single:
			each === 1
				? picks.map((p) => {
						const t = agg.tracks.get(song[log.song[from + p]]);
						return { at: log.at[from + p], song: t?.name ?? "", artist: t?.artistName ?? "" };
					})
				: undefined,
	};
}
