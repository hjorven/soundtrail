/**
 * What the stored history can answer: from which day it reaches back, and up to
 * which day it goes. An export begins and ends somewhere, and neither end is a
 * change in listening.
 */
import { IS_WEB } from "../../constants/env";
import { dateKey, type PeriodWindow, type TimeSpan, windowUpTo } from "../periods";

const DAY = 86_400_000;

export interface Coverage {
	firstPlayAt: number | undefined;
	lastEntryAt: number | undefined;
}

/**
 * Whether the data ends on an earlier day than the one of `at`. The days after its last entry are unknown, not
 * days without music, from the first midnight on; what is left of its last day belongs to that day.
 */
export const endsOnEarlierDay = (lastEntryAt: number, at: number): boolean => dateKey(lastEntryAt) < dateKey(at);

/** The later of two moments that can both be unknown. */
export const latest = (a: number | undefined, b: number | undefined): number | undefined =>
	a === undefined || b === undefined ? a : Math.max(a, b);

export interface Comparable {
	/** The window, up to the last entry when the data ends on an earlier day: only days it can speak for count. */
	window: PeriodWindow;
	/** The span to compare it with, up to the point the data reaches; undefined when the history doesn't cover it. */
	previous?: TimeSpan;
	/** The last entry, when it is in the window: what came after it is unknown, also when that is only an hour. */
	lastEntryAt?: number;
	/** The last entry, when the data ends more than a day before the window does. */
	dataUntil?: number;
}

export function comparable(w: PeriodWindow, { firstPlayAt, lastEntryAt }: Coverage): Comparable {
	// The desktop app records plays as they happen, so a quiet week there really was one.
	const inside = IS_WEB && lastEntryAt !== undefined && lastEntryAt >= w.start && lastEntryAt < w.end;
	const upTo = inside ? windowUpTo(w, lastEntryAt + 1) : w;
	const ended = inside && w.end - lastEntryAt > DAY;
	const known = {
		window: inside && endsOnEarlierDay(lastEntryAt, w.end - 1) ? upTo : w,
		dataUntil: ended ? lastEntryAt : undefined,
	};
	const last = inside ? { lastEntryAt } : {};
	const prev = upTo.previous;
	if (!prev || firstPlayAt === undefined) return { ...known, ...last };
	// A history that starts halfway through would read as "740% more" when it is only "no data
	// back then". Nobody starts at midnight, so the first tenth (a day at most) may be missing.
	const slack = Math.min(DAY, (prev.end - prev.start) / 10);
	return { ...known, ...last, previous: firstPlayAt <= prev.start + slack ? prev : undefined };
}

/**
 * "Heard for the first time" needs enough history from before the period, or everyone
 * the file doesn't reach back to counts as new: as long as the period itself, at least
 * 90 days, at most a year.
 */
export function canTellNew(w: PeriodWindow, firstPlayAt: number | undefined): boolean {
	if (firstPlayAt === undefined) return false;
	const need = Math.min(365 * DAY, Math.max(90 * DAY, w.end - w.start));
	return w.start - firstPlayAt >= need - DAY;
}
