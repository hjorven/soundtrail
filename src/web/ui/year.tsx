/**
 * "Your year": the year told as a short story, one fact per slide.
 *
 * Decisions:
 * - Not "Wrapped" (Spotify's word, brand book 07). The page is "Your year",
 *   the idea is the product name made literal: your year as a trail.
 * - No auto-advance. People read at their own pace and a moving deck can't be
 *   paused by everyone (WCAG 2.2.2). Tap right or left, swipe, arrow keys, or the
 *   Back and Next buttons; the segments on top jump to any slide.
 * - A swipe moves the slide with the finger. What comes next arrives from the side it was
 *   asked from, so Back feels like going back.
 * - A year of a few plays has no artist of the year: until spring it is told as a beginning.
 * - Each slide has one movement that says something (a number rolls, bars
 *   rise, the trail draws itself). With motion off, every slide shows its
 *   end state. The slides are the showpiece of this page; nothing else moves.
 * - A slide only exists when the source has its data: no genres slide for
 *   Last.fm, no listening time for ListenBrainz. A made-up zero is wrong.
 * - The slides are solid colour fields (Night, Panel, a data tone, Mint for
 *   the last one), like the share cards. No gradients.
 */

import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { formatShare, genreTitle } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { useQuery } from "../../app/query/useQuery";
import { useApp } from "../../app/state";
import { longDate, solid, weekdayName } from "../../shared/i18n/dates";
import { t, tn } from "../../shared/i18n/i18n";
import { distinctDemoArt } from "../../shared/providers/demo/demo-art";
import type { Habits } from "../../shared/providers/local/habits";
import { isJoined } from "../../shared/providers/local/listens";
import { ANY_WINDOW_SOURCES, dateKey, monthWindow, type PeriodWindow } from "../../shared/providers/periods";
import type { Buckets, DayCount, Summary, TopArtist, TopGenre, TopTrack, YearNews } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { focusHeading } from "./a11y";
import { Choice, NoteSlot, SrOnly, useNoteSlot, useUpdateNote } from "./components/basics";
import { Art } from "./components/cards";
import { duration, formatClock, formatHour, num, shortDuration } from "./components/format";
import { LookupNote, useLookupGap } from "./components/genre-lookup";
import { Icon } from "./components/icons";
import {
	dataBeside,
	errorText,
	fitOf,
	genreTones,
	itemKey,
	type Query,
	sourceInSentence,
	toneOf,
	tonesFor,
	useDaily,
	useMonthly,
	useReportBusy,
	useStat,
} from "./data";
import { haptic, layoutPlace, Roll, useMotion } from "./fx/motion";
import { navigate, setParams, useRoute } from "./route";
import { tabBarHeight } from "./shell/scroll";
import { useShownKey } from "./views/shared";
import { MIN_FOR_WINNER } from "./winner";
import {
	beganAt,
	biggestDays,
	countedFrom,
	daysIn,
	daysSince,
	firstMonth,
	justBegun,
	leadsAlone,
	openingYear,
	yearDays,
	yearHour,
	yearMonths,
	yearsWithPlays,
} from "./year-core";
import { StyleLanes } from "./year-lanes";
import { MIN_STYLES, styleSentence, yearStyles } from "./year-style";
import { biggestMonth, MONTHS_LONG, YearTrail } from "./year-trail";
import { useRunningWindow, useYearWindow } from "./year-window";

const playsText = (n: number) => tn(n, "1 play", "{n} plays", num(n));

/** Big names step down in size as they get longer, so a long title keeps the slide's height. */
const nameSize = (name: string) => (name.length > 48 ? " is-long" : name.length > 22 ? " is-mid" : "");

/** The visible part of the page: the main panel where it scrolls, else the window above the tab bar. */
function viewportOf(main: HTMLElement | null) {
	const scrolls =
		main !== null && /auto|scroll/.test(getComputedStyle(main).overflowY) && main.clientHeight < innerHeight;
	if (scrolls && main) {
		const r = main.getBoundingClientRect();
		return { top: r.top, bottom: r.top + main.clientHeight, scroll: main.scrollTop, el: main as HTMLElement | Window };
	}
	return { top: 0, bottom: innerHeight - tabBarHeight(), scroll: window.scrollY, el: window as HTMLElement | Window };
}

/**
 * Can be shown for this very request: data kept on screen from another year doesn't count. What an
 * import has overtaken stays up, marked, until it is counted again; without it the story would jump to the start.
 */
const shown = (q: Query<unknown>) => fitOf([q]) !== "waiting" || (!!q.superseded && q.data !== undefined && !q.old);

/**
 * Lowest slide height before the story may run past the screen; the slides scale their art down to
 * it. For a font size of 16 px: a larger one in the browser needs more room for the same words.
 */
const MIN_STAGE = 340;
const MAX_STAGE = 760;
/**
 * On a phone held sideways the heading and a slide don't fit together. There the story fills
 * the screen on its own, and the page scrolls to it with the first step.
 */
const FLAT_SCREEN = 480;
const MIN_FLAT_STAGE = 200;
/** Air left above and below a slide that needs more than the stage's height. */
const STAGE_AIR = 12;

/** The browser's font size against the usual 16 px. */
const fontScale = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

/** When a rolling number starts, after the slide's own delay: once it has faded in far enough to be seen. */
const ROLL_AFTER = 260;

/** Up to this many years as chips; a longer history gets a menu that stays one line on a phone. */
const MAX_YEAR_CHIPS = 4;

interface Slide {
	id: string;
	label: string;
	tone: "night" | "panel" | "mint" | "data";
	data?: Tone;
	/** The slide in a sentence or two, for screen readers: they hear it when the slide comes up. */
	say: string;
	body: React.ReactNode;
}

/** "28. Dezember", never broken between the two. */
const dayMonth = (ms: number) => solid(longDate(ms, { year: "never" }));
/** The end of a sentence: German "3 Std." already has its full stop. */
const stop = (text: string) => (text.endsWith(".") ? text : `${text}.`);
const dateOf = (day: string) => new Date(`${day}T00:00`);

/** There are plays, all of them from private sessions that are left out. */
const onlyPrivate = (s?: Summary) => s?.plays === 0 && !!s.privatePlays;

/** Whether every entry has a listening time, so a list ranked by time can show what it is ranked by. */
const allTimed = (list: { durationMs?: number }[]) => list.every((x) => x.durationMs !== undefined);

/** Only the discovery and the first play; a year is asked for once, not with every refresh. */
function useYearNews(win: PeriodWindow, off: boolean): Query<YearNews> {
	const { provider, source, providerId } = useApp();
	const fn = off ? undefined : provider.yearNews;
	const q = useQuery<YearNews>(
		fn ? `web:${source}:yearNews:${win.start}` : null,
		(signal) => (fn ? fn.call(provider, { window: win, signal }) : Promise.reject()),
		{ persist: providerId !== "local" && providerId !== "demo" },
	);
	return { ...q, supported: !!fn };
}

/** What the listening style is read from, for every month of the year that has begun. Only where the plays are kept. */
function useYearHabits(year: number, win: PeriodWindow, off: boolean): Query<(Habits | undefined)[]> {
	const { provider, source, rank } = useApp();
	const fn = off ? undefined : provider.habits;
	const q = useQuery<(Habits | undefined)[]>(
		fn ? `web:${source}:yearHabits:${win.start}:${dateKey(win.end - 1)}:${rank}` : null,
		async (signal) => {
			const months: (Habits | undefined)[] = [];
			for (let m = 0; m < 12 && !signal.aborted; m++) {
				const window = monthWindow(year, m);
				months.push(
					window.start < window.end ? await fn?.call(provider, { window, rank, limit: 1, signal }) : undefined,
				);
			}
			return months;
		},
		{ persist: false },
	);
	return { ...q, supported: !!fn };
}

/** This year against the one before, on the same scale. */
function AgainstLastYear({ year, now, before }: { year: number; now: number; before: number }) {
	const most = Math.max(now, before, 1);
	return (
		<div className="st-versus st-in" style={{ "--i": 2 } as CSSProperties} aria-hidden="true">
			{[
				{ y: year - 1, ms: before },
				{ y: year, ms: now },
			].map(({ y, ms }, n) => (
				<div key={y} className={n ? "st-vs is-now" : "st-vs"} style={{ "--i": n + 2 } as CSSProperties}>
					<span>{y}</span>
					<span className="st-vs-track">
						<span className="st-vs-bar" style={{ width: `${Math.max(1, (ms / most) * 100)}%` }} />
					</span>
					<span className="st-vs-value">{duration(ms)}</span>
				</div>
			))}
		</div>
	);
}

/** Sideways travel (px) before a touch counts as a swipe and not as a tap or a scroll. */
const SWIPE_START = 10;
/** Released after this share of the width, or this fast (px per ms), it turns the page. */
const SWIPE_FAR = 0.22;
const SWIPE_FAST = 0.3;
/** Matches st-leave in year.css. */
const LEAVE_MS = 300;

/**
 * A number that rolls once it can be seen: it stands at zeros while its line fades in. Each
 * number stays with its unit, so "58 days 21 hr" can break between the two on a narrow phone.
 */
function LateRoll({ text, i }: { text: string; i: number }) {
	const motion = useMotion();
	const [started, setStarted] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setStarted(true), i * 110 + 80 + ROLL_AFTER);
		return () => clearTimeout(timer);
	}, [i]);
	const parts = text.match(/\d\S*(?:\s+[^\s\d]+)*/g) ?? [text];
	return (
		<>
			<SrOnly>{text}</SrOnly>
			<span className="st-roll" aria-hidden="true">
				{parts.map((part, n) => (
					<Roll key={`${n}${part}`} text={motion && !started ? part.replace(/\d/g, "0") : part} />
				))}
			</span>
		</>
	);
}

/** "Updating" beside the heading, as on the other pages. */
const Updating = ({ on }: { on: boolean }) => useUpdateNote({ refreshing: on, error: undefined }).note;

/* ---------------- the page ---------------- */

const toneVars = (s: Slide): Record<string, string | number> =>
	s.data ? { "--st-bg": s.data.bg, "--st-ink": s.data.ink } : {};

export function YearView() {
	const { provider, providerId, source, rank } = useApp();
	const { params } = useRoute();
	const [h24] = useSetting("use24HourTime");
	const motion = useMotion();
	const thisYear = new Date().getFullYear();
	const supported = provider.periods.includes("this-year");

	// Which years there are. Only sources that answer for any span can show an earlier one. History
	// kept in this browser is read day by day, so exactly the years with plays are offered; Last.fm
	// has every year since the account began.
	const pastOk = ANY_WINDOW_SOURCES.includes(providerId);
	const ownHistory = providerId === "local" || providerId === "demo";
	// ListenBrainz shows no earlier year, but its all time tells on which day the plays begin.
	const fromAllTime = providerId === "listenbrainz";
	const allTimeWin = useRunningWindow("all-time");
	const allTime = useStat<Summary>("summary", { window: allTimeWin, off: !pastOk && !fromAllTime });
	const lastWin = useYearWindow(thisYear - 1);
	const lastSummary = useStat<Summary>("summary", { window: lastWin, off: !pastOk || ownHistory });
	const firstPlayAt = pastOk ? allTime.data?.firstPlayAt : undefined;
	const begunAt = fromAllTime ? allTime.data && beganAt(allTime.data) : firstPlayAt;
	const firstYear = firstPlayAt === undefined ? thisYear : new Date(firstPlayAt).getFullYear();
	const beginAsked = allTime.data !== undefined || allTime.status === "error";
	const history = useDaily<DayCount[]>(daysSince(firstYear), { off: !ownHistory || !beginAsked });

	// Year and slide are in the address (#/year?year=2025&slide=genres): Back and a reload return to them.
	const picked = params.has("year") ? Number(params.get("year")) : null;
	const lastHas = (lastSummary.data?.plays ?? 0) > 0;
	const years = useMemo(() => {
		if (ownHistory) return yearsWithPlays(history.data ?? []);
		const first = Math.min(firstYear, lastHas ? thisYear - 1 : thisYear);
		return Array.from({ length: thisYear - first + 1 }, (_, n) => thisYear - n);
	}, [ownHistory, history.data, firstYear, lastHas, thisYear]);

	// Once known, the years (and below the slides) stay up while a refresh runs in the background.
	const yearsAnswered = (!pastOk || shown(allTime)) && shown(ownHistory ? history : lastSummary);
	const [yearsFor, setYearsFor] = useState("");
	const yearsKnown = yearsFor === source || yearsAnswered;
	useEffect(() => {
		if (yearsAnswered) setYearsFor(source);
	}, [yearsAnswered, source]);

	const opening = ownHistory || lastHas ? openingYear(years) : thisYear;
	const year = picked !== null && years.includes(picked) ? picked : opening;
	const current = year === thisYear;
	const win = useYearWindow(year);
	const allPrivate = onlyPrivate(allTime.data);
	const off = !yearsKnown;
	const summary = useStat<Summary>("summary", { window: win, off });
	const artists = useStat<TopArtist[]>("topArtists", { window: win, limit: 5, off });
	const tracks = useStat<TopTrack[]>("topTracks", { window: win, limit: 5, off });
	const genres = useStat<TopGenre[]>("topGenres", { window: win, limit: 5, off });
	const lookupGap = useLookupGap();
	const artistsByTime = useShownKey(artists, rank) === "minutes" && allTimed(artists.data ?? []);
	const tracksByTime = useShownKey(tracks, rank) === "minutes" && allTimed(tracks.data ?? []);
	const hourly = useStat<Buckets>("hourly", { window: win, off });
	const yearDaily = useDaily<DayCount[]>(current ? daysSince(year) : daysIn(year), {
		end: current ? undefined : win.end,
		off: off || ownHistory,
	});
	const daily = ownHistory ? history : yearDaily;
	// Too early for a review: the year's first song instead of an artist of the year.
	const begun = justBegun(year, summary.data?.plays ?? 0);
	// History kept here answers at once; an account is only asked when the answer is shown.
	const news = useYearNews(win, off || (!ownHistory && !begun));
	const habits = useYearHabits(year, win, off || begun);
	const found = news.data?.discovery;
	// The top list of the moment it was first heard is the artist, with the picture the other lists show.
	const foundWin = useMemo<PeriodWindow>(
		() => ({ id: "today", start: found?.firstPlayAt ?? 0, end: (found?.firstPlayAt ?? 0) + 1 }),
		[found?.firstPlayAt],
	);
	const foundArt = useStat<TopArtist[]>("topArtists", { window: foundWin, limit: 3, off: !found });
	// Exact months, from sources that can only hand over a part of the days.
	const monthly = useMonthly(win, { off });

	const coarse = useMemo(() => matchMedia("(pointer: coarse)").matches, []);
	const [stageH, setStageH] = useState<number>();
	// Set when a slide needs more than that, as with a very large font on a phone.
	const [taller, setTaller] = useState(0);
	const height = stageH === undefined ? undefined : Math.max(stageH, taller);
	const [run, setRun] = useState(0);
	// Counts the steps taken, to tell them from slides that come from the address.
	const [steps, step] = useReducer((n: number) => n + 1, 0);
	const stage = useRef<HTMLElement>(null);
	const story = useRef<HTMLElement>(null);
	const nav = useRef<HTMLDivElement>(null);
	// The slide on its way out, and which way things move: 1 is on, -1 is back.
	const [leaving, setLeaving] = useState<{ key: string; id: string; dir: 1 | -1; dx: number } | null>(null);
	const [dir, setDir] = useState<1 | -1 | 0>(0);
	useEffect(() => {
		if (!leaving) return;
		const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
		return () => clearTimeout(timer);
	}, [leaving]);
	const layer = useRef<HTMLDivElement>(null);
	const touch = useRef<{
		id: number;
		x: number;
		y: number;
		dx: number;
		on: boolean;
		since: number;
		last: number;
		/** The latest movement went back towards where the touch began. */
		undo: boolean;
	} | null>(null);
	const swiped = useRef(false);

	// Wait for every query, so slides don't appear (and shift the index) one by one, and never
	// show another year's data under this year's number.
	const lists = [summary, artists, tracks, genres, hourly];
	const yearKey = `${source}:${year}`;
	const allAnswered = yearsKnown && [...lists, allTime, daily, monthly, news, habits].every(shown);
	const [readyFor, setReadyFor] = useState("");
	const ready = readyFor === yearKey || allAnswered;
	const loading = !ready;
	useEffect(() => {
		if (allAnswered) setReadyFor(yearKey);
	}, [allAnswered, yearKey]);
	// A share of the year only while the artists were counted up to the same time as the year.
	const sameTime = dataBeside(artists, summary) !== undefined && !!artists.superseded === !!summary.superseded;

	// After an import or a deletion the numbers on screen are the old ones until the new ones are counted.
	// Accounts and genres that come in refresh without a word.
	const updating = ready && [...lists, daily, monthly, news, habits, allTime].some((q) => q.superseded && q.refreshing);
	useReportBusy(updating);
	const [noteSlot, noteSlotEl] = useNoteSlot();

	const failed = [...lists, daily, monthly, news, habits, allTime, lastSummary].filter(
		(q) => q.supported && q.status === "error" && q.data === undefined,
	);
	const broken = ready && failed.includes(summary);
	const retry = () => {
		for (const q of failed) q.retry();
		// The button goes away with the message, so the focus moves on to the heading.
		requestAnimationFrame(() => focusHeading());
	};

	const slides = useMemo<Slide[]>(() => {
		const s = ready ? summary.data : undefined;
		const noPlays = s?.plays === 0;
		const out: Slide[] = [];
		// The current year isn't over until 31 December, so it is "so far" all year.
		const soFar = current;
		const early = !!s && begun;
		const hidden = allPrivate || onlyPrivate(s);
		const lead = s
			? noPlays
				? hidden
					? allPrivate
						? t("All plays in this account are from private sessions, and those are left out.")
						: t("All plays in this period are from private sessions, and those are left out.")
					: soFar
						? t("No plays in {year} yet.", { year })
						: t("No plays in {year}.", { year })
				: early
					? t("Your {year} has begun: {plays} so far.", { year, plays: playsText(s.plays) })
					: soFar
						? t("{plays} so far. Here's where they took you.", { plays: playsText(s.plays) })
						: t("{plays}. Here's where they took you.", { plays: playsText(s.plays) })
			: t("Gathering your plays…");
		out.push({
			id: "intro",
			label: t("Start"),
			tone: "night",
			say: `${yearsKnown ? `${year}. ` : ""}${lead}`,
			body: (
				<div className="st-intro">
					<svg className="st-mark" viewBox="9 5 34 40" aria-hidden="true">
						<g transform="translate(2 0)">
							{[
								[34, 12.5],
								[27.4, 12.5],
								[20.8, 12.54],
								[15.87, 16.42],
								[17.09, 22.56],
							].map(([x, y], i) => (
								<circle
									key={`${x}${y}`}
									cx={x}
									cy={y}
									r={2.2}
									className="st-dot"
									style={{ "--i": i } as CSSProperties}
								/>
							))}
							<path d="M21.5 24.5h5a6 6 0 0 1 0 12H17" pathLength={1} className="st-solid" />
							<circle cx="15" cy="36.5" r="5" className="st-ring" />
						</g>
					</svg>
					<p className="st-kicker st-in" style={{ "--i": 2 } as CSSProperties}>
						{t("Your year, traced")}
					</p>
					<h2 className="st-huge st-in" style={{ "--i": 3 } as CSSProperties}>
						{yearsKnown ? year : "\u00a0"}
					</h2>
					<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
						{lead}
					</p>
					{noPlays && providerId === "local" && (
						<a
							className="btn st-in"
							style={{ "--i": 5 } as CSSProperties}
							href={hidden ? "#/settings?show=private" : "#/sources"}
						>
							{hidden ? t("Count private sessions") : t("Import your Spotify export")}
						</a>
					)}
				</div>
			),
		});
		if (!ready || !s || s.plays === 0) return out;

		if (early) {
			const song = news.data?.firstPlay;
			if (song) {
				const when = `${dayMonth(song.playedAt)}, ${formatClock(song.playedAt, h24)}`;
				out.push({
					id: "first",
					label: t("First song"),
					tone: "panel",
					say: `${song.name}, ${song.artistName}. ${when}.`,
					body: (
						<div className="st-center">
							<p className="st-kicker st-in">{t("The first song of your {year}", { year })}</p>
							<span className="st-cover st-pop" style={{ "--i": 1 } as CSSProperties}>
								<Art src={song.image} name={song.name} />
							</span>
							<h2 className={`st-name st-in${nameSize(song.name)}`} style={{ "--i": 3 } as CSSProperties}>
								{song.name}
							</h2>
							<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
								{song.artistName}
							</p>
							<p className="st-small st-in" style={{ "--i": 5 } as CSSProperties}>
								{when}
							</p>
						</div>
					),
				});
			}
			const past = years.includes(year - 1);
			const wait = t("Your year grows with every play. Come back in a few weeks for the first look back.");
			out.push({
				id: "soon",
				label: t("What's next"),
				tone: "mint",
				say: wait,
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("To be continued")}</p>
						<h2 className="st-huge st-in" style={{ "--i": 1 } as CSSProperties}>
							{year}
						</h2>
						<p className="st-lead st-in" style={{ "--i": 2 } as CSSProperties}>
							{wait}
						</p>
						{past && (
							<div className="st-actions st-in" style={{ "--i": 3 } as CSSProperties}>
								<button
									type="button"
									className="btn is-night"
									onClick={() => {
										setParams({ year: String(year - 1), slide: null });
										step();
									}}
								>
									{t("Look back at {year}", { year: year - 1 })}
								</button>
							</div>
						)}
					</div>
				),
			});
			return out;
		}

		const big = s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays);
		const days = s.durationMs !== undefined ? s.durationMs / 86_400_000 : 0;
		const from =
			s.uniqueArtists === undefined
				? ""
				: tn(s.uniqueArtists, " From 1 artist.", " From {n} artists.", num(s.uniqueArtists));
		const before = s.previousDurationMs;
		let sum: string;
		let versus = "";
		if (s.durationMs === undefined)
			sum =
				(current
					? tn(s.plays, "time this year.", "times this year.")
					: tn(s.plays, "time that year.", "times that year.")) + from;
		else if (before) {
			// Up to the same day where this year isn't over, or the data ends earlier.
			const until = s.dataUntil ?? (current ? (s.lastEntryAt ?? (summary.span?.end ?? Date.now()) - 1) : undefined);
			const last = { year: year - 1, date: until === undefined ? "" : dayMonth(until) };
			const diff = s.durationMs - before;
			// Under an hour, or one percent, is no difference anyone would hear.
			if (Math.abs(diff) < Math.max(3_600_000, before / 100))
				versus = last.date ? t("About as much as in {year} by {date}.", last) : t("About as much as in {year}.", last);
			else {
				const vars = { ...last, time: duration(Math.abs(diff)) };
				if (diff > 0)
					versus = last.date
						? t("{time} more than in {year} by {date}.", vars)
						: t("{time} more than in {year}.", vars);
				else
					versus = last.date
						? t("{time} less than in {year} by {date}.", vars)
						: t("{time} less than in {year}.", vars);
			}
			sum = t("{plays} in all.", { plays: playsText(s.plays) }) + from;
		} else
			sum =
				(days >= 1
					? Math.floor(days) === 1
						? t("That's 1 full day of music, {plays}.", { plays: playsText(s.plays) })
						: t("That's {n} full days of music, {plays}.", {
								// Full days: 30 days 20 hours is 30 full days, not 31.
								n: num(Math.floor(days)),
								plays: playsText(s.plays),
							})
					: t("{plays} in all.", { plays: playsText(s.plays) })) + from;
		out.push({
			id: "time",
			label: s.durationMs !== undefined ? t("Listening time") : t("Plays"),
			tone: "panel",
			say: [s.durationMs === undefined ? big : stop(big), versus, sum].filter(Boolean).join(" "),
			body: (
				<div className="st-center">
					<p className="st-kicker st-in">
						{s.durationMs !== undefined ? t("You listened for") : t("You pressed play")}
					</p>
					<p className="st-number st-in" style={{ "--i": 1 } as CSSProperties}>
						<LateRoll text={big} i={1} />
					</p>
					{versus && s.durationMs !== undefined && before && (
						<>
							<AgainstLastYear year={year} now={s.durationMs} before={before} />
							<p className="st-lead is-wide st-in" style={{ "--i": 4 } as CSSProperties}>
								{versus}
							</p>
						</>
					)}
					<p className={`${versus ? "st-small" : "st-lead"} st-in`} style={{ "--i": 5 } as CSSProperties}>
						{sum}
					</p>
				</div>
			),
		});

		const top = artists.data?.[0];
		if (top) {
			const tone = toneOf(top.name);
			// What the list is ranked by: plays, or listening time.
			const [part, whole] = artistsByTime ? [top.durationMs, s.durationMs] : [top.count, s.plays];
			const share = sameTime && part !== undefined && whole ? Math.round((part / whole) * 100) : undefined;
			const much =
				(part === undefined ? t("Number one, all year") : artistsByTime ? duration(part) : playsText(part)) +
				(share !== undefined && share > 0
					? artistsByTime
						? t(", {p}% of your listening time", { p: share })
						: t(", {p}% of everything you played", { p: share })
					: "");
			out.push({
				id: "artist",
				label: t("Top artist"),
				tone: "data",
				data: tone,
				say: `${top.name}. ${stop(much)}`,
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("Your artist of the year")}</p>
						<span className="st-portrait st-pop" style={{ "--i": 1 } as CSSProperties}>
							<Art src={top.image} name={top.name} round tone={tone} />
						</span>
						<h2 className={`st-name st-in${nameSize(top.name)}`} style={{ "--i": 3 } as CSSProperties}>
							{top.name}
						</h2>
						<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
							{much}
						</p>
					</div>
				),
			});
		}

		const five = artists.data ?? [];
		if (five.length >= 3) {
			const tones = tonesFor(five.map((a) => a.name));
			const images = distinctDemoArt(five.map((a) => a.image));
			const amounts = five.map((a) => (artistsByTime ? a.durationMs : a.count));
			const most = Math.max(1, ...amounts.map((n) => n ?? 0));
			// Mint is the one on top, so two that share it have none.
			const alone = leadsAlone(amounts);
			const short = artistsByTime ? shortDuration : num;
			const long = artistsByTime ? duration : playsText;
			out.push({
				id: "artists",
				label: t("Top five"),
				tone: "night",
				say: five
					.map((a, i) => {
						const n = amounts[i];
						return stop(`${i + 1} ${a.name}${n === undefined ? "" : `, ${long(n)}`}`);
					})
					.join(" "),
				body: (
					<div className="st-list">
						<p className="st-kicker st-in">{t("The ones you kept coming back to")}</p>
						<ol
							style={
								{
									"--st-val": `calc(${Math.max(...amounts.map((n) => short(n ?? 0).length))}ch + 0.5ch)`,
								} as CSSProperties
							}
						>
							{five.map((a, i) => {
								const n = amounts[i];
								return (
									<li
										key={itemKey(a)}
										className={`st-row st-slide${i === 0 && alone ? " is-first" : ""}`}
										style={{ "--i": i + 1 } as CSSProperties}
									>
										<span className="st-rank">{i + 1}</span>
										<Art src={images[i]} name={a.name} round tone={tones[i]} />
										<span className="st-row-main">
											<span className="st-row-name">{a.name}</span>
											{n !== undefined && (
												<span className="st-row-bar" aria-hidden="true">
													<span
														className={i === 0 && alone ? "is-peak" : undefined}
														style={{ width: `${(n / most) * 100}%` }}
													/>
												</span>
											)}
										</span>
										{n !== undefined && (
											<span className="st-row-value">
												<span aria-hidden="true">{short(n)}</span>
												<SrOnly>{long(n)}</SrOnly>
											</span>
										)}
									</li>
								);
							})}
						</ol>
					</div>
				),
			});
		}

		// A discovery is someone who was played more than in passing.
		if (found && s.newArtists && found.count >= MIN_FOR_WINNER) {
			const tone = toneOf(found.name);
			const heard = tn(s.newArtists, "artist heard for the first time", "artists heard for the first time");
			const since = t("The one you played most: {plays} since {date}.", {
				plays: playsText(found.count),
				date: dayMonth(found.firstPlayAt),
			});
			out.push({
				id: "new",
				label: t("New in your year"),
				tone: "night",
				say: `${num(s.newArtists)} ${heard}. ${found.name}. ${since}`,
				body: (
					<div className="st-center st-new">
						<p className="st-kicker st-in">{t("New in your year")}</p>
						<p className="st-new-count st-in" style={{ "--i": 1 } as CSSProperties}>
							<strong>
								<LateRoll text={num(s.newArtists)} i={1} />
							</strong>{" "}
							{heard}
						</p>
						<span className="st-portrait st-pop" style={{ "--i": 3 } as CSSProperties}>
							<Art src={foundArt.data?.find((a) => a.name === found.name)?.image} name={found.name} round tone={tone} />
						</span>
						<h2 className={`st-name st-in${nameSize(found.name)}`} style={{ "--i": 4 } as CSSProperties}>
							{found.name}
						</h2>
						<p className="st-lead st-in" style={{ "--i": 5 } as CSSProperties}>
							{since}
						</p>
					</div>
				),
			});
		}

		const song = tracks.data?.[0];
		if (song) {
			const much =
				tracksByTime && song.durationMs !== undefined
					? duration(song.durationMs)
					: song.count === undefined
						? ""
						: playsText(song.count);
			out.push({
				id: "track",
				label: t("Top track"),
				tone: "panel",
				say: stop(`${song.name}, ${song.artistName}${much && `, ${much}`}`),
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("The song of your year")}</p>
						<span className="st-cover st-pop" style={{ "--i": 1 } as CSSProperties}>
							<Art src={song.image} name={song.name} />
						</span>
						<h2 className={`st-name st-in${nameSize(song.name)}`} style={{ "--i": 3 } as CSSProperties}>
							{song.name}
						</h2>
						<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
							{song.artistName}
							{much && ` · ${much}`}
						</p>
						{(tracks.data?.length ?? 0) > 1 && (
							<p className="st-small is-list st-in" style={{ "--i": 5 } as CSSProperties}>
								{/* Never broken after the colon, or a name too long for the line leaves it alone there. */}
								{t("Then:")}
								{"\u00a0"}
								{tracks.data
									?.slice(1, 4)
									.map((x) => x.name)
									.join(", ")}
							</p>
						)}
					</div>
				),
			});
		}

		const g = genres.data ?? [];
		if (g.length >= 2) {
			const tones = genreTones(g.map((x) => x.name));
			out.push({
				id: "genres",
				label: t("Genres"),
				tone: "night",
				say: `${g.map((x, i) => (x.share === undefined ? `${i + 1}. ${genreTitle(x.name)}` : `${genreTitle(x.name)} ${formatShare(x.share)}`)).join(", ")}.${lookupGap ? ` ${lookupGap}` : ""}`,
				body: (
					<div className="st-list">
						<p className="st-kicker st-in">{t("What it sounded like")}</p>
						<div className="st-genres">
							{g.map((x, i) => (
								<div key={x.name} className="st-genre" style={{ "--i": i + 1 } as CSSProperties}>
									<span className="st-genre-name">{genreTitle(x.name)}</span>
									<span className="st-genre-track">
										<span
											className="st-genre-bar"
											style={{
												// Without shares only the order is known: a tag with the rank, not a bar.
												width:
													x.share === undefined
														? "max-content"
														: `${Math.max(10, x.share * 100 * (100 / Math.max(1, (g[0].share ?? 0) * 100)))}%`,
												background: tones[i].bg,
												color: tones[i].ink,
											}}
										>
											{x.share === undefined ? i + 1 : formatShare(x.share)}
										</span>
									</span>
								</div>
							))}
						</div>
						<LookupNote />
					</div>
				),
			});
		}

		const counts = hourly.data?.counts;
		if (hourly.data && counts?.some((c) => c > 0)) {
			// -1: no hour stands out, so none is named.
			const { peak, percent } = yearHour(hourly.data);
			const hour = formatHour(peak, h24);
			const busiest = hourly.data.approx ? t("around {hour}", { hour }) : hour;
			const most = Math.max(1, ...counts);
			const inHour = [
				percent !== undefined && t("{n}% of your plays fell in that hour.", { n: percent }),
				hourly.data.approx && t("These hours are approximate and can be off by one hour."),
				hourly.data.partial && t("Based on your most recent plays only."),
			]
				.filter(Boolean)
				.join(" ");
			out.push({
				id: "rhythm",
				label: t("Your hours"),
				tone: "panel",
				say:
					peak >= 0
						? `${t("Your busiest hour")}: ${busiest}. ${inHour}`
						: `${t("No single hour stands out.")} ${inHour}`,
				body: (
					<div className="st-center">
						{/* The hour is the headline, not a type name: Home and the share card name the listener
						    type, which is another rule, and two type names for one year read as a contradiction. */}
						<p className="st-kicker st-in">{peak < 0 ? t("Your hours") : t("Your busiest hour")}</p>
						{peak >= 0 && (
							<h2 className="st-name st-in" style={{ "--i": 1 } as CSSProperties}>
								{busiest}
							</h2>
						)}
						<div className="st-hours" aria-hidden="true">
							{counts.map((c, i) => (
								<span
									key={i}
									className={`st-hour${i === peak ? " is-peak" : ""}`}
									style={{ height: `${Math.max(3, (c / most) * 100)}%`, "--i": i } as CSSProperties}
								/>
							))}
						</div>
						<p className="st-lead is-wide st-in" style={{ "--i": 6 } as CSSProperties}>
							{inHour}
						</p>
					</div>
				),
			});
		}

		// Where the data begins within this year, everything counts from that day on, and up to the day it ends.
		const dataEnd = s.dataUntil ?? s.lastEntryAt;
		const {
			days: dayList,
			months: fromDays,
			complete,
			from: loadedFrom,
		} = yearDays(daily.data ?? [], year, dataEnd, begunAt);
		const months = monthly.data ? yearMonths(monthly.data, year) : fromDays;
		const firstDay = countedFrom(months, loadedFrom);
		const since = firstDay && dayMonth(dateOf(firstDay).getTime());
		// The source didn't say when the data begins. Plays on 1 January or the year before settle it.
		const beginKnown =
			begunAt !== undefined || (current && lastHas) || (dayList[0]?.date === `${year}-01-01` && dayList[0].count > 0);
		const begins = firstMonth(months, firstDay, beginKnown);
		const allMonths = months.every((m) => m !== undefined);
		if (!complete || !allMonths || dayList.some((x) => x.count > 0)) {
			// Too many plays for the source to hand over: say from when the trail is known. The next
			// slide, with the biggest day and the longest run, needs every day and is left out then.
			const from = months.findIndex((m) => m !== undefined && m > 0);
			const missing = allMonths
				? ""
				: from >= 0
					? t("Too many plays to load the whole year. The trail starts in {month}.", { month: MONTHS_LONG[from] })
					: t("Too many plays to load the whole year, so there is no trail here.");
			const counted = missing || !since ? "" : t("Counted from {date} on.", { date: since });
			const big = biggestMonth(months);
			out.push({
				id: "trail",
				label: t("Your trail"),
				tone: "night",
				say:
					missing ||
					[
						big >= 0
							? `${MONTHS_LONG[big]}, ${playsText(months[big] ?? 0)}, ${t("your biggest month")}.`
							: t("No single month stands out."),
						counted,
					]
						.filter(Boolean)
						.join(" "),
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("Your year as a trail")}</p>
						{(allMonths || from >= 0) && <YearTrail months={months} year={year} dataUntil={dataEnd} begins={begins} />}
						{(missing || counted) && (
							<p className="st-small st-in" style={{ "--i": 5 } as CSSProperties}>
								{missing || counted}
							</p>
						)}
					</div>
				),
			});
		}

		if (complete && dayList.some((x) => x.count > 0)) {
			// Two days that share the top are both named; from three on it is their number.
			const best = biggestDays(dayList);
			const most = playsText(best[0].count);
			const dates = best.length > 2 ? [] : best.map((x) => dateOf(x.date));
			let run = 0;
			let longest = 0;
			for (const x of dayList) {
				run = x.count > 0 ? run + 1 : 0;
				longest = Math.max(longest, run);
			}
			const active = dayList.filter((x) => x.count > 0).length;
			const bestLabel =
				dates.length === 0
					? tn(best.length, "{n} day", "{n} days", num(best.length))
					: dates.length === 1
						? `${weekdayName(dates[0])}, ${dayMonth(dates[0].getTime())}`
						: t("{a} and {b}", { a: dayMonth(dates[0].getTime()), b: dayMonth(dates[1].getTime()) });
			const bestTitle = best.length === 1 ? t("Your biggest day") : t("Your biggest days");
			const bestPlays = best.length === 1 ? most : t("{plays} each", { plays: most });
			// Of how many days is only known where it is known when the data begins.
			const ofDays = since
				? t("of {n} since {date}", { n: num(dayList.length), date: since })
				: beginKnown
					? t("of {n}", { n: num(dayList.length) })
					: "";
			out.push({
				id: "days",
				label: t("Days"),
				tone: "panel",
				say: [
					`${bestTitle}: ${bestLabel}, ${bestPlays}.`,
					`${t("Longest run")}: ${tn(longest, "1 day", "{n} days", num(longest))}.`,
					`${t("Days with music")}: ${[num(active), ofDays].filter(Boolean).join(" ")}.`,
				].join(" "),
				body: (
					<div className="st-facts">
						<p className="st-kicker st-in">{t("Day by day")}</p>
						<dl>
							<div className="st-in" style={{ "--i": 1 } as CSSProperties}>
								<dt>{bestTitle}</dt>
								<dd className="st-date">{bestLabel}</dd>
								<dd className="st-sub">{bestPlays}</dd>
							</div>
							<div className="st-in" style={{ "--i": 2 } as CSSProperties}>
								<dt>{t("Longest run")}</dt>
								<dd>
									<LateRoll text={tn(longest, "1 day", "{n} days", num(longest))} i={2} />
								</dd>
								<dd className="st-sub">{t("with music every day")}</dd>
							</div>
							<div className="st-in" style={{ "--i": 3 } as CSSProperties}>
								<dt>{t("Days with music")}</dt>
								<dd>
									<LateRoll text={num(active)} i={3} />
								</dd>
								{ofDays && <dd className="st-sub">{ofDays}</dd>}
							</div>
						</dl>
					</div>
				),
			});
		}

		const styles = yearStyles(habits.data ?? [], year, firstPlayAt, h24);
		if (styles.months.filter(Boolean).length >= MIN_STYLES) {
			const sentence = styleSentence(styles.months, MONTHS_LONG);
			const note = styles.withoutNew
				? t("New artists aren't counted here: your data doesn't reach back far enough for the first months.")
				: "";
			// Genres still missing could change the style of a month.
			const open = !!lookupGap && !!habits.data?.some((h) => h?.style?.genre?.pending);
			out.push({
				id: "style",
				label: t("Your style"),
				tone: "night",
				say: [sentence, note, open && lookupGap].filter(Boolean).join(" "),
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("Your listening style, month by month")}</p>
						<p className="st-lead is-wide st-in" style={{ "--i": 1 } as CSSProperties}>
							{sentence}
						</p>
						<StyleLanes months={styles.months} year={year} dataUntil={dataEnd} begins={begins} />
						{note && (
							<p className="st-small st-in" style={{ "--i": 7 } as CSSProperties}>
								{note}
							</p>
						)}
						{open && <LookupNote />}
					</div>
				),
			});
		}

		out.push({
			id: "outro",
			label: t("End"),
			tone: "mint",
			say: `${year}. ${t("Every play left a mark. Keep the trail going.")}`,
			body: (
				<div className="st-center">
					<p className="st-kicker st-in">{current ? t("Your year so far") : t("That was")}</p>
					<h2 className="st-huge st-in" style={{ "--i": 1 } as CSSProperties}>
						{year}
					</h2>
					<p className="st-lead st-in" style={{ "--i": 2 } as CSSProperties}>
						{t("Every play left a mark. Keep the trail going.")}
					</p>
					<div className="st-actions st-in" style={{ "--i": 3 } as CSSProperties}>
						<button
							type="button"
							className="btn is-night"
							onClick={() => {
								navigate(current ? "#/share?period=this-year" : `#/share?year=${year}`);
							}}
						>
							<Icon name="share" size={18} />
							{t("Make a share card")}
						</button>
						<button
							type="button"
							className="btn-outline is-night"
							onClick={() => {
								setDir(0);
								setParams({ slide: null });
								setRun((r) => r + 1);
								step();
							}}
						>
							{t("Watch again")}
						</button>
					</div>
				</div>
			),
		});
		return out;
	}, [
		ready,
		summary.data,
		summary.span?.end,
		artists.data,
		artistsByTime,
		sameTime,
		tracks.data,
		tracksByTime,
		genres.data,
		lookupGap,
		hourly.data,
		begunAt,
		firstPlayAt,
		lastHas,
		allPrivate,
		daily.data,
		monthly.data,
		news.data,
		habits.data,
		foundArt.data,
		found,
		begun,
		years,
		h24,
		year,
		current,
		yearsKnown,
		providerId,
	]);

	const last = slides.length - 1;
	// By name, not by number: another source or year can have fewer slides.
	const i = Math.max(
		0,
		slides.findIndex((s) => s.id === params.get("slide")),
	);
	const layerKey = (id: string) => `${id}-${year}-${run}`;
	const go = (n: number, dx = 0) => {
		const next = Math.max(0, Math.min(last, n));
		if (next === i) return;
		haptic();
		const way = next > i ? 1 : -1;
		setDir(way);
		setLeaving(motion ? { key: layerKey(slides[i].id), id: slides[i].id, dir: way, dx } : null);
		setParams({ slide: next === 0 ? null : slides[next].id });
		step();
	};

	// Every slide gets the same height: what's left of the screen under the heading, above
	// Back and Next (and the tab bar on a phone). So the controls stay in view and don't jump.
	// biome-ignore lint/correctness/useExhaustiveDependencies: measured again once the story is there
	useLayoutEffect(() => {
		const measure = () => {
			const el = stage.current;
			const bottom = nav.current;
			if (!el || !bottom || !story.current) return;
			const v = viewportOf(document.getElementById("main"));
			const flat = innerHeight <= FLAT_SCREEN;
			// Sideways, only the bar with the slides stands above the stage; upright, the heading too.
			const top = flat
				? v.top + el.getBoundingClientRect().top - story.current.getBoundingClientRect().top
				: // Where it is laid out: right after a page change the page still stands a few pixels lower.
					layoutPlace(el).y;
			const below =
				bottom.getBoundingClientRect().bottom -
				el.getBoundingClientRect().bottom +
				Number.parseFloat(getComputedStyle(story.current).paddingBottom);
			const least = Math.round((flat ? MIN_FLAT_STAGE : MIN_STAGE) * fontScale());
			setTaller(0);
			setStageH(Math.max(least, Math.min(MAX_STAGE, Math.floor(v.bottom - top - below))));
		};
		measure();
		const ro = new ResizeObserver(measure);
		const head = story.current?.previousElementSibling;
		if (head) ro.observe(head);
		window.addEventListener("resize", measure);
		return () => {
			ro.disconnect();
			window.removeEventListener("resize", measure);
		};
	}, [supported, broken]);

	// A slide that doesn't fit makes the stage taller, so nothing on it is cut off. Its pictures grow
	// with the stage, a little less each time, hence the loop. It stays that tall for the slides after it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: measured again for every slide
	useLayoutEffect(() => {
		const el = stage.current;
		const slide = layer.current;
		if (!el || !slide || height === undefined) return;
		let now = height;
		for (let n = 0; n < 12; n++) {
			const need = slide.offsetHeight + 2 * STAGE_AIR;
			if (need <= now) break;
			now = need;
			el.style.height = `${now}px`;
		}
		if (now > height) setTaller(now);
	}, [slides, params, year, run, height]);

	// Keep keyboard focus on the stage so arrow keys keep working after a tap.
	// Where the story is taller than the screen, scroll just far enough that Back and Next
	// show, and no further, so the heading stays in view whenever it fits.
	// Not on first mount: opening the page shouldn't grab focus. Also after "Watch again",
	// whose button disappears with the old slide.
	const mounted = useRef(false);
	// Choosing a year is no step: the focus stays on the choice, so the next arrow key chooses again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only when the slide changes, not when motion does
	useEffect(() => {
		if (!mounted.current) {
			mounted.current = true;
			return;
		}
		stage.current?.focus({ preventScroll: true });
		const bottom = nav.current?.getBoundingClientRect().bottom;
		if (bottom === undefined) return;
		const v = viewportOf(document.getElementById("main"));
		const target = Math.max(0, Math.round(v.scroll + bottom + 8 - v.bottom));
		if (Math.abs(target - v.scroll) > 2) v.el.scrollTo({ top: target, behavior: motion ? "smooth" : "auto" });
	}, [steps]);

	// The hint says "use the arrow keys", so they also work before the slide has focus
	// (page just opened, or focus on the heading), but never while a control or field has it.
	const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
	useEffect(() => {
		const on = (e: globalThis.KeyboardEvent) => {
			const el = e.target as HTMLElement | null;
			if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !el || stage.current?.contains(el)) return;
			if (el !== document.body && el.id !== "main" && el.tagName !== "H1") return;
			keyRef.current(e as unknown as KeyboardEvent);
		};
		window.addEventListener("keydown", on);
		return () => window.removeEventListener("keydown", on);
	}, []);

	if (!supported)
		return (
			<div className="page-head">
				<h1>{t("Your year")}</h1>
				<p className="note">
					{t("{source} has no stats for this year. Pick another source in Sources.", { source: provider.name })}
				</p>
			</div>
		);

	const pick = (y: number) => {
		setDir(0);
		setLeaving(null);
		setParams({ year: String(y), slide: null });
	};

	const slide = slides[i];
	// The old slide keeps its place in the page (same key), so nothing on it starts over while it leaves.
	const gone = leaving && leaving.key !== layerKey(slide.id) ? slides.find((x) => x.id === leaving.id) : undefined;
	const layers = [
		...(gone && leaving ? [{ key: leaving.key, slide: gone, out: leaving }] : []),
		{ key: layerKey(slide.id), slide, out: null },
	];
	const onKey = (e: KeyboardEvent) => {
		if (e.target instanceof HTMLInputElement) return;
		if (e.key === "ArrowRight" || e.key === "PageDown") {
			e.preventDefault();
			go(i + 1);
		} else if (e.key === "ArrowLeft" || e.key === "PageUp") {
			e.preventDefault();
			go(i - 1);
		} else if (e.key === "Home") {
			e.preventDefault();
			go(0);
		} else if (e.key === "End") {
			e.preventDefault();
			go(last);
		}
	};
	keyRef.current = onKey;

	// A finger moves the slide along; up and down stays scrolling (touch-action in year.css).
	const pull = (dx: number, back = false) => {
		const el = layer.current;
		if (!el) return;
		el.style.transition = back && motion ? "transform 0.25s var(--ease-glide)" : "none";
		el.style.transform = dx ? `translateX(${dx}px)` : "";
	};
	const onDown = (e: PointerEvent) => {
		swiped.current = false;
		touch.current = null;
		if (e.pointerType === "mouse" || !e.isPrimary || (e.target as HTMLElement).closest("input")) return;
		touch.current = {
			id: e.pointerId,
			x: e.clientX,
			y: e.clientY,
			dx: 0,
			on: false,
			since: e.timeStamp,
			last: e.timeStamp,
			undo: false,
		};
	};
	const onMove = (e: PointerEvent<HTMLElement>) => {
		const f = touch.current;
		if (!f || f.id !== e.pointerId) return;
		const dx = e.clientX - f.x;
		if (!f.on) {
			if (Math.abs(dx) < SWIPE_START || Math.abs(dx) <= Math.abs(e.clientY - f.y)) return;
			f.on = true;
			e.currentTarget.setPointerCapture(e.pointerId);
		}
		if (dx !== f.dx) f.undo = Math.abs(dx) < Math.abs(f.dx);
		f.last = e.timeStamp;
		f.dx = dx;
		// At either end there is nothing to turn to, so the slide gives only a little.
		const stuck = dx > 0 ? i === 0 : i === last;
		if (motion) pull(stuck ? dx / 5 : dx);
	};
	const onUp = (e: PointerEvent<HTMLElement>) => {
		const f = touch.current;
		touch.current = null;
		if (!f?.on) return;
		swiped.current = true;
		const far = Math.abs(f.dx) > e.currentTarget.clientWidth * SWIPE_FAR;
		// A finger that rested before it let go isn't flicking.
		const fast = e.timeStamp - f.last < 80 && Math.abs(f.dx) / Math.max(1, f.last - f.since) > SWIPE_FAST;
		const next = f.dx < 0 ? i + 1 : i - 1;
		if (e.type === "pointerup" && !f.undo && (far || fast) && next >= 0 && next <= last) {
			pull(0);
			go(next, motion ? f.dx : 0);
		} else pull(0, true);
	};
	// Taps: the left third goes back, the rest forward. Links and buttons keep their own click.
	const onTap = (e: React.MouseEvent) => {
		if (swiped.current) return;
		const t = e.target as HTMLElement;
		if (t.closest("a, button, input, label")) return;
		const r = e.currentTarget.getBoundingClientRect();
		go(e.clientX - r.left < r.width / 3 ? i - 1 : i + 1);
	};

	return (
		<div className="year">
			<div className="page-head year-head">
				<div className="shelf-title">
					<h1>{t("Your year")}</h1>
					{noteSlot}
				</div>
				<NoteSlot.Provider value={noteSlotEl}>
					<Updating on={updating} />
				</NoteSlot.Provider>
				<p className="muted">
					{/* "from your Spotify export": the import is yours, and needs its article. */}
					{providerId === "local" && !isJoined()
						? coarse
							? t("{year} from your Spotify export. Tap or swipe to go through it.", { year })
							: t("{year} from your Spotify export. Tap or use the arrow keys.", { year })
						: coarse
							? t("{year} from {source}. Tap or swipe to go through it.", { year, source: sourceInSentence(provider) })
							: t("{year} from {source}. Tap or use the arrow keys.", { year, source: sourceInSentence(provider) })}
				</p>
				{yearsKnown && picked !== null && picked !== year && (
					<p className="note">
						{t("There is no year “{year}” here. You're seeing {shown}.", {
							year: params.get("year") ?? "",
							shown: year,
						})}
					</p>
				)}
				{years.length > 1 &&
					(years.length > MAX_YEAR_CHIPS ? (
						<label className="year-pick year-select">
							<span className="sr-only">{t("Which year")}</span>
							<select value={year} onChange={(e) => pick(Number(e.target.value))}>
								{years.map((y) => (
									<option key={y} value={y}>
										{y}
									</option>
								))}
							</select>
							<Icon name="chevron" size={16} />
						</label>
					) : (
						<Choice
							variant="chips"
							legend={t("Which year")}
							hideLegend
							value={String(year)}
							onChange={(v) => pick(Number(v))}
							options={[...years].reverse().map((y) => ({ value: String(y), label: String(y) }))}
							className="year-pick"
						/>
					))}
				{/* The region is there before the message, so screen readers announce it. */}
				<div className={ready && failed.length > 0 ? "note is-error year-error" : "sr-only"} role="status">
					{ready && failed.length > 0 && (
						<>
							{broken && summary.outdated && `${t("No numbers for this period yet.")} `}
							{broken ? errorText(summary.error) : t("Some slides couldn't be loaded.")}{" "}
							<button type="button" className="link" onClick={retry}>
								{t("Retry")}
							</button>
						</>
					)}
				</div>
			</div>
			{!broken && (
				<section
					ref={story}
					className="story"
					aria-busy={updating}
					aria-roledescription={t("carousel")}
					aria-label={t("Your {year}", { year })}
				>
					<div className="story-progress">
						{slides.map((s, n) => (
							<button
								key={s.id}
								type="button"
								className={`story-seg${n < i ? " is-past" : n === i ? " is-now" : ""}`}
								aria-label={t("{label}, slide {n} of {m}", { label: s.label, n: n + 1, m: slides.length })}
								aria-current={n === i ? "step" : undefined}
								onClick={() => go(n)}
							/>
						))}
					</div>
					<section
						ref={stage}
						className={`story-stage tone-${slide.tone}${motion ? " is-moving" : ""}`}
						style={{ height, ...toneVars(slide) } as CSSProperties}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: the slide takes arrow keys, so it must be focusable
						tabIndex={0}
						aria-roledescription={t("slide")}
						aria-label={t("{label}, {n} of {m}", { label: slide.label, n: i + 1, m: slides.length })}
						onKeyDown={onKey}
						onClick={onTap}
						onPointerDown={onDown}
						onPointerMove={onMove}
						onPointerUp={onUp}
						onPointerCancel={onUp}
					>
						{layers.map((l) =>
							l.out ? (
								<div
									key={l.key}
									className={`story-slide is-leaving tone-${l.slide.tone}`}
									style={{ ...toneVars(l.slide), "--st-dx": `${l.out.dx}px`, "--st-dir": l.out.dir } as CSSProperties}
									aria-hidden="true"
								>
									{l.slide.body}
								</div>
							) : (
								<div
									key={l.key}
									ref={layer}
									className={`story-slide tone-${l.slide.tone}${dir ? " is-turned" : ""}`}
									style={{ ...toneVars(l.slide), "--st-dir": dir || 1 } as CSSProperties}
								>
									{l.slide.body}
								</div>
							),
						)}
						{loading && i === 0 && <p className="st-small story-wait">{t("Loading your year…")}</p>}
					</section>
					<p className="sr-only" aria-live="polite">
						{mounted.current
							? `${t("{label}, slide {n} of {m}", { label: slide.label, n: i + 1, m: slides.length })}. ${slide.say}`
							: ""}
					</p>
					<div className="story-nav" ref={nav}>
						<button type="button" className="btn-outline" disabled={i === 0} onClick={() => go(i - 1)}>
							{t("Back")}
						</button>
						<span className="muted small" aria-hidden="true">
							{i + 1} / {slides.length}
						</span>
						<button type="button" className="btn" disabled={i === last} onClick={() => go(i + 1)}>
							{t("Next")}
							<SrOnly>{t(" slide")}</SrOnly>
						</button>
					</div>
				</section>
			)}
		</div>
	);
}
