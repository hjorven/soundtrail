/**
 * What the stored history can answer: from which day it reaches back, and up to
 * which day it goes. An export begins and ends somewhere, and neither end is a
 * change in listening.
 */
import { IS_WEB } from "../../constants/env";
import { type PeriodWindow, type TimeSpan, windowUpTo } from "../periods";

const DAY = 86_400_000;

export interface Coverage {
	firstPlayAt: number | undefined;
	lastEntryAt: number | undefined;
}

export interface Comparable {
	/** The window, up to where the data ends. */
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
	const known = { window: ended ? upTo : w, dataUntil: ended ? lastEntryAt : undefined };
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
