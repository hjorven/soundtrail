/** Listening times: the day as a dial, weekdays, the 26-week calendar and the weekly trail. */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatShare, WEEKDAYS_LONG, WEEKDAYS_SHORT } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useQuery } from "../../../app/query/useQuery";
import { useApp } from "../../../app/state";
import { longDate, monthName, shortDate } from "../../../shared/i18n/dates";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { historySpan } from "../../../shared/providers/local/stored-span";
import {
	dateKey,
	periodLabel,
	periodWindow,
	rhythmWindow,
	spanText,
	windowDays,
} from "../../../shared/providers/periods";
import type { Buckets, DayCount } from "../../../shared/providers/types";
import { announce } from "../a11y";
import { Loaded } from "../components/basics";
import { Bars, ChartFigure, HBars, TrailLine } from "../components/charts";
import { duration, formatHour, num } from "../components/format";
import { cutsOf, useReadout } from "../components/readout";
import { slotAt } from "../components/readout-core";
import { CalendarShapes, HourShapes, WeekdayShapes } from "../components/shapes";
import { DATA_CHANGED, useDaily, useShownSpan, useStat, useSupports } from "../data";
import { Enter } from "../fx/motion";
import { HoldButton } from "../hold-button";
import { HourRing } from "../hour-ring";
import { CoverageNote, LoadTrail } from "../load-trail";
import { periodInside } from "../period-words";
import { Waits } from "../timeline";
import {
	beforeOf,
	type CalendarDay,
	calendarAsk,
	calendarOf,
	dayLevels,
	measuredDays,
	mintWeeks,
	onScaleOf,
	perWeekday,
	runningWeek,
	type Span,
	weekdayDays,
	weekdayOrder,
	weeksOf,
} from "../times-core";
import { MIN_FOR_WINNER, soleWinner } from "../winner";
import { isEmpty, Page, Unavailable } from "./shared";

/** From when to when an imported history reaches. Other sources answer up to now: null. */
function useSpan(): Span | null {
	const { providerId } = useApp();
	const [span, setSpan] = useState<Span | null>(null);
	const local = providerId === "local";
	useEffect(() => {
		if (!local) return setSpan(null);
		let live = true;
		const read = () =>
			historySpan().then(
				(s) => live && setSpan(s),
				// Without an answer the charts simply don't say where the data ends.
				() => {},
			);
		read();
		window.addEventListener(DATA_CHANGED, read);
		return () => {
			live = false;
			window.removeEventListener(DATA_CHANGED, read);
		};
	}, [local]);
	return span;
}

function useRhythm() {
	const { window: win } = useApp();
	return rhythmWindow(win);
}

/**
 * No play of the current online source is older than this. Asked once per visit and on its own: the
 * answer doesn't change, so the refresh every few minutes leaves it alone. stats.fm can't say.
 */
function useFirstPlay(off: boolean): number | undefined {
	const { provider, providerId, source, rank } = useApp();
	const summary = off || providerId === "local" || providerId === "statsfm" ? undefined : provider.summary;
	const ask = async (signal: AbortSignal) =>
		(await summary?.call(provider, { window: periodWindow("all-time"), rank, limit: 1, signal }))?.firstPlayAt ?? null;
	return useQuery(summary ? `first-play:${source}` : null, ask, { persist: false }).data ?? undefined;
}

/** The days in words that a short period is measured over, and how many: only those there is data for. */
function useMeasured(): { days: string; n: number } {
	const { win, widened } = useRhythm();
	const shown = useShownSpan(win);
	const span = useSpan();
	const since = useFirstPlay(!widened);
	const { start, end } = measuredDays(shown, { first: span?.counts ?? span?.first ?? since, last: span?.last });
	// Copies of different ages: no date fits them all.
	if (shown.mixed) return { days: t("some numbers are older"), n: windowDays(win) };
	return { days: spanText(start, end - 1), n: windowDays({ id: win.id, start, end }) };
}

/** The time before the measured one, on show while its button is held or on. */
interface Before {
	on: boolean;
	show: (on: boolean) => void;
	/** Its days in words. */
	text: string;
	hours: Buckets;
	weekdays: Buckets;
	/** How often it has each weekday. */
	days: number[];
}

/**
 * The same charts for the time before. Only where every play is on this device: a service hands out its
 * newest ones, and "before" would soon be a part of the truth. Undefined as well when the data doesn't
 * cover that time, or it holds too few plays to have a pattern.
 */
function useBefore(): Before | undefined {
	const { providerId, source, periodId } = useApp();
	const { win } = useRhythm();
	const own = providerId === "local" || providerId === "demo";
	const span = useSpan();
	const since = useFirstPlay(!own);
	const first = providerId === "local" ? (span?.counts ?? undefined) : since;
	const time = own ? beforeOf(win, { firstPlayAt: first, lastEntryAt: span?.last }) : undefined;
	const opts = { window: { id: win.id, ...(time ?? win) }, off: !time, part: "before" };
	const hours = useStat<Buckets>("hourly", opts);
	const weekdays = useStat<Buckets>("weekday", opts);
	// Another period starts with its own time again.
	const key = `${source}:${periodId}:${win.start}`;
	const [at, setAt] = useState<string | null>(null);
	if (!time || !hours.data || !weekdays.data) return undefined;
	if (hours.data.counts.reduce((a, v) => a + v, 0) < MIN_FOR_WINNER) return undefined;
	return {
		on: at === key && !hours.old && !weekdays.old,
		show: (on) => setAt(on ? key : null),
		text: spanText(time.start, time.end - 1),
		hours: hours.data,
		weekdays: weekdays.data,
		days: weekdayDays(time.start, time.end - 1),
	};
}

/** The line above the charts with the button for the time before. Both texts keep their room, so nothing below moves. */
function BeforeRow({ before }: { before: Before | undefined }) {
	const { periodId } = useApp();
	const { widened } = useRhythm();
	const measured = useMeasured();
	if (!before) return <RhythmNote />;
	const marks = widened ? measured.days : periodLabel(periodId);
	const show = (on: boolean) => {
		before.show(on);
		// The line above the button changes, and nobody hears that.
		announce(on ? t("Before: {days}.", { days: before.text }) : marks);
	};
	return (
		<div className="before-row">
			<div className={`before-notes${before.on ? " is-before" : ""}`}>
				<RhythmNote />
				<p className="note">
					{t("Before: {days}. The light marks: {period}. Hours compare as a share of all plays.", {
						days: before.text,
						period: marks,
					})}
				</p>
			</div>
			<HoldButton on={before.on} onChange={show}>
				{t("Show the time before")}
			</HoldButton>
		</div>
	);
}

/** Said once above both charts, not in each. */
export function RhythmNote() {
	const { periodId } = useApp();
	const r = useRhythm();
	const { days, n } = useMeasured();
	const note = (
		<p className="note">
			{r.widened
				? `${t("{period} is too short for a pattern.", { period: periodLabel(periodId) })} ${
						n === 1 ? t("Measured over 1 day: {days}.", { days }) : t("Measured over {n} days: {days}.", { n, days })
					}`
				: t("{period}, counted in plays.", { period: periodLabel(periodId) })}
		</p>
	);
	return <LoadTrail>{note}</LoadTrail>;
}

const playsText = (n: number) => tn(n, "{n} play", "{n} plays", num(n));

/** The line over a chart: its one winner, or why it has none. `tied` replaces the number of plays in a tie. */
function peakText(
	counts: number[] | undefined,
	winner: (i: number) => string,
	tied = (max: number) => playsText(max),
): string | undefined {
	const total = Math.round(counts?.reduce((a, v) => a + v, 0) ?? 0);
	if (!counts || total === 0) return undefined;
	const peak = soleWinner(counts);
	if (peak >= 0) return winner(peak);
	if (total < MIN_FOR_WINNER) return t("{plays}, too few for a pattern", { plays: playsText(total) });
	return t("Several tied at {plays}", { plays: tied(Math.max(...counts)) });
}

const anyPlays = (b: Buckets | undefined) => b?.counts.some((v) => v > 0);

/** level: 2 where the charts sit right under the page title, 3 under a shelf heading. ring: the dial instead of bars. */
export function HourChart({ level = 3, ring, before }: { level?: 2 | 3; ring?: boolean; before?: Before }) {
	const [h24] = useSetting("use24HourTime");
	const r = useRhythm();
	const q = useStat<Buckets>("hourly", { window: r.win });
	const b = before?.on ? before.hours : q.data;
	const total = b?.counts.reduce((a, v) => a + v, 0) || 1;
	const cell = (h: number) =>
		b ? `${playsText(b.counts[h])}${b.durationMs[h] ? `, ${duration(b.durationMs[h])}` : ""}` : "";
	return (
		<ChartFigure
			level={level}
			title={t("Time of day")}
			waiting={q.data === undefined && q.status === "loading"}
			summary={peakText(b?.counts, (h) =>
				b?.approx
					? t("Busiest around {hour}", { hour: formatHour(h, h24) })
					: t("Busiest at {hour}", { hour: formatHour(h, h24) }),
			)}
			head={[t("Hour"), before?.on ? t("Plays before") : t("Plays")]}
			rows={anyPlays(b) ? b?.counts.map((_, h) => [formatHour(h, h24), cell(h)]) : undefined}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<HourShapes ring={ring} />}>
				{(d) => (
					<>
						{ring ? (
							<HourRing
								counts={(b ?? d).counts}
								marks={before?.on ? d.counts : undefined}
								label={(h) => formatHour(h, h24)}
								value={(h) => playsText((b ?? d).counts[h])}
								share={(h) => formatShare((b ?? d).counts[h] / total)}
								tip={(h) => `${formatHour(h, h24)}: ${cell(h)}`}
							/>
						) : (
							<Bars
								values={d.counts}
								labels={d.counts.map((_, h) => formatHour(h, h24))}
								ticks={d.counts.map((_, h) => (h % 6 === 0 ? formatHour(h, h24) : ""))}
								tip={(h) => `${formatHour(h, h24)}: ${cell(h)}`}
							/>
						)}
						{d.approx && <p className="note">{t("These hours are approximate and can be off by one hour.")}</p>}
						<CoverageNote of={d} />
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
}

/** "20.0" under "20.3", so the column lines up. */
const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Plays per weekday, on average for each of its days: a month with five Tuesdays and four Sundays
 * would otherwise call Tuesday the strongest just for coming up more often. The table has the totals.
 */
export function WeekdayChart({ level = 3, before }: { level?: 2 | 3; before?: Before }) {
	const [weekStart] = useSetting("weekStart");
	const r = useRhythm();
	const span = useSpan();
	const q = useStat<Buckets>("weekday", { window: r.win });
	const chosen = q.data;
	// All time has no start of its own, and an account can be younger than the period.
	const since = useFirstPlay(!chosen);
	// The days have to be those of the numbers on screen, also while another period loads.
	const { start, end } = q.span ?? r.win;
	const first = Math.max(
		start,
		span?.counts ?? span?.first ?? 0,
		since !== undefined && since < end ? since : 0,
		chosen?.coverage?.since ?? 0,
	);
	const chosenDays = first > 0 ? weekdayDays(first, Math.min(end - 1, span?.last ?? end)) : undefined;
	// A morning counts as a whole day here, so by noon today can still turn the order around.
	const today = !!chosenDays && dateKey(Math.min(end - 1, span?.last ?? end - 1)) === dateKey(Date.now());
	const b = before?.on ? before.weekdays : chosen;
	const days = before?.on ? before.days : chosenDays;
	const order = weekdayOrder(weekStart);
	const averages = (of: Buckets | undefined, on: number[] | undefined) =>
		perWeekday(of?.counts ?? [], on ?? Array(7).fill(1));
	const { avg, bars } = averages(b, days);
	const marks = before?.on ? onScaleOf(averages(chosen, chosenDays).avg, { avg, bars }) : undefined;
	const shown = order.map((i) => bars[i] ?? 0);
	const mean = (i: number) => (avg[i] ? oneDecimal.format(avg[i]) : "0");
	const cell = (i: number) => {
		if (!b) return "";
		const total = `${playsText(b.counts[i])}${b.durationMs[i] ? `, ${duration(b.durationMs[i])}` : ""}`;
		return days ? `${t("{n} a day", { n: mean(i) })}, ${total}` : total;
	};
	return (
		<ChartFigure
			level={level}
			title={t("Day of the week")}
			waiting={q.data === undefined && q.status === "loading"}
			summary={peakText(
				b && shown,
				(i) => t("Busiest on {day}", { day: WEEKDAYS_LONG[order[i]] }),
				() => (days ? t("{n} a day", { n: oneDecimal.format(Math.max(...avg)) }) : playsText(Math.max(...avg))),
			)}
			head={[t("Day"), before?.on ? t("Plays before") : t("Plays")]}
			rows={anyPlays(b) ? order.map((i) => [WEEKDAYS_LONG[i], cell(i)]) : undefined}
		>
			<Loaded q={q} empty={(d) => d.counts.every((v) => v === 0)} skeleton={<WeekdayShapes />}>
				{(d) => (
					<>
						<HBars
							values={shown}
							marks={marks && order.map((i) => marks[i] ?? 0)}
							labels={order.map((i) => WEEKDAYS_SHORT[i])}
							value={(k) => (days ? mean(order[k]) : num((b ?? d).counts[order[k]]))}
							tip={(k) => `${WEEKDAYS_LONG[order[k]]}: ${cell(order[k])}`}
						/>
						{days && (
							<p className="note">
								{t("Average plays per day.")}
								{today && ` ${t("Today is still running.")}`}
							</p>
						)}
						<CoverageNote of={d} />
					</>
				)}
			</Loaded>
		</ChartFigure>
	);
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
function longestRun(days: CalendarDay[]): number {
	let best = 0;
	let run = 0;
	for (const d of days) {
		run = !d.unknown && d.count > 0 ? run + 1 : 0;
		best = Math.max(best, run);
	}
	return best;
}

const dateOf = (day: string) => new Date(`${day}T00:00`);
const dayAndDate = (d: DayCount) => shortDate(dateOf(d.date), { year: "never", weekday: "short" });

const playsOn = (d: CalendarDay) => {
	const label = dayAndDate(d);
	if (d.outside) return t("{label}: no data", { label });
	return d.unknown ? t("{label}: not loaded", { label }) : `${label}: ${playsText(d.count)}`;
};

/** The days both charts below show, and what there is to say about where the data begins or ends. */
function useCalendar() {
	const [weekStart] = useSetting("weekStart");
	const span = useSpan();
	const { days, old } = calendarAsk(weekStart, span);
	const q = useDaily<DayCount[]>(days);
	const show = (d: DayCount[]) => calendarOf(d, weekStart, span);
	const edges = (d: CalendarDay[]) => {
		if (!span || !(old || d.some((x) => x.outside))) return undefined;
		const begins = d[0].outside && t("Your data begins on {date}.", { date: longDate(span.first) });
		// An older history can end with the last day of a week: then no day after it says so.
		const ends = (old || d[d.length - 1].outside) && t("Your data ends on {date}.", { date: longDate(span.last) });
		return [begins, ends].filter(Boolean).join(" ");
	};
	return { q, old, show, edges, weekStart };
}

/** The cells, read day by day: with the arrow keys up and down through a week, left and right from week to week. */
function CalendarGrid({
	days,
	months,
	best,
}: {
	days: CalendarDay[];
	months: { col: number; label: string }[];
	/** Index of the biggest day. */
	best: number;
}) {
	const [weekStart] = useSetting("weekStart");
	const names = weekdayOrder(weekStart).map((i) => WEEKDAYS_SHORT[i]);
	const max = Math.max(1, ...days.map((d) => d.count));
	const level = dayLevels(days.map((d) => d.count));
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
						<span>{names[0]}</span>
						<span />
						<span>{names[2]}</span>
						<span />
						<span>{names[4]}</span>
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
									data-level={d.unknown ? undefined : level(d.count)}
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
 * 26 whole weeks, the first day of the week on top, newest week on the right. Cells use the
 * shared 14 px mark, so the grid keeps its size and the facts beside it
 * use the rest of the width.
 */
function Calendar({ heading = 3 }: { heading?: 2 | 3 }) {
	const { q, old, show, edges } = useCalendar();
	const rows = show(q.data ?? []).filter((d) => !d.unknown);
	return (
		<ChartFigure
			level={heading}
			title={old ? t("Last 26 weeks with data") : t("Last 26 weeks")}
			waiting={q.data === undefined && q.status === "loading"}
			head={[t("Day"), t("Plays")]}
			rows={rows.some((d) => d.count > 0) ? rows.map((d) => [dayAndDate(d), playsText(d.count)]) : undefined}
		>
			<Loaded q={q} empty={isEmpty} skeleton={<CalendarShapes />}>
				{(data) => {
					const days = show(data);
					const edge = edges(days);
					const unknown = days.filter((d) => d.unknown).length;
					const notLoaded = days.filter((d) => d.unknown && !d.outside).length;
					const active = days.filter((d) => !d.unknown && d.count > 0).length;
					const best = days.reduce((a, d) => (d.count > a.count ? d : a), days[0]);
					const bestDays = days.filter((d) => d.count === best.count).length;
					const run = longestRun(days);
					// Month label over the first week column that starts in that month.
					const months: { col: number; label: string }[] = [];
					for (let i = 0; i < days.length; i += 7) {
						const date = dateOf(days[i].date);
						if (i === 0 || date.getDate() <= 7) months.push({ col: i / 7, label: monthName(date) });
					}
					// The first month is usually cut short; drop its label when the next one follows closely.
					if (months.length > 1 && months[1].col < 3) months.shift();
					return (
						<div className="cal-layout is-weeks">
							<CalendarGrid days={days} months={months} best={days.indexOf(best)} />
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
											{num(run)}
											{"\u00a0"}
											<small>{tn(run, "day", "days")}</small>
										</dd>
									</div>
									{best && best.count > 0 && (
										<div>
											<dt>{t("Biggest day")}</dt>
											<dd>
												{num(best.count)}
												{"\u00a0"}
												<small>{tn(best.count, "play", "plays")}</small>
											</dd>
											<dd className="cal-fact-sub">
												{bestDays > 1
													? t("on {n} days", { n: num(bestDays) })
													: longDate(dateOf(best.date), { year: "never", weekday: "long" })}
											</dd>
										</div>
									)}
								</dl>
								{edge && <p className="note">{edge}</p>}
								{notLoaded > 0 && (
									<p className="note">
										{tn(
											notLoaded,
											"The oldest day isn't loaded.",
											"The oldest {n} days aren't loaded.",
											num(notLoaded),
										)}
									</p>
								)}
							</div>
						</div>
					);
				}}
			</Loaded>
		</ChartFigure>
	);
}

/**
 * The same 26 weeks as the calendar, summed per week and drawn as a trail:
 * weeks before the chosen period are dots, the period is the solid line.
 * Shares the calendar's query, so it costs no extra request.
 */
function WeekTrail({ level = 3 }: { level?: 2 | 3 }) {
	const { q, old, show, edges, weekStart } = useCalendar();
	const { window: win, periodId } = useApp();
	return (
		<Loaded q={q} empty={isEmpty} skeleton={<div className="skeleton chart" />}>
			{(data) => {
				const days = show(data);
				const edge = edges(days);
				const weeks = weeksOf(days, weekStart);
				const lastDay = days[days.length - 1];
				// A week the data ends in isn't running: nothing more comes.
				const running = old || lastDay.outside ? -1 : runningWeek(weeks);
				const weekLabel = (i: number) =>
					t("Week of {date}", { date: shortDate(dateOf(weeks[i].date), { year: "never" }) });
				const cell = (i: number) => {
					const c = weeks[i].count;
					if (c === undefined) return edge ? t("no data") : t("not loaded");
					return i === running ? t("{plays} so far", { plays: playsText(c) }) : playsText(c);
				};
				// The solid stretch is every week that overlaps the chosen period.
				const mint = mintWeeks(weeks, win);
				const period = periodInside(periodLabel(periodId));
				const says = {
					all: () => t("Your period ({period}) reaches further back, so all of them are in Mint.", { period }),
					one: () => t("The Mint point is the week of your chosen period ({period}).", { period }),
					some: () => t("Mint marks the weeks of your chosen period ({period}).", { period }),
					before: () => t("Your chosen period ({period}) lies before them.", { period }),
					none: () => undefined,
				}[mint.says]();
				const note = [
					old ? t("The last 26 weeks with data.") : t("The last 26 weeks."),
					says,
					running >= 0 && t("The newest week is still running."),
					// An older copy, shown while the source doesn't answer.
					running < 0 && !edge && t("Counted up to {date}.", { date: longDate(dateOf(lastDay.date)) }),
					edge,
				];
				const counts = weeks.map((w) => w.count ?? 0);
				const ticks = weeks.map((w, i) => (i === 0 || dateOf(w.date).getDate() <= 7 ? monthName(dateOf(w.date)) : ""));
				// The first month is usually cut short; drop its label when the next one follows closely.
				if (ticks.slice(1, 4).some(Boolean)) ticks[0] = "";
				return (
					<ChartFigure
						level={level}
						title={t("Week by week")}
						summary={peakText(counts, (i) =>
							t("Biggest week: {date}", { date: shortDate(dateOf(weeks[i].date), { year: "never" }) }),
						)}
						head={[t("Week"), t("Plays")]}
						rows={weeks.map((_, i) => [weekLabel(i), cell(i)])}
					>
						<TrailLine
							values={weeks.map((w) => w.count)}
							solidFrom={mint.from}
							solidTo={mint.to}
							running={running}
							ticks={ticks}
							tip={(i) => `${weekLabel(i)}: ${cell(i)}`}
						/>
						<p className="note">{note.filter(Boolean).join(" ")}</p>
					</ChartFigure>
				);
			}}
		</Loaded>
	);
}

/** The two charts of a pattern, and the way to the time before. */
function Rhythm() {
	const before = useBefore();
	return (
		<>
			<BeforeRow before={before} />
			<div className="two-col has-ring">
				<HourChart level={2} ring before={before} />
				<WeekdayChart level={2} before={before} />
			</div>
		</>
	);
}

export function TimesView() {
	const ok = useSupports("hourly");
	return (
		<Page title={t("Listening times")}>
			{ok ? (
				<>
					<Rhythm />
					<Waits always>
						<Calendar heading={2} />
						<WeekTrail level={2} />
					</Waits>
				</>
			) : (
				<Unavailable what={t("listening times")} />
			)}
		</Page>
	);
}
