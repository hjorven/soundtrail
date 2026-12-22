/**
 * What the numbers say about a person, in the brand voice: plain, short, a little warm. The
 * listening style is a set of fixed rules on four axes; the sentence on Home is the most
 * striking of a few rules. Each rule only speaks when its numbers are there, nothing is
 * guessed, and nothing repeats a tile. Every sentence brings the numbers that prove it.
 */

import { formatHour, formatShare, genreTitle } from "../../app/format";
import { LANG, LOCALE, t, tn } from "../../shared/i18n/i18n";
import { type Habits, STYLE_DAYS, STYLE_PLAYS, type StyleNumbers } from "../../shared/providers/local/habits";
import { windowDays } from "../../shared/providers/periods";
import type { Buckets, Summary, TopArtist } from "../../shared/providers/types";
import { num } from "./components/format";
import { busiestHour } from "./winner";

/* ---------------- the listening style ---------------- */

/** From here on a rule holds. The texts below name the same numbers. */
const LOYAL = 0.2;
const REPEATS = 4;
const VARIES = 0.7;
const NEW = 0.3;
const HOPS = 0.15;
const DAY_PART = 0.35;

export type AxisId = "artists" | "songs" | "new" | "time";

export interface Axis {
	id: AxisId;
	/** What the two ends mean. */
	from: string;
	to: string;
	/** 0..1 between them. A rule holds in the outer quarters (the time of day has its own). */
	at: number;
	value: string;
	/** This one makes the type. */
	decides: boolean;
}

export interface Persona {
	/** "The Loyalist" */
	name: string;
	line: string;
	/** Why this type, in plain words, with the fixed rule it passed. */
	why: string;
	/** The type in your own numbers, for the line on Home. */
	proof: string;
	facts: [string, string][];
	axes: Axis[];
}

/** Everything a style can be read from; sources that don't keep plays have no `habits`. */
export interface StyleInput {
	summary: Summary | undefined;
	top: TopArtist | undefined;
	hourly: Buckets | undefined;
	genreCount: number | undefined;
	habits: Habits | undefined;
}

/** Between fixed points: values on the left, places on the axis on the right. */
function place(v: number, points: [value: number, at: number][]): number {
	const up = points[0][0] < points[points.length - 1][0];
	const p = up ? points : [...points].reverse();
	if (v <= p[0][0]) return p[0][1];
	for (let i = 1; i < p.length; i++) {
		const [x, y] = p[i];
		const [x0, y0] = p[i - 1];
		if (v <= x) return y0 + ((v - x0) / (x - x0)) * (y - y0);
	}
	return p[p.length - 1][1];
}

const oneDigit = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: n < 9.95 ? 1 : 0 });
const percent = (part: number) => Math.round(part * 100);

/** Four equal parts of the day, so none is ahead just for being longer. */
const DAY_PARTS = [5, 11, 17, 23];

/** The part of the day with the most plays, if it has at least 35% of them and no equal. */
export function dayPart(hours: number[]): { part: number; share: number } | null {
	const sums = DAY_PARTS.map((from) => [0, 1, 2, 3, 4, 5].reduce((s, i) => s + (hours[(from + i) % 24] ?? 0), 0));
	const total = sums.reduce((a, b) => a + b, 0);
	const max = Math.max(...sums);
	if (!total || max / total < DAY_PART || sums.filter((s) => s === max).length > 1) return null;
	return { part: sums.indexOf(max), share: max / total };
}

/** The numbers from a source that only has totals. What depends on the length of the period needs about four weeks. */
function fromTotals({ summary: s, top, hourly, genreCount }: StyleInput): StyleNumbers | undefined {
	if (!s || s.plays < STYLE_PLAYS || s.windowDays < STYLE_DAYS) return undefined;
	const month = s.windowDays >= 28 && s.windowDays <= 31;
	const g = s.topGenre;
	const share = g && (g.playShare ?? g.share);
	const tagged = g?.tagged ?? 1;
	return {
		widened: false,
		// Hours from only a part of the period say nothing about all of it.
		hours: hourly && !hourly.partial ? hourly.counts : [],
		top: top?.count !== undefined ? { name: top.name, share: top.count / s.plays } : undefined,
		perSong: month && s.uniqueTracks ? s.plays / s.uniqueTracks : undefined,
		genre:
			g && share && genreCount !== undefined && genreCount >= 8
				? { name: g.name, share, known: share / tagged, tagged }
				: undefined,
	};
}

/** Whether there is simply not enough yet for a style, whatever the numbers are. */
export function tooLittle(input: StyleInput): boolean {
	const s = input.summary;
	return !!s && s.plays > 0 && (s.plays < STYLE_PLAYS || s.windowDays < STYLE_DAYS);
}

/**
 * Set when only the hours are missing for a style: a source that lists every play has loaded the newest
 * ones and not the whole period. `days` counts the whole days up to its `end` that are loaded.
 */
export function hoursCut(input: StyleInput, end: number): { plays: number; days: number } | null {
	const { hourly, habits, summary } = input;
	if (!summary || habits || !hourly?.partial || !hourly.coverage || tooLittle(input)) return null;
	const { since, plays } = hourly.coverage;
	const next = new Date(since);
	next.setHours(24, 0, 0, 0);
	const start = next.getTime();
	return { plays, days: start < end ? windowDays({ id: "this-year", start, end }) : 0 };
}

/** Says so, with the longest period that would do. None does when seven days are already too many. */
export function hoursCutText({ plays, days }: { plays: number; days: number }, source: string): string {
	const why = t(
		"Your listening style needs the hours of all your plays. From {source}, only the newest {n} of this period are loaded.",
		{ source, n: num(plays) },
	);
	const way =
		days >= STYLE_DAYS
			? t("Pick a shorter period above, {n} days at most.", { n: num(days) })
			: t("They cover less than the 7 days it takes.");
	return `${why} ${way}`;
}

/**
 * The listening style. There is no server, so nothing is compared with other people: each type
 * is a fixed rule on one of four axes, and the card says which rule you passed. The one furthest
 * past its mark wins; the time of day is the fallback.
 */
export function listenerPersona(input: StyleInput, h24 = false): Persona | null {
	const { summary, hourly } = input;
	if (!summary || tooLittle(input)) return null;
	const n = input.habits ? input.habits.style : fromTotals(input);
	if (!n) return null;

	type Rule = Pick<Persona, "name" | "line" | "why" | "proof"> & { axis: AxisId; fact?: [string, string] };
	const rules: { past: number; rule: Rule }[] = [];
	const axes: Omit<Axis, "decides">[] = [];

	const { top, genre, perSong, newShare } = n;
	// Plays without a known genre say nothing: with half of them unknown there is no type.
	const hops = !!genre && genre.tagged >= 0.5 && (genre.of ?? 8) >= 8 && genre.known <= HOPS;
	if (top || hops) {
		const at = hops
			? place(genre.known, [
					[HOPS, 0.75],
					[0, 1],
				])
			: place(top?.share ?? 0, [
					[0.5, 0],
					[LOYAL, 0.25],
					[0.05, 0.75],
					[0, 1],
				]);
		axes.push({
			id: "artists",
			from: t("loyal"),
			to: t("broad"),
			at,
			value:
				hops || !top
					? t("Top genre: {p}% of plays", { p: percent(genre?.share ?? 0) })
					: t("Top artist: {p}% of plays", { p: percent(top.share) }),
		});
		if (top && !hops && top.share >= LOYAL)
			rules.push({
				past: 0.25 - at,
				rule: {
					axis: "artists",
					name: t("The Loyalist"),
					line: t("{name} is your constant.", { name: top.name }),
					why: t("One artist has at least 20% of your plays."),
					proof:
						top.days && top.musicDays
							? t("{name} played on {a} of {b} days with music.", {
									name: top.name,
									a: num(top.days),
									b: num(top.musicDays),
								})
							: t("One artist has at least 20% of your plays."),
					fact: [top.name, t("{p}% of plays", { p: percent(top.share) })],
				},
			});
		else if (hops)
			rules.push({
				past: at - 0.75,
				rule: {
					axis: "artists",
					name: t("The Genre Hopper"),
					line: t("No one sound holds you."),
					why: t("Your top genre has 15% of your plays or less."),
					proof: genre.of
						? t("Your plays spread over {n} genres.", { n: num(genre.of) })
						: t("Your top genre has 15% of your plays or less."),
					fact: [t("Top genre"), `${genreTitle(genre.name)}, ${formatShare(genre.share)}`],
				},
			});
	}
	if (perSong !== undefined) {
		const at = place(perSong, [
			[12, 0],
			[REPEATS, 0.25],
			[1 / VARIES, 0.75],
			[1, 1],
		]);
		axes.push({
			id: "songs",
			from: t("repeats"),
			to: t("varies"),
			at,
			value: t("{n} plays per song in 4 weeks", { n: oneDigit(perSong) }),
		});
		if (perSong >= REPEATS)
			rules.push({
				past: 0.25 - at,
				rule: {
					axis: "songs",
					name: t("The Repeater"),
					line: t("When a song is right, it stays."),
					why: t("In 4 weeks, each song plays at least 4 times on average."),
					proof: t("In 4 weeks, each song played {n} times on average.", { n: oneDigit(perSong) }),
					fact: [t("Plays per song in 4 weeks"), oneDigit(perSong)],
				},
			});
		else if (perSong <= 1 / VARIES)
			rules.push({
				past: at - 0.75,
				rule: {
					axis: "songs",
					name: t("The Collector"),
					line: t("Rarely the same song twice."),
					why: t("In 4 weeks, at least 70 of 100 plays are different songs."),
					proof: t("In 4 weeks, {n} of 100 plays are different songs.", { n: percent(1 / perSong) }),
					fact: [t("Different songs"), t("{n} of 100 plays", { n: percent(1 / perSong) })],
				},
			});
	}
	if (newShare !== undefined) {
		const at = place(newShare, [
			[0, 0],
			[NEW, 0.75],
			[0.6, 1],
		]);
		const p = percent(newShare);
		axes.push({
			id: "new",
			from: t("familiar"),
			to: t("new"),
			at,
			value: t("{p}% new artists in 4 weeks", { p }),
		});
		if (newShare >= NEW)
			rules.push({
				past: at - 0.75,
				rule: {
					axis: "new",
					name: t("The Explorer"),
					line: t("Always somewhere new."),
					why: t("In 4 weeks, at least 30% of your artists are new to you."),
					proof: t("In 4 weeks, {p}% of your artists were new to you.", { p }),
					fact: [t("New artists in 4 weeks"), t("{n}%", { n: p })],
				},
			});
	}
	const total = n.hours.reduce((a, b) => a + b, 0);
	if (total) {
		// The day begins at 5 am here, so music after midnight counts as late.
		const mean = n.hours.reduce((sum, v, h) => sum + v * ((h + 19) % 24), 0) / total;
		axes.push({
			id: "time",
			from: t("early"),
			to: t("late"),
			at: mean / 23,
			value: t("On average around {hour}", { hour: formatHour((Math.round(mean) + 5) % 24, h24) }),
		});
	}

	const best = rules.sort((a, b) => b.past - a.past)[0]?.rule ?? (total ? hoursRule(n.hours, h24) : null);
	if (!best) return null;
	const { axis, fact, ...persona } = best;
	const facts: [string, string][] = [[t("Plays"), num(summary.plays)]];
	if (fact) facts.push(fact);
	const peak = busiestHour(hourly);
	if (peak >= 0) facts.push([t("Busiest hour"), formatHour(peak, h24)]);
	if (!fact && input.top) facts.push([t("Top artist"), input.top.name]);
	return {
		...persona,
		why: n.widened ? `${persona.why} ${t("Measured over the last 4 weeks.")}` : persona.why,
		facts,
		axes: axes.map((a) => ({ ...a, decides: a.id === axis })),
	};
}

/** A type from the time of day. "Most" is only said of more than half. */
function hoursRule(hours: number[], h24: boolean) {
	const best = dayPart(hours);
	if (!best) {
		const none = t("No time of day stands out.");
		return {
			axis: "time" as const,
			name: t("No Fixed Hours"),
			line: none,
			why: t("From the hours of your plays."),
			proof: none,
		};
	}
	const from = DAY_PARTS[best.part];
	const span = { from: formatHour(from, h24), to: formatHour((from + 6) % 24, h24) };
	const line =
		best.share > 0.5
			? t("Most of your plays start between {from} and {to}.", span)
			: t("Between {from} and {to} you listen more than in any other part of the day.", span);
	const names = [t("The Early Riser"), t("The Daytime Listener"), t("The Evening Listener"), t("The Night Owl")];
	return {
		axis: "time" as const,
		name: names[best.part],
		line,
		why: t("One of four parts of the day has at least 35% of your plays."),
		proof: line,
	};
}

/* ---------------- the sentence on Home ---------------- */

export interface ProofRow {
	label: string;
	value: string;
	/** 0..1 for a bar; left out where a length would mean nothing. */
	part?: number;
	/** What the sentence is about. */
	on?: boolean;
}

export interface Statement {
	id: "half" | "song" | "starts" | "comeback" | "top";
	text: string;
	rows: ProofRow[];
	note?: string;
	link: { href: string; label: string };
}

/** Who led the period before. */
export interface TopChange {
	/** Rank of today's number 1 back then; undefined = not in the list. */
	before?: number;
	/** The number 1 of back then. */
	other: string;
	/** The list of back then is complete, so a missing name means no plays. */
	complete: boolean;
}

const date = (d: Date, year = false) =>
	d.toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: year ? "numeric" : undefined });

function clock(minute: number, h24: boolean): string {
	const d = new Date(2024, 0, 1, Math.floor(minute / 60) % 24, minute % 60);
	const full = h24 || LANG === "de";
	return d.toLocaleTimeString(LOCALE, {
		hour: full ? "2-digit" : "numeric",
		minute: "2-digit",
		hourCycle: full ? "h23" : "h12",
	});
}

const artistPage = (name: string) => `#/artist?name=${encodeURIComponent(name)}`;

/** The most striking thing the period has to say that no tile says, or null. */
export function statement(
	h: Habits | undefined,
	change: TopChange | undefined,
	plays: number,
	h24 = false,
): Statement | null {
	const found: { weight: number; s: Statement }[] = [];
	const { half, song, starts, comeback } = h ?? {};
	if (song) {
		const day = date(new Date(`${song.day}T00:00`));
		const rest = song.count - song.onDay;
		const vars = { name: song.name, n: num(song.count), m: num(song.onDay), date: day };
		found.push({
			weight: 0.5 + Math.min(0.4, song.onDay / 50),
			s: {
				id: "song",
				text: rest
					? t("{name} played {n} times, {m} of them on {date}.", vars)
					: t("{name} played {n} times, all on {date}.", vars),
				rows: [
					{ label: day, value: num(song.onDay), part: 1, on: true },
					{ label: t("All other days"), value: num(rest), part: rest / song.onDay },
				],
				link: { href: artistPage(song.artistName), label: song.artistName },
			},
		});
	}
	if (comeback) {
		const [from, to] = [new Date(comeback.from), new Date(comeback.to)];
		const months = Math.max(3, Math.floor((comeback.to - comeback.from) / (30.44 * 86_400_000)));
		found.push({
			weight: 0.55 + Math.min(0.35, months / 40),
			s: {
				id: "comeback",
				text: t("{name} came back after {n} months without a play.", { name: comeback.name, n: num(months) }),
				rows: [
					{ label: t("Last play before"), value: date(from, true) },
					{ label: t("First play after"), value: date(to, true), on: true },
					{ label: t("Plays in the 4 weeks after"), value: num(comeback.plays) },
				],
				link: { href: artistPage(comeback.name), label: comeback.name },
			},
		});
	}
	if (starts) {
		const later = starts.weekend > starts.week;
		const hours = Math.round(Math.abs(starts.weekend - starts.week) / 60);
		found.push({
			weight: 0.45 + Math.min(0.4, hours / 10),
			s: {
				id: "starts",
				text: later
					? tn(
							hours,
							"On weekends your music starts about an hour later.",
							"On weekends your music starts about {n} hours later.",
						)
					: tn(
							hours,
							"On weekends your music starts about an hour earlier.",
							"On weekends your music starts about {n} hours earlier.",
						),
				rows: [
					{ label: t("Monday to Friday"), value: clock(starts.week, h24) },
					{ label: t("Weekend"), value: clock(starts.weekend, h24), on: true },
				],
				note: t("The first play of a typical day. A day begins at {hour} here.", { hour: formatHour(5, h24) }),
				link: { href: "#/times", label: t("Listening times") },
			},
		});
	}
	if (half) {
		const most = half.artists[0].count;
		const sum = half.artists.reduce((a, x) => a + x.count, 0);
		found.push({
			weight: 0.75 - half.artists.length * 0.04,
			s: {
				id: "half",
				text: t("Half your plays come from just {n} artists.", { n: num(half.artists.length) }),
				rows: half.artists.map((a) => ({ label: a.name, value: num(a.count), part: a.count / most })),
				note: t("Together {a} of {b} plays. You played {n} artists in all.", {
					a: num(sum),
					b: num(half.plays),
					n: num(half.of),
				}),
				link: { href: "#/artists", label: t("All artists") },
			},
		});
	}
	if (change && plays >= STYLE_PLAYS) {
		const { before, other, complete } = change;
		const unheard = before === undefined && complete;
		found.push({
			weight: before === 1 ? 0.3 : unheard ? 0.7 : 0.6,
			s: {
				id: "top",
				text:
					before === 1
						? t("Number 1 again, as in the period before.")
						: unheard
							? t("Straight to number 1, without a single play in the period before.")
							: t("New at number 1. Before that it was {name}.", { name: other }),
				rows: [
					{ label: t("This period"), value: t("Number {n}", { n: 1 }), on: true },
					{
						label: t("The period before"),
						value: before ? t("Number {n}", { n: num(before) }) : unheard ? t("no plays") : t("not in the top 200"),
					},
				],
				link: { href: "#/artists", label: t("All artists") },
			},
		});
	}
	return found.sort((a, b) => b.weight - a.weight)[0]?.s ?? null;
}
