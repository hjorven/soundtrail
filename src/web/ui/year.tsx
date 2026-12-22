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
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatShare } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { ANY_WINDOW_SOURCES, type PeriodWindow, yearWindow } from "../../shared/providers/periods";
import type { Buckets, DayCount, Summary, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { Choice, SrOnly } from "./components/basics";
import { Art } from "./components/cards";
import { duration, formatHour, num } from "./components/format";
import { Icon } from "./components/icons";
import { genreTones, itemKey, sourceInSentence, toneOf, tonesFor, useDaily, useStat } from "./data";
import { haptic, Roll, useMotion } from "./fx/motion";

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

/** Lowest slide height before the story may run past the screen; the slides scale their art down to it. */
const MIN_STAGE = 340;
const MAX_STAGE = 760;

/** Days since 1 January of `year`, including today, for the daily query. */
function daysSince(year: number): number {
	const now = new Date();
	const jan1 = new Date(year, 0, 1);
	return Math.floor((now.getTime() - jan1.getTime()) / 86_400_000) + 1;
}

interface Slide {
	id: string;
	label: string;
	tone: "night" | "panel" | "mint" | "data";
	data?: Tone;
	body: React.ReactNode;
}

/* ---------------- the year trail (concept 09) ---------------- */

/**
 * Twelve months on one winding path, each dot sized by plays. The ring sits
 * on the biggest month; drag it (or use the arrow keys, it's a slider) to
 * walk the year. Past months are solid, months still to come stay dotted.
 */
function YearTrail({ months, year }: { months: number[]; year: number }) {
	const peak = months.indexOf(Math.max(...months));
	const thisMonth = new Date().getFullYear() === year ? new Date().getMonth() : 11;
	const [at, setAt] = useState(peak);
	const max = Math.max(1, ...months);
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
					const r = 4 + (months[i] / max) * 16;
					return (
						<g key={MONTHS[i]} style={{ "--i": i } as CSSProperties} className="yt-month">
							<circle
								cx={pt.x}
								cy={pt.y}
								r={r}
								className={`yt-dot${i === peak ? " is-peak" : ""}${i > thisMonth ? " is-future" : ""}`}
							/>
							<text x={pt.x} y={pt.y + (i < 6 ? -30 : 38)} className="yt-label">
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
					min={0}
					max={11}
					step={1}
					value={at}
					aria-valuetext={`${MONTHS_LONG[at]}: ${playsText(months[at])}`}
					onChange={(e) => setAt(Number(e.target.value))}
				/>
			</label>
			<p className="yt-readout" aria-live="polite">
				<strong>{MONTHS_LONG[at]}</strong> {playsText(months[at])}
				{at === peak && months[at] > 0 && <span className="yt-badge">{t("your biggest month")}</span>}
			</p>
		</div>
	);
}

/* ---------------- the page ---------------- */

export function YearView() {
	const { provider, providerId, periodId, setPeriod } = useApp();
	const [h24] = useSetting("use24HourTime");
	const motion = useMotion();
	const thisYear = new Date().getFullYear();
	const supported = provider.periods.includes("this-year");
	// Last year stays reachable: in January the year just finished is the one people want to see
	// and share, so it opens first then. Only sources that answer for any span can show it.
	const pastOk = ANY_WINDOW_SOURCES.includes(providerId);
	const lastWin = useMemo<PeriodWindow>(() => yearWindow(thisYear - 1), [thisYear]);
	const lastSummary = useStat<Summary>("summary", { window: lastWin, off: !pastOk });
	const lastHas = pastOk && (lastSummary.data?.plays ?? 0) > 0;
	const [picked, setPicked] = useState<number | null>(null);
	const year = lastHas ? (picked ?? (new Date().getMonth() === 0 ? thisYear - 1 : thisYear)) : thisYear;
	const current = year === thisYear;
	const win = useMemo<PeriodWindow>(() => yearWindow(year), [year]);
	const summary = useStat<Summary>("summary", { window: win });
	const artists = useStat<TopArtist[]>("topArtists", { window: win, limit: 5 });
	const tracks = useStat<TopTrack[]>("topTracks", { window: win, limit: 5 });
	const genres = useStat<TopGenre[]>("topGenres", { window: win, limit: 5 });
	const hourly = useStat<Buckets>("hourly", { window: win });
	const daily = useDaily<DayCount[]>(daysSince(year));

	const coarse = useMemo(() => matchMedia("(pointer: coarse)").matches, []);
	const [stageH, setStageH] = useState<number>();
	const [index, setIndex] = useState(0);
	const [run, setRun] = useState(0);
	const stage = useRef<HTMLElement>(null);
	const story = useRef<HTMLElement>(null);
	const nav = useRef<HTMLDivElement>(null);

	// Wait for every query, so slides don't appear (and shift the index) one by one.
	const settled = (q: { data?: unknown; status: string; supported: boolean }) =>
		q.data !== undefined || q.status === "error" || !q.supported;
	const ready = [summary, artists, tracks, genres, hourly, daily].every(settled) && (!pastOk || settled(lastSummary));
	const loading = !ready;

	const slides = useMemo<Slide[]>(() => {
		const s = summary.data;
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
						{year}
					</h2>
					<p className="st-lead st-in" style={{ "--i": 4 } as CSSProperties}>
						{s
							? soFar
								? t("{plays} so far. Here's where they took you.", { plays: playsText(s.plays) })
								: t("{plays}. Here's where they took you.", { plays: playsText(s.plays) })
							: t("Gathering your plays…")}
					</p>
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
						<Roll text={big} />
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
							<p className="st-small st-in" style={{ "--i": 5 } as CSSProperties}>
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
			const peak = counts.indexOf(Math.max(...counts));
			const most = Math.max(1, ...counts);
			out.push({
				id: "rhythm",
				label: t("Your hours"),
				tone: "panel",
				body: (
					<div className="st-center">
						{/* The hour is the headline, not a type name: Home and the share card name the listener
						    type, which is another rule, and two type names for one year read as a contradiction. */}
						<p className="st-kicker st-in">{t("Your busiest hour")}</p>
						<h2 className="st-name st-in" style={{ "--i": 1 } as CSSProperties}>
							{formatHour(peak, h24)}
						</h2>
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
							{t("{n}% of your plays fell in that hour.", {
								n: Math.round(
									(counts[peak] /
										Math.max(
											1,
											counts.reduce((a, b) => a + b, 0),
										)) *
										100,
								),
							})}
						</p>
					</div>
				),
			});
		}

		const dayList = (daily.data ?? []).filter((x) => !x.unknown && x.date.startsWith(`${year}-`));
		if (dayList.some((x) => x.count > 0)) {
			const months = Array(12).fill(0) as number[];
			for (const x of dayList) months[Number(x.date.slice(5, 7)) - 1] += x.count;
			out.push({
				id: "trail",
				label: t("Your trail"),
				tone: "night",
				body: (
					<div className="st-center">
						<p className="st-kicker st-in">{t("Your year as a trail")}</p>
						<YearTrail months={months} year={year} />
					</div>
				),
			});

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
									<Roll text={tn(longest, "1 day", "{n} days", num(longest))} />
								</dd>
								<dd className="st-sub">{t("with music every day")}</dd>
							</div>
							<div className="st-in" style={{ "--i": 3 } as CSSProperties}>
								<dt>{t("Days with music")}</dt>
								<dd>
									<Roll text={`${num(active)}`} />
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
								if (current) {
									if (periodId !== "this-year") setPeriod("this-year");
									location.hash = "#/share";
								} else location.hash = `#/share?year=${year}`;
							}}
						>
							<Icon name="share" size={18} />
							{t("Make a share card")}
						</button>
						<button
							type="button"
							className="btn-outline is-night"
							onClick={() => {
								setIndex(0);
								setRun((r) => r + 1);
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
		h24,
		year,
		current,
		periodId,
		setPeriod,
	]);

	const last = slides.length - 1;
	const i = Math.min(index, last);
	const go = (n: number) => {
		const next = Math.max(0, Math.min(last, n));
		if (next !== i) haptic();
		setIndex(next);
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
			const top = el.getBoundingClientRect().top + v.scroll;
			const below =
				bottom.getBoundingClientRect().bottom -
				el.getBoundingClientRect().bottom +
				Number.parseFloat(getComputedStyle(story.current).paddingBottom);
			setStageH(Math.max(MIN_STAGE, Math.min(MAX_STAGE, Math.floor(v.bottom - top - below))));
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
	}, [supported]);

	// Keep keyboard focus on the stage so arrow keys keep working after a tap.
	// Where the story is taller than the screen, scroll just far enough that Back and Next
	// show, and no further, so the heading stays in view whenever it fits.
	// Not on first mount: opening the page shouldn't grab focus. Also after "Watch again",
	// whose button disappears with the old slide.
	const mounted = useRef(false);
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
	}, [index, run]);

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
				{lastHas && (
					<Choice
						variant="chips"
						legend={t("Which year")}
						hideLegend
						value={String(year)}
						onChange={(v) => {
							setPicked(Number(v));
							setIndex(0);
							setRun((r) => r + 1);
						}}
						options={[thisYear - 1, thisYear].map((y) => ({ value: String(y), label: String(y) }))}
						className="year-pick"
					/>
				)}
			</div>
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
					<div key={`${slide.id}-${run}`} className="story-slide">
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
		</div>
	);
}
