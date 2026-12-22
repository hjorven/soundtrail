/**
 * Small sentences about the data, in the brand voice: plain, short, a little
 * warm, numbers do the bragging. Each rule only speaks when its numbers are
 * there; nothing is guessed.
 */

import { formatShare, PREVIOUS_LABEL } from "../../app/format";
import { LOCALE, t } from "../../shared/i18n/i18n";
import type { Buckets, Summary, TopArtist } from "../../shared/providers/types";
import { num } from "./components/format";

export interface ListenerType {
	/** "The Night Owl": the type as a title. */
	type: string;
	/** "You're a night owl.": the type in a sentence. */
	sentence: string;
	line: string;
}

/**
 * When most of your plays happen, as a type. Buckets are sums of plays over
 * the hours: early (5-10), day (10-17), evening (17-22), night (22-5).
 */
export function listenerType(counts: number[]): ListenerType {
	const sum = (from: number, to: number) => {
		let s = 0;
		for (let h = from; h !== to; h = (h + 1) % 24) s += counts[h] ?? 0;
		return s;
	};
	const total = counts.reduce((a, b) => a + b, 0) || 1;
	const parts = [
		{
			v: sum(5, 10),
			type: t("The Early Riser"),
			sentence: t("You're an early riser."),
			line: t("Your music starts before most people's coffee."),
		},
		{
			v: sum(10, 17),
			type: t("The Daytime Listener"),
			sentence: t("You're a daytime listener."),
			line: t("Music keeps you company through the day."),
		},
		{
			v: sum(17, 22),
			type: t("The Evening Listener"),
			sentence: t("You're an evening listener."),
			line: t("Your music comes out after work."),
		},
		{
			v: sum(22, 5),
			type: t("The Night Owl"),
			sentence: t("You're a night owl."),
			line: t("Most of your listening happens after 10 pm."),
		},
	];
	const best = parts.reduce((a, b) => (b.v > a.v ? b : a));
	// Nothing clearly ahead: say so instead of forcing a label.
	if (best.v / total < 0.34)
		return {
			type: t("The All-Day Listener"),
			sentence: t("You're an all-day listener."),
			line: t("No hour owns your music. It's always on."),
		};
	return { type: best.type, sentence: best.sentence, line: best.line };
}

const pct = (a: number, b: number) => Math.round((Math.abs(a - b) / b) * 100);

/**
 * One or two sentences for the top of Home. Order: the change against the
 * period before, then artists heard for the first time, then the rhythm.
 */
export function homeInsights(s: Summary | undefined, hourly: Buckets | undefined, periodId = ""): string[] {
	const out: string[] = [];
	if (!s || s.plays === 0) return out;
	// The same base as the listening time tile ("than this point last year"), named the same way.
	const than = PREVIOUS_LABEL[periodId];
	if (than && s.durationMs !== undefined && s.previousDurationMs && s.previousDurationMs > 0) {
		const p = pct(s.durationMs, s.previousDurationMs);
		if (p >= 5)
			out.push(
				s.durationMs > s.previousDurationMs
					? t("You listened {p}% more than {than}.", { p, than })
					: t("You listened {p}% less than {than}. Quieter stretches happen.", { p, than }),
			);
	}
	// The top artist's share already stands under its name in the hero, so it isn't repeated here.
	if (s.newArtists && s.uniqueArtists && s.newArtists >= 3)
		out.push(
			t("You heard {a} of your {b} artists for the first time.", { a: num(s.newArtists), b: num(s.uniqueArtists) }),
		);
	if (out.length < 2 && hourly?.counts.some((c) => c > 0)) {
		const lt = listenerType(hourly.counts);
		out.push(`${lt.sentence} ${lt.line}`);
	}
	return out.slice(0, 2);
}

export interface Persona {
	/** "The Loyalist" */
	name: string;
	line: string;
	/** Why this type, in plain words, with the fixed rule it passed. */
	why: string;
	facts: [string, string][];
	/** True for the time-of-day fallback, which Home already says in words. */
	fromHours?: boolean;
}

/**
 * A listener type from numbers the source already has. There is no server,
 * so nothing is compared with other people: each type is a fixed rule, and
 * the card says which rule you passed. The strongest match wins (how far
 * past its threshold you are); the time of day is the fallback.
 */
export function listenerPersona(
	s: Summary | undefined,
	top: TopArtist | undefined,
	hourly: Buckets | undefined,
	genreCount: number | undefined,
	hourText: (h: number) => string = (h) => `${h}:00`,
): Persona | null {
	if (!s || s.plays < 20) return null;
	const facts: [string, string][] = [[t("Plays"), num(s.plays)]];
	const peak = hourly?.counts.some((c) => c > 0) ? hourly.counts.indexOf(Math.max(...hourly.counts)) : -1;
	const candidates: { score: number; p: Omit<Persona, "facts">; fact: [string, string] }[] = [];

	if (top?.count !== undefined) {
		const share = top.count / s.plays;
		if (share >= 0.2)
			candidates.push({
				score: share / 0.2,
				p: {
					name: t("The Loyalist"),
					line: t("{name} is your constant.", { name: top.name }),
					why: t("One artist takes more than 20% of your plays."),
				},
				fact: [top.name, t("{p}% of plays", { p: Math.round(share * 100) })],
			});
	}
	if (s.newArtists !== undefined && s.uniqueArtists) {
		const share = s.newArtists / s.uniqueArtists;
		// All new means "no history before this window" (all time), not exploring.
		if (share >= 0.4 && s.newArtists < s.uniqueArtists && s.uniqueArtists >= 10)
			candidates.push({
				score: share / 0.4,
				p: {
					name: t("The Explorer"),
					line: t("Always somewhere new."),
					why: t("You heard at least 40% of your artists for the first time."),
				},
				fact: [t("First heard"), t("{a} of {b}", { a: num(s.newArtists), b: num(s.uniqueArtists) })],
			});
	}
	if (s.uniqueTracks) {
		const fresh = s.uniqueTracks / s.plays;
		if (fresh >= 0.7)
			candidates.push({
				score: fresh / 0.7,
				p: {
					name: t("The Collector"),
					line: t("Rarely the same song twice."),
					why: t("At least 7 in 10 plays are a different track."),
				},
				fact: [t("Different tracks"), num(s.uniqueTracks)],
			});
		if (fresh <= 0.25)
			candidates.push({
				score: 0.25 / Math.max(fresh, 0.01),
				p: {
					name: t("The Repeater"),
					line: t("When a song is right, it stays."),
					why: t("Each track plays four times or more on average."),
				},
				fact: [
					t("Plays per track"),
					(s.plays / s.uniqueTracks).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
				],
			});
	}
	// The rule speaks of plays, also when lists rank by time. Plays without a known genre say nothing:
	// with half of them unknown there is no type, and what is known is measured on its own.
	const genre = s.topGenre;
	const genreShare = genre && (genre.playShare ?? genre.share);
	const tagged = genre?.tagged ?? 1;
	if (genreCount !== undefined && genre && genreShare && genreCount >= 8 && tagged >= 0.5) {
		const known = genreShare / tagged;
		if (known <= 0.15)
			candidates.push({
				score: 0.15 / Math.max(known, 0.01),
				p: {
					name: t("The Genre Hopper"),
					line: t("No one sound holds you."),
					why: t("Your top genre has 15% of your plays or less."),
				},
				fact: [t("Top genre"), `${genre.name}, ${formatShare(genreShare)}`],
			});
	}

	// Scores are "how far past the threshold"; capped so one rule can't run away from the others.
	const best = candidates.map((c) => ({ ...c, score: Math.min(c.score, 3) })).sort((a, b) => b.score - a.score)[0];
	if (best) {
		facts.push(best.fact);
		if (peak >= 0) facts.push([t("Busiest hour"), hourText(peak)]);
		return { ...best.p, facts };
	}
	if (peak < 0 || !hourly) return null;
	const lt = listenerType(hourly.counts);
	facts.push([t("Busiest hour"), hourText(peak)]);
	if (top) facts.push([t("Top artist"), top.name]);
	return {
		name: lt.type,
		line: lt.line,
		why: t("From the hours most of your plays happen."),
		facts,
		fromHours: true,
	};
}
