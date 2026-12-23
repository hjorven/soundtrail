/**
 * How someone listens, from the plays themselves: the numbers behind the listening style and
 * the sentences on Home.
 *
 * "Different songs per play" falls and "new artists" rises with every extra week, whoever
 * listens. Both are therefore measured in blocks of 28 days, and the middle block counts, so
 * four weeks and six months of the same listening give the same style. A shorter period borrows
 * the four weeks that end with it for these two; everything else comes from the period itself.
 */

import type { RankMode } from "../../settings/registry";
import type { ArtistRecord, PlayEvent } from "../../types/play-event";
import { canLookUp } from "../../util/unknown-artist";
import { dateKey, fourWeeksTo, type PeriodWindow, type TimeSpan, windowDays } from "../periods";
import { type Aggregate, artistNameKey, ranked, songKey } from "./aggregate";
import { type Coverage, canTellNew, comparable } from "./coverage";
import { genreStats } from "./genre-stats";

const BLOCK_DAYS = 28;
/** Shorter periods and fewer plays than this say nothing about a person. */
export const STYLE_DAYS = 7;
export const STYLE_PLAYS = 20;
/** A block with fewer artists has no share of new ones worth naming. */
const NEW_ARTISTS_FROM = 10;

export interface StyleNumbers {
	/** The four weeks behind `perSong` and `newShare`, when the period itself is shorter. */
	measured?: TimeSpan;
	/** Plays per hour of the day. */
	hours: number[];
	/** The number 1 of the artists; `share` of the plays, `days` of `musicDays` with at least one play of them. */
	top?: { name: string; share: number; days?: number; musicDays?: number };
	/** Plays per different song in 28 days. */
	perSong?: number;
	/** 0..1 of the artists in 28 days that were never heard before. */
	newShare?: number;
	genre?: {
		name: string;
		/** Of all plays. */
		share: number;
		/** Of the plays whose genre is known. */
		known: number;
		/** Share of the plays whose genre is known. */
		tagged: number;
		/** Share of the plays whose artist hasn't been looked up yet. */
		pending?: number;
		/** How many genres there are. */
		of?: number;
		/** The first of them. */
		largest?: GenrePart[];
	};
}

interface Pause {
	name: string;
	from: number;
	to: number;
	plays: number;
	open?: true;
}

export interface GenrePart {
	name: string;
	share: number;
}

/** More genres than this would be specks in the figure on the share card. */
export const GENRE_DOTS = 30;

export interface Habits {
	/** Undefined when the period is too short or has too few plays. */
	style?: StyleNumbers;
	/** The fewest artists that together have half of the plays. */
	half?: { artists: { name: string; count: number }[]; plays: number; of: number };
	/** The plays are from more than one calendar year, so a date needs its year. */
	years?: true;
	/** A song that was played mostly on one day. */
	song?: { name: string; artistName: string; count: number; onDay: number; day: string };
	/** The middle first play of a day in minutes after midnight; a day begins at 5 am, so up to 29 hours. */
	starts?: { week: number; weekend: number };
	/**
	 * An artist who came back after months without a play; `plays` in the four weeks after, also when
	 * the period ends earlier. `open`: the data doesn't reach that far yet, so they are the plays since.
	 */
	comeback?: Pause;
}

/* ---------------- every play in a few numbers, kept from the one read of the whole history ---------------- */

const DAY = 86_400_000;

/** Reading a long history again takes seconds, so what the questions here need stays in memory: about 5 MB for 200,000 plays. */
export interface PlayLog {
	/** Start of each play, in order; `song` and `artist` are indexes into the names. */
	at: number[];
	song: number[];
	artist: number[];
	songs: Map<string, number>;
	artists: Map<string, number>;
}
export const emptyLog = (): PlayLog => ({ at: [], song: [], artist: [], songs: new Map(), artists: new Map() });

function idOf(ids: Map<string, number>, key: string): number {
	let id = ids.get(key);
	if (id === undefined) {
		id = ids.size;
		ids.set(key, id);
	}
	return id;
}

/** Plays have to come in order of time. */
export function logPlay(log: PlayLog, e: PlayEvent): void {
	log.at.push(e.startedAt);
	log.song.push(idOf(log.songs, songKey(e)));
	log.artist.push(idOf(log.artists, artistNameKey(e.artistName)));
}

/** First play at or after `t`. */
export function indexAt(at: number[], t: number): number {
	let lo = 0;
	let hi = at.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (at[mid] < t) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/* ---------------- one period ---------------- */

const dayStart = (ms: number, plus = 0) => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus).getTime();
};

function median(values: number[]): number {
	const v = [...values].sort((a, b) => a - b);
	const mid = v.length >> 1;
	return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export interface History extends Coverage {
	daily: Map<string, unknown>;
	log: PlayLog;
}

interface Read {
	aggregate(start: number, end: number): Promise<Aggregate>;
	records: Map<string, Pick<ArtistRecord, "genres">>;
}

/** The days of a period that the data can speak for: from the first play on, if that is later than its start. */
export const knownDays = (w: PeriodWindow, firstPlayAt: number): number =>
	windowDays({ ...w, start: Math.max(w.start, Math.min(firstPlayAt, w.end - 1)) }, firstPlayAt);

export async function habitsOf(asked: PeriodWindow, rank: RankMode, idx: History, read: Read): Promise<Habits> {
	const { window: w } = comparable(asked, idx);
	const { firstPlayAt, log } = idx;
	const agg = await read.aggregate(w.start, w.end);
	if (firstPlayAt === undefined || agg.plays === 0) return {};
	const days = knownDays(w, firstPlayAt);
	const after = dayStart(w.end - 1, 1);
	const first = Math.max(w.start, dayStart(firstPlayAt));
	const widened = days < BLOCK_DAYS;
	const from = widened ? Math.max(fourWeeksTo(w).start, dayStart(firstPlayAt)) : first;
	const styled = days >= STYLE_DAYS && agg.plays >= STYLE_PLAYS;
	const top = ranked(agg.artists.values(), rank, 1)[0];
	const blocks = blockNumbers(log, from, after, firstPlayAt);
	const borrowed = widened && (blocks.perSong !== undefined || blocks.newShare !== undefined);
	const years = new Set([...agg.days.keys()].map((d) => d.slice(0, 4)));
	return {
		style: styled
			? {
					measured: borrowed ? { start: from, end: w.end } : undefined,
					hours: agg.hourCounts,
					top: top && {
						name: top.name,
						share: top.count / agg.plays,
						days: daysWith(log, log.artists.get(artistNameKey(top.name)), w.start, w.end),
						musicDays: agg.days.size,
					},
					...blocks,
					genre: genreOf(agg, read.records),
				}
			: undefined,
		half: halfOf(agg),
		years: years.size > 1 ? true : undefined,
		song: songOf(agg, log, w),
		starts: startsOf(firstPlays(log, w)),
		// "Back" in a view of everything could be years ago.
		comeback: w.id === "all-time" ? undefined : comebackOf(pauses(idx, agg, w), idx.daily),
	};
}

function daysWith(log: PlayLog, artist: number | undefined, start: number, end: number): number {
	let n = 0;
	let next = 0;
	for (let i = indexAt(log.at, start); i < log.at.length && log.at[i] < end; i++) {
		if (log.artist[i] !== artist || log.at[i] < next) continue;
		n++;
		next = dayStart(log.at[i], 1);
	}
	return n;
}

/** Whole blocks of 28 days, back from the end of the period to `from`. */
function blockNumbers(
	log: PlayLog,
	from: number,
	after: number,
	firstPlayAt: number,
): Pick<StyleNumbers, "perSong" | "newShare"> {
	const perSong: number[] = [];
	const newShare: number[] = [];
	// The first play of an artist in the whole history is where the id first appears.
	const firstAt: number[] = [];
	log.artist.forEach((a, i) => {
		firstAt[a] ??= log.at[i];
	});
	for (let end = after; ; ) {
		const start = dayStart(end, -BLOCK_DAYS);
		if (start < from) break;
		const [a, b] = [indexAt(log.at, start), indexAt(log.at, end)];
		if (b - a >= STYLE_PLAYS) {
			perSong.push((b - a) / new Set(log.song.slice(a, b)).size);
			const artists = [...new Set(log.artist.slice(a, b))];
			if (artists.length >= NEW_ARTISTS_FROM && canTellNew({ id: "last-4-weeks", start, end }, firstPlayAt))
				newShare.push(artists.filter((x) => firstAt[x] >= start).length / artists.length);
		}
		end = start;
	}
	return {
		perSong: perSong.length ? median(perSong) : undefined,
		newShare: newShare.length ? median(newShare) : undefined,
	};
}

function genreOf(agg: Aggregate, records: Read["records"]): StyleNumbers["genre"] {
	const { list, tagged } = genreStats(agg, records, "streams");
	const first = list[0];
	const largest = list.slice(0, GENRE_DOTS).map(({ name, share }) => ({ name, share }));
	if (!first) return undefined;
	let open = 0;
	for (const a of agg.artists.values()) if (!records.has(a.uri) && canLookUp(a.uri, a.name)) open += a.count;
	return {
		name: first.name,
		share: first.share,
		known: first.share / tagged,
		tagged,
		pending: open / agg.plays,
		of: list.length,
		largest,
	};
}

/* ---------------- what a sentence can be about ---------------- */

const HALF_PLAYS = 50;
const HALF_MAX = 10;

/** Only said when a few carry many: at most ten artists, and at least four times as many in all. */
export function halfOf(agg: Pick<Aggregate, "artists" | "plays">): Habits["half"] {
	if (agg.plays < HALF_PLAYS) return undefined;
	const artists: { name: string; count: number }[] = [];
	let sum = 0;
	for (const a of ranked(agg.artists.values(), "streams", HALF_MAX)) {
		artists.push({ name: a.name, count: a.count });
		sum += a.count;
		if (sum * 2 < agg.plays) continue;
		// One artist with half of everything already stands in the hero.
		return artists.length > 1 && agg.artists.size >= artists.length * 4
			? { artists, plays: agg.plays, of: agg.artists.size }
			: undefined;
	}
	return undefined;
}

const SONG_PLAYS = 8;

/** The song with the most plays on one day, if that is at least 60% of its plays. */
function songOf(agg: Aggregate, log: PlayLog, w: PeriodWindow): Habits["song"] {
	if (agg.days.size < 2) return undefined;
	const perDay = new Map<number, Map<number, number>>();
	for (const s of agg.tracks.values()) {
		const id = log.songs.get(s.key);
		if (s.count >= SONG_PLAYS && id !== undefined) perDay.set(id, new Map());
	}
	let day = 0;
	let next = 0;
	for (let i = indexAt(log.at, w.start); i < log.at.length && log.at[i] < w.end; i++) {
		if (log.at[i] >= next) {
			day = dayStart(log.at[i]);
			next = dayStart(day, 1);
		}
		const days = perDay.get(log.song[i]);
		if (days) days.set(day, (days.get(day) ?? 0) + 1);
	}
	let best: Habits["song"];
	for (const s of agg.tracks.values()) {
		const [on, onDay] = [...(perDay.get(log.songs.get(s.key) ?? -1) ?? [])].reduce(
			(a, b) => (b[1] > a[1] ? b : a),
			[0, 0],
		);
		if (!onDay || onDay * 10 < s.count * 6 || (best && onDay <= best.onDay)) continue;
		best = { name: s.name, artistName: s.artistName, count: s.count, onDay, day: dateKey(on) };
	}
	return best;
}

const DAY_FROM = 5;

/**
 * The first play of every day. Music after midnight still belongs to the evening before, so what is
 * heard in the first night of a period is about a day outside of it.
 */
function firstPlays(log: PlayLog, w: PeriodWindow): { minute: number; weekend: boolean }[] {
	const out = new Map<number, { minute: number; weekend: boolean }>();
	const from = new Date(w.start).setHours(DAY_FROM, 0, 0, 0);
	for (let i = indexAt(log.at, from); i < log.at.length && log.at[i] < w.end; ) {
		const d = new Date(log.at[i]);
		const early = d.getHours() < DAY_FROM;
		const own = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (early ? 1 : 0));
		if (!out.has(own.getTime()))
			out.set(own.getTime(), {
				minute: d.getHours() * 60 + d.getMinutes() + (early ? 1440 : 0),
				weekend: own.getDay() % 6 === 0,
			});
		// On to the first play of the next day.
		i = indexAt(log.at, new Date(own.getFullYear(), own.getMonth(), own.getDate() + 1, DAY_FROM).getTime());
	}
	return [...out.values()];
}

/** At least four weekend days and eight others, and an hour between them. */
export function startsOf(days: { minute: number; weekend: boolean }[]): Habits["starts"] {
	const of = (weekend: boolean) => days.filter((d) => d.weekend === weekend).map((d) => d.minute);
	const [weekend, week] = [of(true), of(false)];
	if (weekend.length < 4 || week.length < 8) return undefined;
	const starts = { week: Math.round(median(week)), weekend: Math.round(median(weekend)) };
	const sign = Math.sign(starts.weekend - starts.week);
	// Three of four weekend days, or one odd Sunday would be a habit.
	const agree = weekend.filter((m) => (m - starts.week) * sign > 0).length;
	return Math.abs(starts.weekend - starts.week) >= 60 && agree * 4 >= weekend.length * 3 ? starts : undefined;
}

const PAUSE_MS = 90 * DAY;
/** So many plays before the pause, and again within four weeks after it: someone heard once in a while never left. */
const BACK_PLAYS = 10;
const BACK_DAYS = 30;

/** The same time of day, four weeks later. */
function fourWeeksAfter(ms: number): number {
	const d = new Date(ms);
	return d.setDate(d.getDate() + BLOCK_DAYS);
}

function pauses({ log, lastEntryAt = 0 }: History, agg: Aggregate, w: PeriodWindow): Pause[] {
	const found: Pause[] = [];
	const names = new Map([...agg.artists.values()].map((a) => [log.artists.get(artistNameKey(a.name)), a.name]));
	const last: number[] = [];
	const count: number[] = [];
	const back = new Map<number, { pause: Pause; until: number }>();
	// A pause has to end in the period; the four weeks after it may go on longer.
	const latest = fourWeeksAfter(w.end);
	for (let i = 0; i < log.at.length && log.at[i] < latest; i++) {
		const [at, a] = [log.at[i], log.artist[i]];
		const n = count[a] ?? 0;
		const name = names.get(a);
		if (at >= w.start && at < w.end && n >= BACK_PLAYS && at - last[a] >= PAUSE_MS && name !== undefined) {
			const until = fourWeeksAfter(at);
			const pause: Pause = { name, from: last[a], to: at, plays: 0, ...(lastEntryAt < until && { open: true }) };
			found.push(pause);
			back.set(a, { pause, until });
		}
		const since = back.get(a);
		if (since && at < since.until) since.pause.plays++;
		last[a] = at;
		count[a] = n + 1;
	}
	return found;
}

/** The longest pause that ended in the period. Days without any music at all (a missing file) are no pause. */
export function comebackOf(back: Pause[], daily: Map<string, unknown>): Habits["comeback"] {
	const days = [...daily.keys()];
	const listened = (a: number, b: number) => {
		const [from, to] = [dateKey(a), dateKey(b)];
		return days.filter((d) => d > from && d < to).length;
	};
	return back
		.filter((b) => b.plays >= BACK_PLAYS)
		.sort((a, b) => b.to - b.from - (a.to - a.from))
		.find((b) => listened(b.from, b.to) >= BACK_DAYS);
}
