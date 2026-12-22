/**
 * The listening style month by month, for its slide in "Your year". Months are nearly the same
 * length, so their styles can be compared; each has the type the month would show on its own
 * under "Your type". Kept apart from the page so it can be tested.
 */
import { t } from "../../shared/i18n/i18n";
import { canTellNew } from "../../shared/providers/local/coverage";
import type { Habits } from "../../shared/providers/local/habits";
import { monthWindow } from "../../shared/providers/periods";
import { listenerPersona } from "./insights";

export interface MonthStyle {
	/** "The Explorer" */
	name: string;
	/** The type in the numbers of that month. */
	proof: string;
}

export interface YearStyles {
	/** January to December; null where there is too little for a style, or nothing yet. */
	months: (MonthStyle | null)[];
	/** New artists were left out, and that made a difference. */
	withoutNew: boolean;
}

/** A single month is no course of a year. */
export const MIN_STYLES = 2;

function styleOf(habits: Habits | undefined, withNew: boolean, h24: boolean): MonthStyle | null {
	const style = habits?.style;
	// Without four weeks of data behind it a month can't be told by its songs. It would get another
	// type than the months after it only because the data begins there.
	if (style?.perSong === undefined) return null;
	const plays = style.hours.reduce((a, b) => a + b, 0);
	const persona = listenerPersona(
		{
			// There is a style, so the month has enough days and plays.
			summary: { plays, windowDays: 28 },
			habits: withNew ? habits : { ...habits, style: { ...style, newShare: undefined } },
			top: undefined,
			hourly: undefined,
			genreCount: undefined,
		},
		h24,
	);
	return persona && { name: persona.name, proof: persona.proof };
}

/**
 * New artists can only be told once the data reaches back about three months. If that begins during
 * the year, no month is judged by them: a change of style would only be the day the data began.
 */
export function yearStyles(
	habits: (Habits | undefined)[],
	year: number,
	firstPlayAt: number | undefined,
	h24 = false,
): YearStyles {
	const all = Array.from({ length: 12 }, (_, m) => styleOf(habits[m], true, h24));
	const known = all.every((style, m) => {
		if (!style) return true;
		const w = monthWindow(year, m);
		return canTellNew({ ...w, start: habits[m]?.style?.measured?.start ?? w.start }, firstPlayAt);
	});
	if (known) return { months: all, withoutNew: false };
	const months = Array.from({ length: 12 }, (_, m) => styleOf(habits[m], false, h24));
	return { months, withoutNew: months.some((s, m) => s?.name !== all[m]?.name) };
}

/** The styles of the year with their months (0 to 11), the most frequent first, then in order of appearance. */
export function styleLanes(months: YearStyles["months"]): { name: string; months: number[] }[] {
	const lanes = new Map<string, number[]>();
	months.forEach((s, m) => {
		if (s) lanes.set(s.name, [...(lanes.get(s.name) ?? []), m]);
	});
	return [...lanes].map(([name, at]) => ({ name, months: at })).sort((a, b) => b.months.length - a.months.length);
}

/** What the months say together. `monthNames`: January to December in the language of the page. */
export function styleSentence(months: YearStyles["months"], monthNames: string[]): string {
	const lanes = styleLanes(months);
	const measured = months.flatMap((s, m) => (s ? [{ name: s.name, m }] : []));
	const n = measured.length;
	if (lanes.length === 1)
		return n === 12
			? t("{name}, all year long.", { name: lanes[0].name })
			: t("{name} in all {n} months measured.", { name: lanes[0].name, n });
	const turns = measured.flatMap((x, i) => (i > 0 && measured[i - 1].name !== x.name ? [i] : []));
	if (turns.length === 1) {
		const [before, after] = [measured[turns[0] - 1], measured[turns[0]]];
		return t("{a} until {last}, {b} from {first}.", {
			a: before.name,
			last: monthNames[before.m],
			b: after.name,
			first: monthNames[after.m],
		});
	}
	if (lanes[0].months.length > lanes[1].months.length)
		return t("Most often {name}: in {k} of {n} months.", { name: lanes[0].name, k: lanes[0].months.length, n });
	return t("{k} styles in {n} months, and none is ahead.", { k: lanes.length, n });
}
