/**
 * "Your year": the year told as a short story, one fact per slide.
 *
 * Decisions:
 * - Not "Wrapped" (Spotify's word, brand book 07). The page is "Your year",
 *   the idea is the product name made literal: your year as a trail.
 * - No auto-advance. People read at their own pace and a moving deck can't be
 *   paused by everyone (WCAG 2.2.2). Tap right or left, arrow keys, or the
 *   Back and Next buttons; the segments on top jump to any slide.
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
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { formatShare } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { ANY_WINDOW_SOURCES, type PeriodWindow, periodWindow, yearWindow } from "../../shared/providers/periods";
import type { Buckets, DayCount, Summary, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { focusHeading } from "./a11y";
import { Choice, SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { duration, formatHour, num } from "./components/format";
import { Icon } from "./components/icons";
import {
	errorText,
	genreTones,
	itemKey,
	type Query,
	sourceInSentence,
	toneOf,
	tonesFor,
	useDaily,
	useMonthly,
	useStat,
} from "./data";
import { haptic, Roll, useMotion } from "./fx/motion";
import { navigate, setParams, useRoute } from "./route";
import { soleWinner } from "./winner";
import { daysIn, daysSince, openingYear, yearDays, yearMonths, yearsWithPlays } from "./year-core";

// Month names from Intl in the UI language ("Jan" / "Jan.", "March" / "März").
const monthName = (m: number, month: "short" | "long") => new Date(2026, m, 1).toLocaleDateString(LOCALE, { month });
const MONTHS = Array.from({ length: 12 }, (_, m) => monthName(m, "short"));
const MONTHS_LONG = Array.from({ length: 12 }, (_, m) => monthName(m, "long"));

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
	const tabs = document.querySelector<HTMLElement>(".bottom-nav");
	const tabTop = tabs && getComputedStyle(tabs).display !== "none" ? tabs.getBoundingClientRect().top : innerHeight;
	return { top: 0, bottom: Math.min(innerHeight, tabTop), scroll: window.scrollY, el: window as HTMLElement | Window };
}

/** Answered for this very request: data kept on screen from another year doesn't count. */
const answered = (q: Query<unknown>) => !q.supported || q.status === "error" || (q.data !== undefined && !q.refreshing);

/** Lowest slide height before the story may run past the screen; the slides scale their art down to it. */
const MIN_STAGE = 340;
const MAX_STAGE = 760;
/**
 * On a phone held sideways the heading and a slide don't fit together. There the story fills
 * the screen on its own, and the page scrolls to it with the first step.
 */
const FLAT_SCREEN = 480;
const MIN_FLAT_STAGE = 200;

/** When a rolling number starts, after the slide's own delay: once it has faded in far enough to be seen. */
const ROLL_AFTER = 260;

/** Up to this many years as chips; a longer history gets a menu that stays one line on a phone. */
const MAX_YEAR_CHIPS = 4;

interface Slide {
	id: string;
	label: string;
	tone: "night" | "panel" | "mint" | "data";
	data?: Tone;
	body: React.ReactNode;
}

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

/* ---------------- the year trail (concept 09) ---------------- */

/**
 * Twelve months on one winding path, each dot sized by plays. The ring sits
 * on the biggest month; drag it (or use the arrow keys, it's a slider) to
 * walk the year. Past months are solid, months still to come stay dotted.
 */
function YearTrail({ months, year }: { months: (number | undefined)[]; year: number }) {
	const complete = months.every((m) => m !== undefined);
	const known = months.map((m) => m ?? 0);
	const now = new Date();
	const thisMonth = now.getFullYear() === year ? now.getMonth() : 11;
	// A "biggest month" needs the whole year; with a part of it the ring starts on the latest month.
	// Neither is there one when two months tie.
	const peak = complete ? soleWinner(known) : -1;
	const first = Math.max(
		0,
		months.findIndex((m) => m !== undefined),
	);
	const [at, setAt] = useState(peak >= 0 ? peak : thisMonth);
	const max = Math.max(1, ...known);
	// Two rows of six, joined by a turn on the right: a trail, not a chart.
	const pts = months.map((_, i) => {
		const row = i < 6 ? 0 : 1;
		const col = row === 0 ? i : 11 - i;
		return { x: 40 + col * 64, y: 60 + row * 120 };
	});
	const d = `M${pts[0].x} ${pts[0].y} H${pts[5].x} a60 60 0 0 1 0 120 H${pts[11].x}`;
	const p = pts[at];
	return (
		<div className="year-trail">
			<svg viewBox="0 0 420 240" aria-hidden="true">
				<path d={d} className="yt-path" pathLength={1} />
				{pts.map((pt, i) => {
					const r = 4 + (known[i] / max) * 16;
					return (
						<g key={MONTHS[i]} style={{ "--i": i } as CSSProperties} className="yt-month">
							<circle
								cx={pt.x}
								cy={pt.y}
								r={r}
								className={`yt-dot${i === peak ? " is-peak" : ""}${i > thisMonth || i < first ? " is-future" : ""}`}
							/>
							<text x={pt.x} y={pt.y + (i < 6 ? -34 : 46)} className="yt-label">
								{MONTHS[i]}
							</text>
						</g>
					);
				})}
				<circle cx={p.x} cy={p.y} r={26} className="yt-ring" />
			</svg>
			<label className="yt-slider">
				<span className="sr-only">{t("Month")}</span>
				<input
					type="range"
					min={first}
					max={11}
					step={1}
					value={at}
					aria-valuetext={`${MONTHS_LONG[at]}: ${playsText(known[at])}`}
					onChange={(e) => setAt(Number(e.target.value))}
				/>
			</label>
			<p className="yt-readout" aria-live="polite">
				<strong>{MONTHS_LONG[at]}</strong> {playsText(known[at])}
				{at === peak && known[at] > 0 && <span className="yt-badge">{t("your biggest month")}</span>}
			</p>
		</div>
	);
}

/* ---------------- the page ---------------- */

export function YearView() {
	const { provider, providerId, source } = useApp();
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
	const allTimeWin = useMemo<PeriodWindow>(() => periodWindow("all-time"), []);
	const allTime = useStat<Summary>("summary", { window: allTimeWin, off: !pastOk });
	const lastWin = useMemo<PeriodWindow>(() => yearWindow(thisYear - 1), [thisYear]);
	const lastSummary = useStat<Summary>("summary", { window: lastWin, off: !pastOk || ownHistory });
	const firstPlayAt = allTime.data?.firstPlayAt;
	const firstYear = firstPlayAt === undefined ? thisYear : new Date(firstPlayAt).getFullYear();
	const history = useDaily<DayCount[]>(daysSince(firstYear), { off: !ownHistory || !answered(allTime) });

	// Year and slide are in the address (#/year?year=2025&slide=genres): Back and a reload return to them.
	const picked = params.has("year") ? Number(params.get("year")) : null;
	const lastHas = (lastSummary.data?.plays ?? 0) > 0;
	const years = useMemo(() => {
		if (ownHistory) return yearsWithPlays(history.data ?? []);
		const first = Math.min(firstYear, lastHas ? thisYear - 1 : thisYear);
		return Array.from({ length: thisYear - first + 1 }, (_, n) => thisYear - n);
	}, [ownHistory, history.data, firstYear, lastHas, thisYear]);

	// Once known, the years (and below the slides) stay up while a refresh runs in the background.
	const yearsAnswered = answered(allTime) && answered(ownHistory ? history : lastSummary);
	const [yearsFor, setYearsFor] = useState("");
	const yearsKnown = yearsFor === source || yearsAnswered;
	useEffect(() => {
		if (yearsAnswered) setYearsFor(source);
	}, [yearsAnswered, source]);

	const opening = ownHistory || lastHas ? openingYear(years) : thisYear;
	const year = picked !== null && years.includes(picked) ? picked : opening;
	const current = year === thisYear;
	const win = useMemo<PeriodWindow>(() => yearWindow(year), [year]);
	const off = !yearsKnown;
	const summary = useStat<Summary>("summary", { window: win, off });
	const artists = useStat<TopArtist[]>("topArtists", { window: win, limit: 5, off });
	const tracks = useStat<TopTrack[]>("topTracks", { window: win, limit: 5, off });
	const genres = useStat<TopGenre[]>("topGenres", { window: win, limit: 5, off });
	const hourly = useStat<Buckets>("hourly", { window: win, off });
	const yearDaily = useDaily<DayCount[]>(current ? daysSince(year) : daysIn(year), {
		end: current ? undefined : win.end,
		off: off || ownHistory,
	});
	const daily = ownHistory ? history : yearDaily;
	// Exact months, from sources that can only hand over a part of the days.
	const monthly = useMonthly(win, { off });

	const coarse = useMemo(() => matchMedia("(pointer: coarse)").matches, []);
	const [stageH, setStageH] = useState<number>();
	const [run, setRun] = useState(0);
	// Counts the steps taken, to tell them from slides that come from the address.
	const [steps, step] = useReducer((n: number) => n + 1, 0);
	const stage = useRef<HTMLElement>(null);
	const story = useRef<HTMLElement>(null);
	const nav = useRef<HTMLDivElement>(null);

	// Wait for every query, so slides don't appear (and shift the index) one by one, and never
	// show another year's data under this year's number. Covers that come in ask the lists again,
	// so a list counts as soon as it differs from the one shown for the year before.
	const lists = [summary, artists, tracks, genres, hourly];
	const shownBefore = useRef<unknown[]>([]);
	const yearKey = `${source}:${year}`;
	const allAnswered =
		yearsKnown &&
		answered(daily) &&
		answered(monthly) &&
		lists.every((q, n) => answered(q) || (q.data !== undefined && q.data !== shownBefore.current[n]));
	const [readyFor, setReadyFor] = useState("");
	const ready = readyFor === yearKey || allAnswered;
	const loading = !ready;
	useEffect(() => {
		if (allAnswered) setReadyFor(yearKey);
	}, [allAnswered, yearKey]);
	useEffect(() => {
		if (ready) shownBefore.current = [summary.data, artists.data, tracks.data, genres.data, hourly.data];
	}, [ready, summary.data, artists.data, tracks.data, genres.data, hourly.data]);

	const failed = [...lists, daily, monthly, allTime, lastSummary].filter(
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
		out.push({
			id: "intro",
			label: t("Start"),
			tone: "night",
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
						{s
							? noPlays
								? soFar
									? t("No plays in {year} yet.", { year })
									: t("No plays in {year}.", { year })
								: soFar
									? t("{plays} so far. Here's where they took you.", { plays: playsText(s.plays) })
									: t("{plays}. Here's where they took you.", { plays: playsText(s.plays) })
							: t("Gathering your plays…")}
					</p>
					{noPlays && providerId === "local" && (
						<a className="btn st-in" style={{ "--i": 5 } as CSSProperties} href="#/sources">
							{t("Import your Spotify export")}
						</a>
					)}
				</div>
			),
		});
		if (!ready || !s || s.plays === 0) return out;

		const big = s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays);
		const days = s.durationMs !== undefined ? s.durationMs / 86_400_000 : 0;
		out.push({
			id: "time",
			label: s.durationMs !== undefined ? t("Listening time") : t("Plays"),
			tone: "panel",
			body: (
				<div className="st-center">
					<p className="st-kicker st-in">
						{s.durationMs !== undefined ? t("You listened for") : t("You pressed play")}
					</p>
					<p className="st-number st-in" style={{ "--i": 1 } as CSSProperties}>
						<LateRoll text={big} i={1} />
					</p>
					<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
						{s.durationMs !== undefined
							? days >= 1
								? Math.floor(days) === 1
									? t("That's 1 full day of music, {plays}.", { plays: playsText(s.plays) })
									: t("That's {n} full days of music, {plays}.", {
											// Full days: 30 days 20 hours is 30 full days, not 31.
											n: num(Math.floor(days)),
											plays: playsText(s.plays),
										})
								: t("{plays} in all.", { plays: playsText(s.plays) })
							: current
								? t("times this year.")
								: t("times that year.")}
						{s.uniqueArtists !== undefined &&
							tn(s.uniqueArtists, " From 1 artist.", " From {n} artists.", num(s.uniqueArtists))}
					</p>
				</div>
			),
		});

		const top = artists.data?.[0];
		if (top) {
			const tone = toneOf(top.name);
			const share = top.count !== undefined && s.plays ? Math.round((top.count / s.plays) * 100) : undefined;
			out.push({
				id: "artist",
				label: t("Top artist"),
				tone: "data",
				data: tone,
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
							{top.count !== undefined ? playsText(top.count) : t("Number one, all year")}
							{share !== undefined && share > 0 && t(", {p}% of everything you played", { p: share })}
						</p>
					</div>
				),
			});
		}

		const five = artists.data ?? [];
		if (five.length >= 3) {
			const tones = tonesFor(five.map((a) => a.name));
			const most = Math.max(1, ...five.map((a) => a.count ?? 0));
			out.push({
				id: "artists",
				label: t("Top five"),
				tone: "night",
				body: (
					<div className="st-list">
						<p className="st-kicker st-in">{t("The ones you kept coming back to")}</p>
						<ol
							style={
								{
									"--st-val": `calc(${Math.max(...five.map((a) => num(a.count ?? 0).length))}ch + 0.5ch)`,
								} as CSSProperties
							}
						>
							{five.map((a, i) => (
								<li key={itemKey(a)} className="st-row st-slide" style={{ "--i": i + 1 } as CSSProperties}>
									<span className="st-rank">{i + 1}</span>
									<Art src={a.image} name={a.name} round tone={tones[i]} />
									<span className="st-row-main">
										<span className="st-row-name">{a.name}</span>
										{a.count !== undefined && (
											<span className="st-row-bar" aria-hidden="true">
												<span
													className={i === 0 ? "is-peak" : undefined}
													style={{ width: `${(a.count / most) * 100}%` }}
												/>
											</span>
										)}
									</span>
									{a.count !== undefined && <span className="st-row-value">{num(a.count)}</span>}
								</li>
							))}
						</ol>
					</div>
				),
			});
		}

		const song = tracks.data?.[0];
		if (song) {
			out.push({
				id: "track",
				label: t("Top track"),
				tone: "panel",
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
							{song.count !== undefined && ` · ${playsText(song.count)}`}
						</p>
						{(tracks.data?.length ?? 0) > 1 && (
							<p className="st-small is-list st-in" style={{ "--i": 5 } as CSSProperties}>
								{t("Then:")}{" "}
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
				body: (
					<div className="st-list">
						<p className="st-kicker st-in">{t("What it sounded like")}</p>
						<div className="st-genres">
							{g.map((x, i) => (
								<div key={x.name} className="st-genre" style={{ "--i": i + 1 } as CSSProperties}>
									<span className="st-genre-name">{x.name}</span>
									<span className="st-genre-track">
										<span
											className="st-genre-bar"
											style={{
												width: `${Math.max(10, x.share * 100 * (100 / Math.max(1, g[0].share * 100)))}%`,
												background: tones[i].bg,
												color: tones[i].ink,
											}}
										>
											{formatShare(x.share)}
										</span>
									</span>
								</div>
							))}
						</div>
					</div>
				),
			});
		}

		const counts = hourly.data?.counts;
		if (counts?.some((c) => c > 0)) {
			// -1: no hour stands out, so none is named.
			const peak = soleWinner(counts);
			const most = Math.max(1, ...counts);
			out.push({
				id: "rhythm",
				label: t("Your hours"),
				tone: "panel",
				body: (
					<div className="st-center">
						{/* The hour is the headline, not a type name: Home and the share card name the listener
						    type, which is another rule, and two type names for one year read as a contradiction. */}
						<p className="st-kicker st-in">{peak < 0 ? t("Your hours") : t("Your busiest hour")}</p>
						{peak >= 0 && (
							<h2 className="st-name st-in" style={{ "--i": 1 } as CSSProperties}>
								{formatHour(peak, h24)}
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
							{peak >= 0 &&
								t("{n}% of your plays fell in that hour.", {
									n: Math.round(
										(counts[peak] /
											Math.max(
												1,
												counts.reduce((a, b) => a + b, 0),
											)) *
											100,
									),
								})}
							{hourly.data?.partial && ` ${t("Based on your most recent plays only.")}`}
						</p>
					</div>
				),
			});
		}

		const { days: dayList, months: fromDays, complete } = yearDays(daily.data ?? [], year, s.dataUntil);
		const months = monthly.data ? yearMonths(monthly.data, year) : fromDays;
		const allMonths = months.every((m) => m !== undefined);
		if (!complete || !allMonths || dayList.some((x) => x.count > 0)) {
			// Too many plays for the source to hand over: say from when the trail is known. The next
			// slide, with the biggest day and the longest run, needs every day and is left out then.
			const from = months.findIndex((m) => m !== undefined && m > 0);
			out.push({
				id: "trail",
				label: t("Your trail"),
				tone: "night",
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("Your year as a trail")}</p>
						{(allMonths || from >= 0) && <YearTrail months={months} year={year} />}
						{!allMonths && (
							<p className="st-small st-in" style={{ "--i": 5 } as CSSProperties}>
								{from >= 0
									? t("Too many plays to load the whole year. The trail starts in {month}.", {
											month: MONTHS_LONG[from],
										})
									: t("Too many plays to load the whole year, so there is no trail here.")}
							</p>
						)}
					</div>
				),
			});
		}

		if (complete && dayList.some((x) => x.count > 0)) {
			const best = dayList.reduce((a, x) => (x.count > a.count ? x : a), dayList[0]);
			let run = 0;
			let longest = 0;
			for (const x of dayList) {
				run = x.count > 0 ? run + 1 : 0;
				longest = Math.max(longest, run);
			}
			const active = dayList.filter((x) => x.count > 0).length;
			const bestLabel = new Date(`${best.date}T00:00`).toLocaleDateString(LOCALE, {
				weekday: "long",
				day: "numeric",
				month: "long",
			});
			out.push({
				id: "days",
				label: t("Days"),
				tone: "panel",
				body: (
					<div className="st-facts">
						<p className="st-kicker st-in">{t("Day by day")}</p>
						<dl>
							<div className="st-in" style={{ "--i": 1 } as CSSProperties}>
								<dt>{t("Your biggest day")}</dt>
								<dd className="st-date">{bestLabel}</dd>
								<dd className="st-sub">{playsText(best.count)}</dd>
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
								<dd className="st-sub">{t("of {n}", { n: num(dayList.length) })}</dd>
							</div>
						</dl>
					</div>
				),
			});
		}

		out.push({
			id: "outro",
			label: t("End"),
			tone: "mint",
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
		artists.data,
		tracks.data,
		genres.data,
		hourly.data,
		daily.data,
		monthly.data,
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
	const go = (n: number) => {
		const next = Math.max(0, Math.min(last, n));
		if (next === i) return;
		haptic();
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
				: el.getBoundingClientRect().top + v.scroll;
			const below =
				bottom.getBoundingClientRect().bottom -
				el.getBoundingClientRect().bottom +
				Number.parseFloat(getComputedStyle(story.current).paddingBottom);
			setStageH(Math.max(flat ? MIN_FLAT_STAGE : MIN_STAGE, Math.min(MAX_STAGE, Math.floor(v.bottom - top - below))));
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

	const pick = (y: number) => setParams({ year: String(y), slide: null });

	const slide = slides[i];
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
	// Taps: the left third goes back, the rest forward. Links and buttons keep their own click.
	const onTap = (e: React.MouseEvent) => {
		const t = e.target as HTMLElement;
		if (t.closest("a, button, input, label")) return;
		const r = e.currentTarget.getBoundingClientRect();
		go(e.clientX - r.left < r.width / 3 ? i - 1 : i + 1);
	};

	return (
		<div className="year">
			<div className="page-head year-head">
				<h1>{t("Your year")}</h1>
				<p className="muted">
					{/* "from your Spotify export": the import is yours, and needs its article. */}
					{providerId === "local"
						? coarse
							? t("{year} from your Spotify export. Tap to go through it.", { year })
							: t("{year} from your Spotify export. Tap or use the arrow keys.", { year })
						: coarse
							? t("{year} from {source}. Tap to go through it.", { year, source: sourceInSentence(provider) })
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
						style={
							{
								height: stageH,
								...(slide.data && { "--st-bg": slide.data.bg, "--st-ink": slide.data.ink }),
							} as CSSProperties
						}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: the slide takes arrow keys, so it must be focusable
						tabIndex={0}
						aria-roledescription={t("slide")}
						aria-label={t("{label}, {n} of {m}", { label: slide.label, n: i + 1, m: slides.length })}
						onKeyDown={onKey}
						onClick={onTap}
					>
						<div key={`${slide.id}-${year}-${run}`} className="story-slide">
							{slide.body}
						</div>
						{loading && i === 0 && <p className="st-small story-wait">{t("Loading your year…")}</p>}
					</section>
					<p className="sr-only" aria-live="polite">
						{mounted.current ? t("{label}, slide {n} of {m}", { label: slide.label, n: i + 1, m: slides.length }) : ""}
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
