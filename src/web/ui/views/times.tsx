/** Listening times: hours, weekdays, the 26-week calendar and the weekly trail. */
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { WEEKDAYS_LONG, WEEKDAYS_SHORT } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { PERIOD_LABELS } from "../../../shared/providers/periods";
import type { Buckets, DayCount } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { Bars, ChartFigure, HBars, TrailLine } from "../components/charts";
import { duration, formatHour, num } from "../components/format";
import { ChartTitle, cutsOf, useReadout } from "../components/readout";
import { slotAt } from "../components/readout-core";
import { calendarDays, rhythmWindow, useDaily, useStat, useSupports } from "../data";
import { Enter } from "../fx/motion";
import { CoverageNote, LoadTrail } from "../load-trail";
import { MIN_FOR_WINNER, soleWinner } from "../winner";
import { isEmpty, Page, Unavailable } from "./shared";

function useRhythm() {
	const { window: win } = useApp();
	return rhythmWindow(win);
}

/** Said once above both charts, not in each. */
export function RhythmNote() {
	const { periodId } = useApp();
	const r = useRhythm();
	const note = (
		<p className="note">
			{r.widened
				? t("{period} is too short for a pattern. Showing the last 4 weeks instead.", {
						period: PERIOD_LABELS[periodId],
					})
				: t("{period}, counted in plays.", { period: PERIOD_LABELS[periodId] })}
		</p>
	);
	return <LoadTrail>{note}</LoadTrail>;
}

const playsText = (n: number) => tn(n, "{n} play", "{n} plays", num(n));

/** The line over a chart: its one winner, or why it has none. */
function peakText(counts: number[] | undefined, winner: (i: number) => string): string | undefined {
	const total = counts?.reduce((a, v) => a + v, 0) ?? 0;
	if (!counts || total === 0) return undefined;
	const peak = soleWinner(counts);
	if (peak >= 0) return winner(peak);
	if (total < MIN_FOR_WINNER) return t("{plays}, too few for a pattern", { plays: playsText(total) });
	return t("Several tied at {plays}", { plays: playsText(Math.max(...counts)) });
}

const anyPlays = (b: Buckets | undefined) => b?.counts.some((v) => v > 0);

/** level: 2 where the charts sit right under the page title, 3 under a shelf heading. */
export function HourChart({ level = 3 }: { level?: 2 | 3 }) {
	const [h24] = useSetting("use24HourTime");
	const r = useRhythm();
	const q = useStat<Buckets>("hourly", { window: r.win });
	const b = q.data;
	const cell = (h: number) =>
		b ? `${playsText(b.counts[h])}${b.durationMs[h] ? `, ${duration(b.durationMs[h])}` : ""}` : "";
	return (
		<ChartFigure
			level={level}
			title={t("Time of day")}
			summary={peakText(b?.counts, (h) => t("Busiest at {hour}", { hour: formatHour(h, h24) }))}
			head={[t("Hour"), t("Plays")]}
			rows={anyPlays(b) ? b?.counts.map((_, h) => [formatHour(h, h24), cell(h)]) : undefined}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<div className="skeleton chart" />}>
				{(d) => (
					<>
						<Bars
							values={d.counts}
							labels={d.counts.map((_, h) => formatHour(h, h24))}
							ticks={d.counts.map((_, h) => (h % 6 === 0 ? formatHour(h, h24) : ""))}
							tip={(h) => `${formatHour(h, h24)}: ${cell(h)}`}
						/>
						<CoverageNote of={d} />
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
}

export function WeekdayChart({ level = 3 }: { level?: 2 | 3 }) {
	const r = useRhythm();
	const q = useStat<Buckets>("weekday", { window: r.win });
	const b = q.data;
	const cell = (i: number) =>
		b ? `${playsText(b.counts[i])}${b.durationMs[i] ? `, ${duration(b.durationMs[i])}` : ""}` : "";
	return (
		<ChartFigure
			level={level}
			title={t("Day of the week")}
			summary={peakText(b?.counts, (i) => t("Busiest on {day}", { day: WEEKDAYS_LONG[i] }))}
			head={[t("Day"), t("Plays")]}
			rows={anyPlays(b) ? b?.counts.map((_, i) => [WEEKDAYS_LONG[i], cell(i)]) : undefined}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<div className="skeleton chart" />}>
				{(d) => (
					<>
						<HBars
							values={d.counts}
							labels={WEEKDAYS_SHORT}
							value={(i) => num(d.counts[i])}
							tip={(i) => `${WEEKDAYS_LONG[i]}: ${cell(i)}`}
						/>
						<CoverageNote of={d} />
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
}

/** Four fixed steps instead of opacity, so every cell is one of five solid colours. */
function level(count: number, max: number): number {
	if (count <= 0) return 0;
	return Math.min(4, Math.ceil((count / max) * 4));
}

/**
 * When the calendar is wider than the screen it scrolls, and it opens at the
 * newest week (right edge), so "now" is visible and you scroll back in time.
 */
function CalScroll({ children }: { children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	// Stays at the newest week while the layout settles (fonts, the facts wrapping), until you scroll it.
	const moved = useRef(false);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const toEnd = () => {
			if (!moved.current) el.scrollLeft = el.scrollWidth;
			// Only then a finger drawn sideways scrolls instead of reading.
			el.toggleAttribute("data-scrolls", el.scrollWidth > el.clientWidth + 1);
		};
		toEnd();
		const ro = new ResizeObserver(toEnd);
		ro.observe(el);
		if (el.firstElementChild) ro.observe(el.firstElementChild);
		return () => ro.disconnect();
	}, []);
	const touch = () => {
		moved.current = true;
	};
	return (
		<div className="cal-block" ref={ref} onPointerDown={touch} onWheel={touch} onKeyDown={touch}>
			{children}
		</div>
	);
}

/** Longest run of consecutive days with music. */
function longestRun(days: DayCount[]): number {
	let best = 0;
	let run = 0;
	for (const d of days) {
		run = !d.unknown && d.count > 0 ? run + 1 : 0;
		best = Math.max(best, run);
	}
	return best;
}

const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions) =>
	new Date(`${date}T00:00`).toLocaleDateString(LOCALE, opts);

const playsOn = (d: DayCount) => {
	const label = dayLabel(d.date, { weekday: "short", day: "numeric", month: "short" });
	return d.unknown ? t("{label}: not loaded", { label }) : `${label}: ${playsText(d.count)}`;
};

/** The cells, read day by day: with the arrow keys up and down through a week, left and right from week to week. */
function CalendarGrid({
	days,
	months,
	max,
	best,
}: {
	days: DayCount[];
	months: { col: number; label: string }[];
	max: number;
	/** Index of the biggest day. */
	best: number;
}) {
	const cells = (el: HTMLElement) => Array.from(el.querySelectorAll(".cal-grid > .cal-cell"));
	const read = useReadout({
		count: days.length,
		rest: best,
		top: best,
		tip: (i) => (days[i] ? playsOn(days[i]) : ""),
		height: (i) => (days[i].unknown ? 0 : days[i].count / max),
		column: 7,
		at: (el, x, y, now) => {
			const all = cells(el);
			const col = slotAt(
				x,
				cutsOf(
					all.filter((_, i) => i % 7 === 0),
					"x",
				),
				now === null ? null : Math.floor(now / 7),
			);
			const row = slotAt(y, cutsOf(all.slice(0, 7), "y"), now === null ? null : now % 7);
			return Math.min(all.length - 1, col * 7 + row);
		},
		anchor: (el, i) => {
			const r = cells(el)[i]?.getBoundingClientRect();
			return r ? { x: r.left + r.width / 2, y: r.top - 6 } : null;
		},
		scrolls: (el) => el.parentElement?.hasAttribute("data-scrolls") ?? false,
		reveal: (el, i) => cells(el)[i]?.scrollIntoView({ block: "nearest", inline: "nearest" }),
	});
	return (
		<>
			<CalScroll>
				<div className="cal readout" ref={read.ref} {...read.bind}>
					<div className="cal-months" aria-hidden="true">
						{months.map((m) => (
							<span key={`${m.col}${m.label}`} style={{ gridColumn: m.col + 1 }}>
								{m.label}
							</span>
						))}
					</div>
					<div className="cal-days" aria-hidden="true">
						<span>{WEEKDAYS_SHORT[0]}</span>
						<span />
						<span>{WEEKDAYS_SHORT[2]}</span>
						<span />
						<span>{WEEKDAYS_SHORT[4]}</span>
						<span />
						<span />
					</div>
					{/* The grid soaks in from your biggest day outward, once. */}
					<Enter className="cal-grid" aria-hidden="true" hold={1800} heavy>
						{days.map((d, i) => {
							const dist = Math.hypot(Math.floor(i / 7) - Math.floor(best / 7), (i % 7) - (best % 7));
							return (
								<span
									key={d.date}
									className={`cal-cell${d.unknown ? " is-unknown" : ""}${i === read.index ? " is-read" : ""}`}
									data-level={d.unknown ? undefined : level(d.count, max)}
									style={{ "--d": `${Math.round(dist * 32)}ms` } as React.CSSProperties}
									data-tip={playsOn(d)}
								/>
							);
						})}
					</Enter>
				</div>
				<span className="cal-legend" aria-hidden="true">
					{t("Less")}
					{[0, 1, 2, 3, 4].map((l) => (
						<span key={l} className="cal-cell" data-level={l} />
					))}
					{t("More")}
				</span>
			</CalScroll>
			{/* Outside the part that scrolls, or it would be cut off there. */}
			{read.value}
		</>
	);
}

/**
 * 26 whole weeks, Monday on top, newest week on the right. Cells use the
 * shared 14 px mark, so the grid keeps its size and the facts beside it
 * use the rest of the width.
 */
function Calendar({ heading = 3 }: { heading?: 2 | 3 }) {
	const q = useDaily<DayCount[]>(calendarDays(26));
	const H = heading === 2 ? "h2" : "h3";
	const id = useId();
	return (
		<div className="panel">
			<div className="panel-head">
				<H id={id}>{t("Last 26 weeks")}</H>
			</div>
			<ChartTitle.Provider value={id}>
				<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
					{(days) => {
						const max = Math.max(1, ...days.map((d) => d.count));
						const unknown = days.filter((d) => d.unknown).length;
						const active = days.filter((d) => !d.unknown && d.count > 0).length;
						const best = days.reduce((a, d) => (d.count > a.count ? d : a), days[0]);
						const bestDays = days.filter((d) => d.count === best.count).length;
						const run = longestRun(days);
						// Month label over the first week column that starts in that month.
						const months: { col: number; label: string }[] = [];
						for (let i = 0; i < days.length; i += 7) {
							const date = new Date(`${days[i].date}T00:00`);
							if (i === 0 || date.getDate() <= 7)
								months.push({ col: i / 7, label: dayLabel(days[i].date, { month: "short" }) });
						}
						// The first month is usually cut short; drop its label when the next one follows closely.
						if (months.length > 1 && months[1].col < 3) months.shift();
						return (
							<div className="cal-layout is-weeks">
								<CalendarGrid days={days} months={months} max={max} best={days.indexOf(best)} />
								<div className="cal-side">
									<p className="cal-side-head">{t("In these 26 weeks")}</p>
									<dl className="cal-facts">
										<div>
											<dt>{t("Days with music")}</dt>
											<dd>
												{num(active)} <small>{t("of {total}", { total: num(days.length - unknown) })}</small>
											</dd>
										</div>
										<div>
											<dt>{t("Longest run")}</dt>
											<dd>
												{num(run)} <small>{tn(run, "day", "days")}</small>
											</dd>
										</div>
										{best && best.count > 0 && (
											<div>
												<dt>{t("Biggest day")}</dt>
												<dd>
													{num(best.count)} <small>{tn(best.count, "play", "plays")}</small>
												</dd>
												<dd className="cal-fact-sub">
													{bestDays > 1
														? t("on {n} days", { n: num(bestDays) })
														: dayLabel(best.date, { weekday: "long", day: "numeric", month: "long" })}
												</dd>
											</div>
										)}
									</dl>
									{unknown > 0 && (
										<p className="note">{t("The oldest {n} days aren't loaded.", { n: num(unknown) })}</p>
									)}
								</div>
							</div>
						);
					}}
				</Loaded>
			</ChartTitle.Provider>
		</div>
	);
}

/**
 * The same 26 weeks as the calendar, summed per week and drawn as a trail:
 * weeks before the chosen period are dots, the period is the solid line.
 * Shares the calendar's query, so it costs no extra request.
 */
function WeekTrail({ level = 3 }: { level?: 2 | 3 }) {
	const q = useDaily<DayCount[]>(calendarDays(26));
	const { window: win, periodId } = useApp();
	const [weekStart] = useSetting("weekStart");
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
			{(days) => {
				// Each day joins the week it belongs to by date (and the "Week starts on" setting), not by
				// its position, so a short or shifted list can't move every week.
				const first = weekStart === "sunday" ? 0 : 1;
				const weeks: { date: string; start: number; end: number; count: number | undefined }[] = [];
				for (const day of days) {
					const d = new Date(`${day.date}T00:00`);
					const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() - first + 7) % 7));
					const last = weeks[weeks.length - 1];
					const week =
						last && last.start === start.getTime()
							? last
							: {
									date: day.date,
									start: start.getTime(),
									// Calendar arithmetic, so a week with a clock change still ends at midnight.
									end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7).getTime(),
									count: undefined as number | undefined,
								};
					if (week !== last) weeks.push(week);
					if (!day.unknown) week.count = (week.count ?? 0) + day.count;
				}
				const nowWeek = weeks.length - 1;
				const weekLabel = (i: number) =>
					t("Week of {date}", { date: dayLabel(weeks[i].date, { day: "numeric", month: "short" }) });
				const cell = (i: number) => {
					const c = weeks[i].count;
					if (c === undefined) return t("not loaded");
					return i === nowWeek ? t("{plays} so far", { plays: playsText(c) }) : playsText(c);
				};
				// The solid stretch is every week that overlaps the chosen period.
				const inside = weeks.map((w) => w.start < win.end && w.end > win.start);
				const solidFrom = inside.indexOf(true);
				const solidTo = inside.lastIndexOf(true);
				const counts = weeks.map((w) => w.count ?? 0);
				const ticks = weeks.map((w, i) =>
					i === 0 || new Date(`${w.date}T00:00`).getDate() <= 7 ? dayLabel(w.date, { month: "short" }) : "",
				);
				// The first month is usually cut short; drop its label when the next one follows closely.
				if (ticks.slice(1, 4).some(Boolean)) ticks[0] = "";
				return (
					<ChartFigure
						level={level}
						title={t("Week by week")}
						summary={peakText(counts, (i) =>
							t("Biggest week: {date}", { date: dayLabel(weeks[i].date, { day: "numeric", month: "short" }) }),
						)}
						head={[t("Week"), t("Plays")]}
						rows={weeks.map((_, i) => [weekLabel(i), cell(i)])}
					>
						<TrailLine
							values={weeks.map((w) => w.count)}
							solidFrom={solidFrom}
							solidTo={solidTo}
							running={nowWeek}
							ticks={ticks}
							tip={(i) => `${weekLabel(i)}: ${cell(i)}`}
						/>
						<p className="note">
							{weeks.length > 0 && win.start < weeks[0].start
								? t("The last 26 weeks. Your period ({period}) reaches further back, so all of them are in Mint.", {
										period: PERIOD_LABELS[periodId],
									})
								: solidFrom === solidTo
									? t("The last 26 weeks. The Mint point is the week of your chosen period ({period}).", {
											period: PERIOD_LABELS[periodId],
										})
									: t("The last 26 weeks. Mint marks the weeks of your chosen period ({period}).", {
											period: PERIOD_LABELS[periodId],
										})}{" "}
							{t("The newest week is still running.")}
						</p>
					</ChartFigure>
				);
			}}
		</Loaded>
	);
}

export function TimesView() {
	const ok = useSupports("hourly");
	return (
		<Page title={t("Listening times")}>
			{ok ? (
				<>
					<RhythmNote />
					<div className="two-col">
						<HourChart level={2} />
						<WeekdayChart level={2} />
					</div>
					<Calendar heading={2} />
					<WeekTrail level={2} />
				</>
			) : (
				<Unavailable what={t("listening times")} />
			)}
		</Page>
	);
}
