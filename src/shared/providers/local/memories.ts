/**
 * What the history remembers by itself: which years have plays on today's date, one milestone
 * worth a card, and what was new in a year. It is filled while the provider walks through all
 * plays for its index, so it costs no pass of its own.
 *
 * A milestone only counts today and for the seven days after it. At most one is shown: a round
 * play or 100 hours with an artist happens once, so it goes before an anniversary, which returns.
 */

import type { RankMode } from "../../settings/registry";
import type { PlayEvent } from "../../types/play-event";
import { dateKey, type PeriodWindow } from "../periods";
import type { DayTotal, Milestone, RecentPlay, TopArtist, YearNews } from "../types";
import { type ArtistRow, artistNameKey } from "./aggregate";

const HOUR = 3_600_000;
/** How long a milestone stays news, in days after it. */
const NEWS_DAYS = 7;
/** "Heard for the first time" is a guess near the start of the data, so those days don't count. */
const LEAD_DAYS = 90;
const MIN_ANNIVERSARY_PLAYS = 50;
const ARTIST_HOURS = 100;

const isRound = (n: number) => n === 1000 || n === 5000 || (n > 0 && n % 10_000 === 0);

const dayStart = (ms: number, days = 0) => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
};

/** Month and day of `like` in another year; 29 February is the 28th where there is none. */
export function sameDate(like: number, year: number): number {
	const d = new Date(like);
	const last = new Date(year, d.getMonth() + 1, 0).getDate();
	return new Date(year, d.getMonth(), Math.min(d.getDate(), last)).getTime();
}

/** The whole day of `now`'s date in another year, or 29 February there. */
export function dayInYear(year: number, now: number, leapDay = false): PeriodWindow {
	const start = leapDay ? new Date(year, 1, 29).getTime() : sameDate(now, year);
	return { id: "today", start, end: dayStart(start, 1) };
}

const hasLeapDay = (year: number) => new Date(year, 1, 29).getMonth() === 1;

/**
 * Earlier years with plays on today's date, newest first. On 28 February of a year that ends the
 * month there, a year with nothing on the 28th gives its 29th, which would have no day otherwise.
 */
export function daysLikeToday(daily: Map<string, { count: number }>, firstPlayAt: number, now: number): DayTotal[] {
	const out: DayTotal[] = [];
	const d = new Date(now);
	const lastOfFebruary = d.getMonth() === 1 && d.getDate() === 28 && !hasLeapDay(d.getFullYear());
	for (let year = new Date(now).getFullYear() - 1; year >= new Date(firstPlayAt).getFullYear(); year--) {
		const count = daily.get(dateKey(sameDate(now, year)))?.count ?? 0;
		if (count > 0) out.push({ year, count });
		else if (lastOfFebruary && hasLeapDay(year)) {
			const extra = daily.get(`${year}-02-29`)?.count ?? 0;
			if (extra > 0) out.push({ year, count: extra, leapDay: true });
		}
	}
	return out;
}

/**
 * The artist most of a day was, by what its list is ranked by; undefined on a tie. A single play is
 * no majority, and in time a lead has to be a minute, because that is what the numbers show.
 */
export function mostPlayed(artists: TopArtist[], rank: RankMode): string | undefined {
	const [first, second] = artists;
	if (!first) return undefined;
	if (rank === "minutes" && first.durationMs !== undefined) {
		if (!second && (first.count ?? 0) <= 1) return undefined;
		return first.durationMs - (second?.durationMs ?? 0) >= 60_000 ? first.name : undefined;
	}
	return (first.count ?? 0) > Math.max(1, second?.count ?? 0) ? first.name : undefined;
}

/** At most three of them: the newest, the oldest, and of the others the one with the most plays. */
export function pickDays<T extends DayTotal>(days: T[]): T[] {
	if (days.length <= 3) return days;
	const best = days.slice(1, -1).reduce((a, d) => (d.count > a.count ? d : a));
	return [days[0], best, days[days.length - 1]];
}

const asPlay = (e: PlayEvent): RecentPlay => ({
	uri: e.trackUri,
	name: e.trackName,
	artistName: e.artistName,
	albumName: e.albumName || undefined,
	image: e.albumArt,
	playedAt: e.startedAt,
});

interface Heard {
	first: PlayEvent;
	count: number;
	ms: number;
	/** The play that filled the 100 hours. */
	hundred?: PlayEvent;
}

export class MemoryLog {
	private plays = 0;
	private artists = new Map<string, Heard>();
	private round: { n: number; play: PlayEvent }[] = [];
	private firstOfYear = new Map<number, PlayEvent>();

	/** Plays only (no skips), oldest first. */
	add(e: PlayEvent): void {
		this.plays++;
		if (isRound(this.plays)) this.round.push({ n: this.plays, play: e });
		const year = new Date(e.startedAt).getFullYear();
		if (!this.firstOfYear.has(year)) this.firstOfYear.set(year, e);
		const key = artistNameKey(e.artistName);
		let a = this.artists.get(key);
		if (!a) {
			a = { first: e, count: 0, ms: 0 };
			this.artists.set(key, a);
		}
		a.count++;
		a.ms += Math.max(0, e.playedMs || 0);
		if (!a.hundred && a.ms >= ARTIST_HOURS * HOUR) a.hundred = e;
	}

	milestone(now: number): Milestone | undefined {
		const from = dayStart(now, -NEWS_DAYS);
		const isNews = (e: PlayEvent | undefined): e is PlayEvent => !!e && e.startedAt >= from && e.startedAt <= now;

		const round = this.round.filter((r) => isNews(r.play)).pop();
		if (round) return { kind: "play", n: round.n, play: asPlay(round.play) };

		const hours = [...this.artists.values()]
			.map((a) => a.hundred)
			.filter(isNews)
			.sort((a, b) => b.startedAt - a.startedAt)[0];
		if (hours) return { kind: "hours", n: ARTIST_HOURS, play: asPlay(hours) };

		const begin = Math.min(...[...this.firstOfYear.values()].map((e) => e.startedAt));
		const known = dayStart(begin, LEAD_DAYS);
		const thisYear = new Date(now).getFullYear();
		let best: { at: number; years: number; heard: Heard } | undefined;
		for (const heard of this.artists.values()) {
			const { first, count } = heard;
			if (count < MIN_ANNIVERSARY_PLAYS || first.startedAt < known) continue;
			// In the first week of January the date can still be one of last year.
			for (const year of [thisYear, thisYear - 1]) {
				const at = sameDate(first.startedAt, year);
				const years = year - new Date(first.startedAt).getFullYear();
				if (years < 1 || at < from || at > now) continue;
				if (!best || at > best.at || (at === best.at && count > best.heard.count)) best = { at, years, heard };
			}
		}
		return (
			best && {
				kind: "anniversary",
				n: best.years,
				// Not on 28 February for a 29th: that day is only the nearest one.
				today: dateKey(best.heard.first.startedAt).slice(5) === dateKey(now).slice(5),
				play: asPlay(best.heard.first),
			}
		);
	}

	/** `artists` are the ones of the window; `canTell`: the history goes back far enough to call one new. */
	yearNews(w: PeriodWindow, artists: Iterable<ArtistRow>, canTell: boolean): YearNews {
		const first = this.firstOfYear.get(new Date(w.start).getFullYear());
		let found: YearNews["discovery"];
		for (const a of canTell ? artists : []) {
			const since = this.artists.get(artistNameKey(a.name))?.first.startedAt;
			if (since === undefined || since < w.start) continue;
			if (!found || a.count > found.count || (a.count === found.count && since < found.firstPlayAt))
				found = { name: a.name, count: a.count, firstPlayAt: since };
		}
		return { firstPlay: first && asPlay(first), discovery: found };
	}
}
