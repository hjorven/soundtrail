/**
 * Small sentences about the data, in the brand voice: plain, short, a little
 * warm, numbers do the bragging. Each rule only speaks when its numbers are
 * there; nothing is guessed.
 */
import type { Buckets, Summary, TopArtist } from "../../shared/providers/types";
import { num } from "./components";

export interface ListenerType {
	name: string;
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
		{ v: sum(5, 10), name: "an early riser", line: "Your music starts before most people's coffee." },
		{ v: sum(10, 17), name: "a daytime listener", line: "Music keeps you company through the day." },
		{ v: sum(17, 22), name: "an evening listener", line: "Your music comes out after work." },
		{ v: sum(22, 5), name: "a night owl", line: "Most of your listening happens after 10 pm." },
	];
	const best = parts.reduce((a, b) => (b.v > a.v ? b : a));
	// Nothing clearly ahead: say so instead of forcing a label.
	if (best.v / total < 0.34) return { name: "an all-day listener", line: "No hour owns your music. It's always on." };
	return { name: best.name, line: best.line };
}

const pct = (a: number, b: number) => Math.round((Math.abs(a - b) / b) * 100);

/**
 * One or two sentences for the top of Home. Order: the change against the
 * period before, then something about the top artist, then the rhythm.
 */
export function homeInsights(
	s: Summary | undefined,
	top: TopArtist | undefined,
	hourly: Buckets | undefined,
): string[] {
	const out: string[] = [];
	if (!s || s.plays === 0) return out;
	if (s.durationMs !== undefined && s.previousDurationMs && s.previousDurationMs > 0) {
		const p = pct(s.durationMs, s.previousDurationMs);
		if (p >= 5)
			out.push(
				s.durationMs > s.previousDurationMs
					? `You listened ${p}% more than in the period before.`
					: `You listened ${p}% less than in the period before. Quieter stretches happen.`,
			);
	}
	if (s.newArtists && s.uniqueArtists && s.newArtists >= 3)
		out.push(`${num(s.newArtists)} of your ${num(s.uniqueArtists)} artists were new to you.`);
	else if (top?.count !== undefined && s.plays > 0) {
		const share = Math.round((top.count / s.plays) * 100);
		if (share >= 15) out.push(`${top.name} took ${share}% of your plays. That's loyalty.`);
	}
	if (out.length < 2 && hourly?.counts.some((c) => c > 0)) {
		const t = listenerType(hourly.counts);
		out.push(`You're ${t.name}. ${t.line}`);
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
	const facts: [string, string][] = [["Plays", num(s.plays)]];
	const peak = hourly?.counts.some((c) => c > 0) ? hourly.counts.indexOf(Math.max(...hourly.counts)) : -1;
	const candidates: { score: number; p: Omit<Persona, "facts">; fact: [string, string] }[] = [];

	if (top?.count !== undefined) {
		const share = top.count / s.plays;
		if (share >= 0.2)
			candidates.push({
				score: share / 0.2,
				p: {
					name: "The Loyalist",
					line: `${top.name} is your constant.`,
					why: "One artist takes more than 20% of your plays.",
				},
				fact: [top.name, `${Math.round(share * 100)}% of plays`],
			});
	}
	if (s.newArtists !== undefined && s.uniqueArtists) {
		const share = s.newArtists / s.uniqueArtists;
		// All new means "no history before this window" (all time), not exploring.
		if (share >= 0.4 && s.newArtists < s.uniqueArtists && s.uniqueArtists >= 10)
			candidates.push({
				score: share / 0.4,
				p: {
					name: "The Explorer",
					line: "Always somewhere new.",
					why: "At least 40% of your artists are new to you.",
				},
				fact: ["New artists", `${num(s.newArtists)} of ${num(s.uniqueArtists)}`],
			});
	}
	if (s.uniqueTracks) {
		const fresh = s.uniqueTracks / s.plays;
		if (fresh >= 0.7)
			candidates.push({
				score: fresh / 0.7,
				p: {
					name: "The Collector",
					line: "Rarely the same song twice.",
					why: "At least 7 in 10 plays are a different track.",
				},
				fact: ["Different tracks", num(s.uniqueTracks)],
			});
		if (fresh <= 0.25)
			candidates.push({
				score: 0.25 / Math.max(fresh, 0.01),
				p: {
					name: "The Repeater",
					line: "When a song is right, it stays.",
					why: "Each track plays four times or more on average.",
				},
				fact: ["Plays per track", (s.plays / s.uniqueTracks).toFixed(1)],
			});
	}
	if (genreCount !== undefined && s.topGenre && genreCount >= 8 && s.topGenre.share <= 0.15)
		candidates.push({
			score: 0.15 / Math.max(s.topGenre.share, 0.01),
			p: {
				name: "The Genre Hopper",
				line: "No one sound holds you.",
				why: "Your top genre has 15% of your plays or less.",
			},
			fact: ["Top genre", `${s.topGenre.name}, ${Math.round(s.topGenre.share * 100)}%`],
		});

	// Scores are "how far past the threshold"; capped so one rule can't run away from the others.
	const best = candidates.map((c) => ({ ...c, score: Math.min(c.score, 3) })).sort((a, b) => b.score - a.score)[0];
	if (best) {
		facts.push(best.fact);
		if (peak >= 0) facts.push(["Busiest hour", hourText(peak)]);
		return { ...best.p, facts };
	}
	if (peak < 0 || !hourly) return null;
	const t = listenerType(hourly.counts);
	facts.push(["Busiest hour", hourText(peak)]);
	if (top) facts.push(["Top artist", top.name]);
	const name = t.name.replace(/^an? /, "");
	return {
		name: `The ${name.replace(/\b\w/g, (c) => c.toUpperCase())}`,
		line: t.line,
		why: "From the hours most of your plays happen.",
		facts,
		fromHours: true,
	};
}
