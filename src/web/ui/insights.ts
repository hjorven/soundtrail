/**
 * What the numbers say about a person, in the brand voice: plain, short, a little warm. The
 * listening style is a set of fixed rules on four axes; the sentence on Home is the most
 * striking of a few rules. Each rule only speaks when its numbers are there, nothing is
 * guessed, and nothing repeats a tile. A rule reads the rounded number on screen, so the two never disagree. Every sentence brings the numbers that prove it.
 */
import { formatHour, formatShare, genreTitle } from "../../app/format";
import { dateRange, longDate, solid } from "../../shared/i18n/dates";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import {
	GENRE_DOTS,
	type GenrePart,
	type Habits,
	STYLE_DAYS,
	STYLE_PLAYS,
	type StyleNumbers,
} from "../../shared/providers/local/habits";
import {
	endsMidDay,
	freePeriod,
	type PeriodWindow,
	spanText,
	type TimeSpan,
	windowDays,
} from "../../shared/providers/periods";
import type { Buckets, Summary, TopArtist, TopGenre } from "../../shared/providers/types";
import { formatClock, num } from "./components/format";
import { dataBeside, type Query } from "./data";
import { periodWhen } from "./period-words";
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

/** What the figure on the share card is made of: the numbers behind the type, as shown in its text. */
export type Figure =
	/** Percent of the plays that are the top artist's. */
	| { kind: "loyal"; part: number }
	/** Largest first; `all`: there are no others. */
	| { kind: "hopper"; genres: GenrePart[]; all: boolean }
	/** Plays per song in four weeks. */
	| { kind: "repeat"; times: number }
	/** Different songs in 100 plays. */
	| { kind: "collect"; different: number }
	/** New ones in 100 artists. */
	| { kind: "explore"; fresh: number }
	/** Plays per hour; `from`: first hour of the six that make the type; `labels` for 0, 6, 12 and 18. */
	| { kind: "hours"; counts: number[]; from?: number; labels: string[] };

export interface Persona {
	/** "The Loyalist" */
	name: string;
	line: string;
	/** Why this type, in plain words, with the fixed rule it passed and the days it was measured on, if not the period. */
	why: string;
	/** The days behind the other axes, when a short period borrowed four weeks for them. */
	measured?: string;
	/** The type in your own numbers, for the line on Home. */
	proof: string;
	facts: [string, string][];
	axes: Axis[];
	/** Undefined when the source doesn't give what it would show. */
	figure?: Figure;
}

/** Its text names the top genre, which can become another one while artists are still looked up. */
export const namesGenre = (p: Persona): boolean => p.facts.some(([label]) => label === t("Top genre"));

/** Everything a style can be read from; sources that don't keep plays have no `habits`. */
export interface StyleInput {
	summary: Summary | undefined;
	top: TopArtist | undefined;
	hourly: Buckets | undefined;
	genreCount: number | undefined;
	/** All of them, for a source that only has totals: the one with the most plays can be far down when sorted by time. */
	genres?: TopGenre[];
	habits: Habits | undefined;
}

/** The answers a style can be read from, as the page has them right now. */
export interface StyleAnswers {
	summary: Query<Summary>;
	artists: Query<TopArtist[]>;
	hourly: Query<Buckets>;
	genres: Query<TopGenre[]>;
	habits: Query<Habits>;
}

/** What the answers say, as far as it is from the time of the summary. */
export function styleInput({ summary, artists, hourly, genres, habits }: StyleAnswers): StyleInput {
	const list = dataBeside(genres, summary);
	return {
		summary: summary.data,
		top: dataBeside(artists, summary)?.[0],
		hourly: dataBeside(hourly, summary),
		genreCount: list?.length,
		genres: list,
		habits: dataBeside(habits, summary),
	};
}

/** What the style is made of: a source that works it out itself needs nothing else. What a source can't tell isn't missing. */
export const styleParts = ({ summary, artists, hourly, genres, habits }: StyleAnswers): Query<object>[] =>
	habits.supported ? [summary, habits] : [summary, artists, hourly, genres].filter((q) => q.supported);

/**
 * What keeps the answers from telling the style. The rules are passed over one by one, so with an answer
 * missing the next rule would win and name another style: not received is not the same as nothing there.
 * - `lost`: it failed, and there is no older one.
 * - `apart`: they are from different times, or from before and after an import.
 */
export function styleGaps(answers: StyleAnswers): { lost?: Query<object>; apart: boolean } {
	const { summary } = answers;
	const s = summary.data;
	const parts = styleParts(answers);
	const failed = (q: Query<object>) => q.status === "error" && q.data === undefined;
	if (!s) return { lost: failed(summary) ? summary : undefined, apart: false };
	// Too few plays or days are no style, whatever the other answers say.
	if (s.plays === 0 || tooLittle({ summary: s })) return { apart: false };
	const lost = parts.find(failed);
	if (lost) return { lost, apart: false };
	const there = parts.filter((q) => q.data !== undefined);
	return {
		apart:
			there.some((q) => dataBeside(q, summary) === undefined || !!q.superseded !== !!summary.superseded) ||
			// The service's own statistics come in several answers, too: this one lacks the number of songs.
			(!answers.habits.supported && !!s.service && isMonth(s) && s.uniqueTracks === undefined),
	};
}

/** About four weeks: what depends on the length of the period can be told. */
const isMonth = (s: Summary) => s.windowDays >= 28 && s.windowDays <= 31;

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

/** As shown: one decimal below ten. */
const oneDigit = (n: number) => (n < 9.95 ? Math.round(n * 10) / 10 : Math.round(n));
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

const partHours = (part: number, h24: boolean) => ({
	from: formatHour(DAY_PARTS[part], h24),
	to: formatHour((DAY_PARTS[part] + 6) % 24, h24),
});

/** How large the top genre can still get, of the plays with a known one: all artists not looked up yet could have it. */
function mostKnown({ share, known, tagged, pending }: NonNullable<StyleNumbers["genre"]>): number {
	return pending ? (share + pending) / (tagged + pending) : known;
}

/** Every genre with its share of the plays, whatever they are ranked by. Undefined when one has none. */
function partsOf(genres: TopGenre[] | undefined, plays: number): GenrePart[] | undefined {
	const parts = genres
		?.map((g) => ({ name: g.name, share: g.count === undefined ? (g.share ?? 0) : g.count / plays }))
		.sort((a, b) => b.share - a.share)
		.slice(0, GENRE_DOTS);
	return parts?.length && parts.every((g) => g.share > 0) ? parts : undefined;
}

/** The numbers from a source that only has totals. What depends on the length of the period needs about four weeks. */
function fromTotals({ summary: s, top, hourly, genreCount, genres }: StyleInput): StyleNumbers | undefined {
	if (!s || s.plays < STYLE_PLAYS || s.windowDays < STYLE_DAYS) return undefined;
	const month = isMonth(s);
	// The rule is about plays. Sorted by time, the list and the summary begin with another genre.
	const largest = partsOf(genres, s.plays);
	const counted = !!genres?.length && genres.every((x) => x.count !== undefined);
	const g = counted && largest ? { ...largest[0], playShare: undefined, tagged: undefined } : s.topGenre;
	const share = g && (g.playShare ?? g.share);
	const tagged = g?.tagged ?? 1;
	return {
		// Hours from only a part of the period say nothing about all of it, and a shifted one names the wrong part of the day.
		hours: hourly && !hourly.partial && !hourly.approx ? hourly.counts : [],
		top: top?.count !== undefined ? { name: top.name, share: top.count / s.plays } : undefined,
		perSong: month && s.uniqueTracks ? s.plays / s.uniqueTracks : undefined,
		genre:
			g && share && genreCount !== undefined && genreCount >= 8
				? { name: g.name, share, known: share / tagged, tagged, largest }
				: undefined,
	};
}

/**
 * Why there can't be a style yet, whatever the numbers are: the period has too few days, or too
 * few plays, that is all the data there is (`allTime`), or the data covers too little of it
 * (`part`). Null when there is enough.
 */
export function tooLittle(
	{ summary: s }: Pick<StyleInput, "summary"> & Partial<StyleInput>,
	allTime = false,
): "days" | "plays" | "data" | "part" | null {
	if (!s || s.plays === 0) return null;
	const days = s.windowDays < STYLE_DAYS;
	if (!days && s.knownDays !== undefined && s.knownDays < STYLE_DAYS) return "part";
	if (!days && s.plays >= STYLE_PLAYS) return null;
	return allTime ? "data" : days ? "days" : "plays";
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

/** Why there is no style, and what helps. Undefined without plays, or when nothing is known to be missing. */
export function noStyle(input: StyleInput, win: PeriodWindow, source: string): string | undefined {
	const reason = tooLittle(input, win.id === "all-time");
	// The days counted end with the data. Those of the period itself may well be enough.
	switch (reason === "days" && windowDays(win) >= STYLE_DAYS ? "part" : reason) {
		case "days":
			return t("This period is too short for your listening style. It takes at least 7 days and 20 plays.");
		case "plays":
			return t("This period has too few plays for your listening style. It takes at least 20.");
		case "data":
			return t("There isn't enough data yet for your listening style. It takes at least 7 days and 20 plays.");
		case "part": {
			const n = input.summary?.knownDays ?? input.summary?.windowDays ?? 0;
			const covered = tn(
				n,
				"Your data covers only one day of this period.",
				"Your data covers only {n} days of this period.",
				num(n),
			);
			return `${covered} ${t("Your listening style takes at least 7 days and 20 plays.")}`;
		}
	}
	const cut = hoursCut(input, win.end);
	if (cut) {
		const why = t(
			"Your listening style needs the hours of all your plays. From {source}, only the newest {n} of this period are loaded.",
			{ source, n: num(cut.plays) },
		);
		// The longest period that would do. None does when seven days are already too many.
		const way =
			cut.days >= STYLE_DAYS
				? t("Pick a shorter period above, {n} days at most.", { n: num(cut.days) })
				: t("They cover less than the 7 days it takes.");
		return `${why} ${way}`;
	}
	if (input.summary && input.hourly?.approx)
		return t(
			"Your listening style needs the exact hours of your plays. For this many, {source} only gives rough ones. Pick a shorter period above.",
			{ source },
		);
	return undefined;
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

	type Rule = Pick<Persona, "name" | "line" | "why" | "proof" | "figure"> & { axis: AxisId; fact?: [string, string] };
	const rules: { past: number; rule: Rule }[] = [];
	const axes: Omit<Axis, "decides">[] = [];

	const { top, genre, perSong, newShare } = n;
	const topShare = percent(top?.share ?? 0) / 100;
	const span = n.measured && spanText(n.measured.start, n.measured.end - 1);
	// Plays without a known genre say nothing: with half of them unknown there is no type.
	const hops = !!genre && genre.tagged >= 0.5 && (genre.of ?? 8) >= 8 && mostKnown(genre) <= HOPS;
	if (top || hops) {
		const at = hops
			? place(genre.known, [
					[HOPS, 0.75],
					[0, 1],
				])
			: place(topShare, [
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
		if (top && !hops && topShare >= LOYAL)
			rules.push({
				past: 0.25 - at,
				rule: {
					axis: "artists",
					name: t("The Loyalist"),
					line: t("{name} is your constant.", { name: top.name }),
					why: t("One artist has at least 20% of your plays."),
					proof:
						top.days && top.musicDays && top.musicDays > 1
							? t("{name} played on {a} of {b} days with music.", {
									name: top.name,
									a: num(top.days),
									b: num(top.musicDays),
								})
							: t("One artist has at least 20% of your plays."),
					fact: [top.name, t("{p}% of plays", { p: percent(top.share) })],
					figure: { kind: "loyal", part: percent(top.share) },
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
					figure: genre.largest && {
						kind: "hopper",
						genres: genre.largest,
						all: genre.of !== undefined && genre.of <= genre.largest.length,
					},
				},
			});
	}
	if (perSong !== undefined) {
		const shown = oneDigit(perSong);
		const times = shown.toLocaleString(LOCALE);
		const different = percent(1 / perSong);
		const at = place(different > 50 ? 100 / different : shown, [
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
			value: tn(shown, "{n} play per song in 4 weeks", "{n} plays per song in 4 weeks", times),
		});
		if (shown >= REPEATS)
			rules.push({
				past: 0.25 - at,
				rule: {
					axis: "songs",
					name: t("The Repeater"),
					line: t("When a song is right, it stays."),
					why: t("In 4 weeks, each song plays at least 4 times on average."),
					proof: span
						? t("In 4 weeks ({span}), each song played {n} times on average.", { n: times, span })
						: t("In 4 weeks, each song played {n} times on average.", { n: times }),
					fact: [t("Plays per song in 4 weeks"), times],
					figure: { kind: "repeat", times: shown },
				},
			});
		else if (different >= VARIES * 100)
			rules.push({
				past: at - 0.75,
				rule: {
					axis: "songs",
					name: t("The Collector"),
					line: t("Rarely the same song twice."),
					why: t("In 4 weeks, at least 70 of 100 plays are different songs."),
					proof: span
						? t("In 4 weeks ({span}), {n} of 100 plays are different songs.", { n: different, span })
						: t("In 4 weeks, {n} of 100 plays are different songs.", { n: different }),
					fact: [t("Different songs"), t("{n} of 100 plays", { n: different })],
					figure: { kind: "collect", different },
				},
			});
	}
	if (newShare !== undefined) {
		const p = percent(newShare);
		const at = place(p / 100, [
			[0, 0],
			[NEW, 0.75],
			[0.6, 1],
		]);
		axes.push({
			id: "new",
			from: t("familiar"),
			to: t("new"),
			at,
			value: t("{p}% new artists in 4 weeks", { p }),
		});
		if (p / 100 >= NEW)
			rules.push({
				past: at - 0.75,
				rule: {
					axis: "new",
					name: t("The Explorer"),
					line: t("Always somewhere new."),
					why: t("In 4 weeks, at least 30% of your artists are new to you."),
					proof: span
						? t("In 4 weeks ({span}), {p}% of your artists were new to you.", { p, span })
						: t("In 4 weeks, {p}% of your artists were new to you.", { p }),
					fact: [t("New artists in 4 weeks"), t("{n}%", { n: p })],
					figure: { kind: "explore", fresh: p },
				},
			});
	}
	const total = n.hours.reduce((a, b) => a + b, 0);
	if (total) {
		// Not the average hour: of someone who listens at night and at noon that is an evening without music.
		const best = dayPart(n.hours);
		axes.push({
			id: "time",
			from: t("early"),
			to: t("late"),
			// The middle of that part. The day begins at 5 am here, so music after midnight counts as late.
			at: best ? (best.part + 0.5) / DAY_PARTS.length : 0.5,
			value: best
				? t("{p}% of plays between {from} and {to}", { p: percent(best.share), ...partHours(best.part, h24) })
				: t("No time of day stands out"),
		});
	}

	const best = rules.sort((a, b) => b.past - a.past)[0]?.rule ?? (total ? hoursRule(n.hours, h24) : null);
	if (!best) return null;
	const { axis, fact, ...persona } = best;
	const days = n.measured && daysFromTo(n.measured);
	const overFourWeeks = axis === "songs" || axis === "new";
	const facts: [string, string][] = [[t("Plays"), num(summary.plays)]];
	if (fact) facts.push(fact);
	const peak = busiestHour(hourly);
	if (peak >= 0) facts.push([t("Busiest hour"), formatHour(peak, h24)]);
	if (!fact && input.top) facts.push([t("Top artist"), input.top.name]);
	return {
		...persona,
		why: days && overFourWeeks ? `${persona.why} ${t("Measured from {from} to {to}.", days)}` : persona.why,
		measured: days && !overFourWeeks ? t("The 4-week values are measured from {from} to {to}.", days) : undefined,
		facts,
		axes: axes.map((a) => ({ ...a, decides: a.id === axis })),
	};
}

/** A type from the time of day. "Most" is only said of more than half. */
function hoursRule(hours: number[], h24: boolean) {
	const best = dayPart(hours);
	const figure: Figure = {
		kind: "hours",
		counts: hours,
		from: best ? DAY_PARTS[best.part] : undefined,
		labels: [0, 6, 12, 18].map((h) => formatHour(h, h24)),
	};
	if (!best) {
		const none = t("No time of day stands out.");
		return {
			axis: "time" as const,
			name: t("No Fixed Hours"),
			line: none,
			why: t("From the hours of your plays."),
			proof: none,
			figure,
		};
	}
	const span = partHours(best.part, h24);
	const line =
		percent(best.share) > 50
			? t("Most of your plays start between {from} and {to}.", span)
			: t("Between {from} and {to} you listen more than in any other part of the day.", span);
	const names = [t("The Early Riser"), t("The Daytime Listener"), t("The Evening Listener"), t("The Night Owl")];
	return {
		axis: "time" as const,
		name: names[best.part],
		line,
		why: t("One of four parts of the day has at least 35% of your plays."),
		proof: line,
		figure,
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
	/** The days it was compared with. While a period runs they end at this time of day. */
	span: TimeSpan;
	/** They are yesterday. */
	yesterday?: boolean;
}

const date = (d: Date, year = false) => longDate(d, { year: year ? "always" : "never" });

function clock(minute: number, h24: boolean): string {
	return formatClock(new Date(2024, 0, 1, Math.floor(minute / 60) % 24, minute % 60), h24);
}

/** "April 18" and "May 15, 2024": the first and the last day, with one year if it is the same. */
function daysFromTo({ start, end }: TimeSpan): { from: string; to: string } {
	const [a, b] = [new Date(start), new Date(end - 1)];
	return { from: solid(date(a, a.getFullYear() !== b.getFullYear())), to: solid(date(b, true)) };
}

/** The days compared with: "in October 2026", "from Nov 1 to 10, 2026, up to 11:00 am", "yesterday up to 11:00 am". */
export function comparedWhen({ span, yesterday }: Pick<TopChange, "span" | "yesterday">, h24: boolean): string {
	const [first, last] = [new Date(span.start), new Date(span.end - 1)];
	if (!endsMidDay(span)) return periodWhen(freePeriod(span.start, span.end - 1));
	const time = formatClock(last, h24);
	if (yesterday) return t("yesterday up to {time}", { time });
	const days = dateRange(first, last);
	const when =
		first.toDateString() === last.toDateString() ? t("on {date}", { date: days }) : t("from {days}", { days });
	return t("{when}, up to {time}", { when, time });
}

const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase(LOCALE) + text.slice(1);

/** From this percentage on "half" would be too little said. */
const MORE_THAN_HALF = 55;

const artistPage = (name: string) => `#/artist?name=${encodeURIComponent(name)}`;

/** The most striking thing the period has to say that no tile says, or null. */
export function statement(
	h: Habits | undefined,
	change: TopChange | undefined,
	plays: number,
	h24 = false,
	now = Date.now(),
): Statement | null {
	const found: { weight: number; s: Statement }[] = [];
	const { half, song, starts, comeback } = h ?? {};
	if (song) {
		const on = new Date(`${song.day}T00:00`);
		const day = date(on, h?.years || on.getFullYear() !== new Date(now).getFullYear());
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
					{
						label: comeback.open ? t("Plays since then") : t("Plays in the 4 weeks after"),
						value: num(comeback.plays),
					},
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
		const p = percent(sum / half.plays);
		const n = num(half.artists.length);
		found.push({
			weight: 0.75 - half.artists.length * 0.04,
			s: {
				id: "half",
				text:
					p < MORE_THAN_HALF
						? t("Half your plays come from just {n} artists.", { n })
						: t("{p}% of your plays come from just {n} artists.", { p, n }),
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
		const when = comparedWhen(change, h24);
		found.push({
			weight: before === 1 ? 0.3 : unheard ? 0.7 : 0.6,
			s: {
				id: "top",
				text:
					before === 1
						? t("Number 1 again, as it was {when}.", { when })
						: unheard
							? t("Straight to number 1, without a single play {when}.", { when })
							: t("New at number 1. Before that it was {name} ({when}).", { name: other, when }),
				rows: [
					{ label: t("This period"), value: t("Number {n}", { n: 1 }), on: true },
					{
						label: upperFirst(when),
						value: before ? t("Number {n}", { n: num(before) }) : unheard ? t("no plays") : t("not in the top 200"),
					},
				],
				link: { href: "#/artists", label: t("All artists") },
			},
		});
	}
	return found.sort((a, b) => b.weight - a.weight)[0]?.s ?? null;
}
