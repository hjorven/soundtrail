/**
 * The time ruler: the whole history on one line, at the top of every page with a period. Dots are
 * the plays, larger where there were more. The chosen period is the solid line that ends in the
 * ring. Drag it, drag one of its ends, or draw a new one, and the page below follows.
 *
 * While dragging, the period is only tried (`tryPeriod`): the address and the saved choice change
 * once, on release. The page gets the next period when it has drawn the last one, so the ruler
 * stays with the finger however long the history is.
 */
import {
	type CSSProperties,
	memo,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { health } from "../../app/query/cache";
import { StayOnChosen, useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import { ANY_WINDOW_SOURCES, type PeriodId, periodWindow, spanText, yearWindow } from "../../shared/providers/periods";
import type { PlayTimeline, Summary } from "../../shared/providers/types";
import { SrOnly } from "./components/basics";
import { num } from "./components/format";
import { useStat, useTimeline } from "./data";
import { leaveLink, shareYear, useRoute } from "./route";
import type { Page } from "./shell/routes";
import {
	allDaysOf,
	type Days,
	dayNumber,
	daysOf,
	dayTime,
	dotCounts,
	dotsFor,
	firstOnRuler,
	keyMove,
	moveBy,
	moveEdge,
	type Part,
	periodOf,
	type Reach,
	spanBetween,
	stepFor,
	ticksFor,
	wholeMonths,
} from "./timeline-core";

/** Drawing every card, or asking an online source, is too much for every step of a drag: these follow on release. */
const ON_RELEASE = new Set<Page>(["share", "compare"]);
/** The part between the ends that can be taken hold of, also when the period is a single day. */
const GRIP = 24;
/** How far an end can be taken hold of, outwards. */
const EDGE = 28;
/** The ring itself, which is drawn outside the period. */
const RING = 14;
/** Less than this is a tap, and a hand that trembles changes nothing. */
const TAP = 6;
/** After the last key the period is chosen. */
const SETTLE_MS = 600;
/** Height of the line's strip, and its middle. */
const H = 28;
/** Room for the name of a month or year, at a browser font of 16 px. */
const TICK = 44;

const monthYear = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "numeric" });
/** "Sept.", as in the dates beside it: on its own German shortens it to "Sep". */
const monthName = (at: number) => monthYear.formatToParts(at).find((p) => p.type === "month")?.value ?? "";
const fullDay = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** From when the ruler reaches: the first play, as far as the source knows it. */
function useHistory(on: boolean): { first?: number; days?: PlayTimeline["days"]; waiting: boolean } {
	const own = useTimeline();
	const all = useMemo(() => periodWindow("all-time"), []);
	const online = useStat<Summary>("summary", { window: all, off: !on || own.supported });
	const q = own.supported ? own : online;
	const waiting = on && q.data === undefined && q.status !== "error";
	return { first: q.data?.firstPlayAt, days: own.data?.days, waiting };
}

/** The plays as a row of dots. Drawn twice: quiet for everything, and bright for the chosen part. */
const Dots = memo(function Dots({ counts, width }: { counts: (number | undefined)[]; width: number }) {
	const most = Math.max(1, ...counts.map((c) => c ?? 0));
	const step = width / counts.length;
	return (
		<svg width={width} height={H} aria-hidden="true">
			{counts.map((c, i) =>
				// Without a number the data has ended: nothing is not the same as silence.
				c === undefined ? null : <circle key={i} cx={(i + 0.5) * step} cy={H / 2} r={1 + (3.5 * c) / most} />,
			)}
		</svg>
	);
});

/**
 * A part of a page that needn't follow every step of a drag: with `always` it waits for the
 * release, otherwise only while it is out of sight.
 */
export function Waits({ always, children }: { always?: boolean; children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	const [seen, setSeen] = useState(true);
	useEffect(() => {
		if (always || !ref.current) return;
		const io = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1].isIntersecting));
		io.observe(ref.current);
		return () => io.disconnect();
	}, [always]);
	if (always) return <StayOnChosen>{children}</StayOnChosen>;
	return (
		<div ref={ref}>
			<StayOnChosen on={!seen}>{children}</StayOnChosen>
		</div>
	);
}

export function TimeRuler() {
	const { provider, providerId, window: win, setPeriod, tryPeriod, trying, source } = useApp();
	const route = useRoute();
	const [weekStart] = useSetting("weekStart");
	const on = ANY_WINDOW_SOURCES.includes(providerId);
	const { first, days, waiting } = useHistory(on);

	const track = useRef<HTMLDivElement>(null);
	const grips = useRef<Partial<Record<Part, HTMLDivElement | null>>>({});
	const [{ width, room }, setSize] = useState({ width: 0, room: TICK });
	const today = dayNumber(Date.now());
	const from = first === undefined ? today : dayNumber(first);
	const reach = useMemo<Reach>(() => ({ from, to: today }), [from, today]);
	const show = on && from < today;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the line comes and goes with `show`
	useEffect(() => {
		const el = track.current;
		if (!el) return;
		// The names grow with the browser's font, and so does the height of the line.
		const measure = () => {
			const font = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
			setSize({ width: el.clientWidth, room: (TICK * font) / 16 });
		};
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		measure();
		return () => ro.disconnect();
	}, [show]);

	// A whole past year on Share is no period of the bar, but it is a stretch of the line.
	const year = shareYear(route, providerId);
	// While a period is tried, `win` is that one. What it is measured against is the one before.
	const kept = useRef(win);
	if (!trying) kept.current = win;
	const span = year === null ? kept.current : yearWindow(year);
	const chosen = daysOf(span, reach);
	// The page counts from the first day of its period, also where no plays are yet: so does the text.
	const named = allDaysOf(span, reach);
	const before = named.to < reach.from;
	const [held, setHeld] = useState<Days | null>(null);
	const [dragging, setDragging] = useState(false);
	/** All of the period lies before the first play: there is nothing to mark on the line. */
	const outside = before && !held;
	const shown = held ?? (before ? firstOnRuler(named, reach) : chosen);
	/** The same as `held`, for events that come before the next render. */
	const holding = useRef<Days | null>(null);
	/** Whole months that were moved to the end of the line, where they aren't whole. */
	const pushed = useRef<(Days & { months: number }) | null>(null);
	const monthsIn = (d: Days) => {
		const p = pushed.current;
		return wholeMonths(d) || (p?.from === d.from && p.to === d.to ? p.months : 0);
	};
	const keepMonths = (d: Days, months: number) => {
		if (months && !wholeMonths(d)) pushed.current = { ...d, months };
	};

	const drag = useRef<{
		part: Part | "new";
		x: number;
		at: Days;
		months: number;
		moved: boolean;
		last: Days;
	} | null>(null);

	/* ---------- the page follows ---------- */
	const live = providerId !== "lastfm" && !ON_RELEASE.has(route.page);
	const next = useRef<{ id: PeriodId | null; frame: number; settle: number }>({ id: null, frame: 0, settle: 0 });
	const stop = () => {
		cancelAnimationFrame(next.current.frame);
		clearTimeout(next.current.settle);
		next.current = { id: null, frame: 0, settle: 0 };
	};
	const follow = () => {
		const n = next.current;
		n.frame = 0;
		if (n.id === null) return;
		if (health((key) => key.startsWith(`web:${source}:`)).pending) {
			n.frame = requestAnimationFrame(follow);
			return;
		}
		tryPeriod(n.id);
		n.id = null;
	};
	const getReady = () => {
		if (live) void provider.getReady?.();
	};
	const setHold = (d: Days | null) => {
		holding.current = d;
		setHeld(d);
	};
	const hold = (d: Days) => {
		setHold(d);
		if (!live) return;
		getReady();
		next.current.id = periodOf(d, reach);
		if (!next.current.frame) next.current.frame = requestAnimationFrame(follow);
	};
	const letGo = () => {
		stop();
		drag.current = null;
		setDragging(false);
		setHold(null);
		tryPeriod(null);
	};
	const choose = (d: Days) => {
		// The same days again: "This year" stays this year, and grows with tomorrow.
		if (!before && d.from === chosen.from && d.to === chosen.to) return letGo();
		stop();
		setHold(null);
		leaveLink();
		setPeriod(periodOf(d, reach));
	};
	// Another page, or another source: nothing stays half chosen. Before the focus moves to the new
	// page's heading, because losing it chooses what is held.
	const leave = useRef(letGo);
	leave.current = letGo;
	// biome-ignore lint/correctness/useExhaustiveDependencies: leaving is the event
	useLayoutEffect(() => () => leave.current(), [route.visit, providerId]);

	/* ---------- mouse and finger ---------- */
	const perDay = width / (reach.to - reach.from + 1);
	const x = (day: number) => (day - reach.from) * perDay;
	const left = x(shown.from);
	const right = x(shown.to + 1);
	// The ends are taken from outside, so a single day can be moved as a whole too.
	const grip = Math.max(GRIP, right - left);
	const gripLeft = (left + right - grip) / 2;
	const down = (e: PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0 || !e.isPrimary) return;
		const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
		const all = shown.from <= reach.from && shown.to >= reach.to;
		let part: Part | "new" = "new";
		if (px >= gripLeft && px <= gripLeft + grip) part = all ? "new" : "all";
		else if (px < gripLeft && px >= gripLeft - EDGE) part = "from";
		else if (px > gripLeft && px <= gripLeft + grip + EDGE) part = "to";
		// On a full line the ends lie at its edges, and a finger lands inside.
		if (all && px < EDGE) part = "from";
		if (all && px > width - EDGE) part = "to";
		if (outside) part = "new";
		clearTimeout(next.current.settle);
		drag.current = { part, x: e.clientX, at: shown, months: monthsIn(shown), moved: false, last: shown };
		e.currentTarget.setPointerCapture(e.pointerId);
		grips.current[part === "new" ? "all" : part]?.focus({ preventScroll: true });
		e.preventDefault();
	};
	const move = (e: PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d) return;
		const by = e.clientX - d.x;
		if (!d.moved && Math.abs(by) < TAP) return;
		if (!d.moved) setDragging(true);
		d.moved = true;
		const step = stepFor(perDay);
		const begin = reach.from + (d.x - e.currentTarget.getBoundingClientRect().left) / perDay;
		const to =
			d.part === "new"
				? spanBetween(begin, begin + by / perDay, reach, step, weekStart)
				: d.part === "all"
					? moveBy(d.at, Math.round(by / perDay), reach, d.months)
					: moveEdge(d.at, d.part, (d.part === "from" ? d.at.from : d.at.to + 1) + by / perDay, reach, step, weekStart);
		if (to.from === d.last.from && to.to === d.last.to) return;
		d.last = to;
		if (d.part === "all") keepMonths(to, d.months);
		hold(to);
	};
	const up = (e: PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		drag.current = null;
		setDragging(false);
		if (!d) return;
		if (d.moved) return choose(d.last);
		const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
		// Next to the end of the line the handle covers all that is left: a tap past the ring means that place.
		const past =
			(d.part === "to" && width - right < EDGE && px > right + RING) ||
			(d.part === "from" && left < EDGE && px < left - RING);
		if (d.part !== "new" && !past) return held ? choose(held) : undefined;
		// A tap beside the period brings it there.
		const at = reach.from + px / perDay;
		const to = moveBy(d.at, Math.round(at - (d.at.from + d.at.to + 1) / 2), reach, d.months);
		keepMonths(to, d.months);
		if (outside || to.from !== d.at.from) choose(to);
	};
	const cancel = () => {
		if (drag.current) letGo();
	};

	/* ---------- keys ---------- */
	const key = (part: Part) => (e: React.KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === "Escape" && (held || drag.current)) return letGo();
		const months = monthsIn(shown);
		let to = keyMove(shown, part, e.key, reach, months);
		if (!to) return;
		e.preventDefault();
		if (outside) {
			// The first step brings it onto the line. Further back there is nothing.
			if (["ArrowLeft", "ArrowDown", "PageDown"].includes(e.key)) return;
			if (e.key !== "End") to = shown;
		} else if (to.from === shown.from && to.to === shown.to) return;
		if (part === "all" && !e.key.startsWith("Arrow")) keepMonths(to, months);
		const last = to;
		hold(to);
		clearTimeout(next.current.settle);
		next.current.settle = window.setTimeout(() => choose(last), SETTLE_MS);
	};
	const blur = () => {
		if (holding.current && !drag.current) choose(holding.current);
	};

	const lastDay = days?.[days.length - 1]?.date;
	const counts = useMemo(() => {
		if (!width) return [];
		const n = dotsFor(reach, width);
		if (!days || !lastDay) return Array<number>(n).fill(0.2);
		const end = (dayNumber(new Date(`${lastDay}T00:00`).getTime()) - reach.from) / (reach.to - reach.from + 1);
		return dotCounts(days, reach, n).map((c, i) => (i / n > end ? undefined : c));
	}, [days, lastDay, reach, width]);
	const ticks = useMemo(() => ticksFor(reach, width, room), [reach, width, room]);

	if (!on || (!waiting && !show)) return null;
	const { from: firstDay, to: lastOne } = held ?? named;
	const text = spanText(dayTime(firstDay), dayTime(lastOne));
	const n = lastOne - firstDay + 1;
	const slider = (part: Part, label: string, now: number, says: string, style: CSSProperties) => (
		<div
			ref={(el) => {
				grips.current[part] = el;
			}}
			className={`ruler-grip is-${part}`}
			role="slider"
			tabIndex={0}
			aria-label={label}
			aria-describedby="ruler-keys"
			aria-valuemin={0}
			aria-valuemax={reach.to - reach.from}
			aria-valuenow={now - reach.from}
			aria-valuetext={says}
			style={style}
			onKeyDown={key(part)}
			onBlur={blur}
		/>
	);
	return (
		<section className="ruler" aria-label={t("Time ruler")}>
			{show ? (
				<>
					<p className="ruler-text">
						<strong>{text}</strong> <span>{tn(n, "{n} day", "{n} days", num(n))}</span>
					</p>
					<div
						ref={track}
						className={`ruler-line${dragging ? " is-held" : ""}`}
						onPointerEnter={getReady}
						onFocus={getReady}
						onPointerDown={down}
						onPointerMove={move}
						onPointerUp={up}
						onPointerCancel={cancel}
					>
						{width > 0 && (
							<>
								<div className="ruler-dots">
									<Dots counts={counts} width={width} />
								</div>
								{!outside && (
									<>
										<div
											className="ruler-dots is-chosen"
											style={{ clipPath: `inset(0 ${width - right}px 0 ${left}px)` }}
										>
											<Dots counts={counts} width={width} />
										</div>
										<i className="ruler-start" style={{ transform: `translateX(${left}px)` }} />
										<i className="ruler-ring" style={{ transform: `translateX(${right}px)` }} />
									</>
								)}
								{ticks.map((tick) => (
									<span key={tick.day} className="ruler-tick" style={{ left: `${tick.at * 100}%` }} aria-hidden="true">
										{tick.year ? new Date(dayTime(tick.day)).getFullYear() : monthName(dayTime(tick.day))}
									</span>
								))}
								{!outside &&
									slider("from", t("First day"), shown.from, fullDay.format(dayTime(firstDay)), {
										left: gripLeft - EDGE,
										width: EDGE,
									})}
								{slider("all", t("Whole period"), shown.from, text, {
									left: outside ? 0 : gripLeft,
									width: outside ? GRIP : grip,
								})}
								{!outside &&
									slider("to", t("Last day"), shown.to, fullDay.format(dayTime(lastOne)), {
										left: gripLeft + grip,
										width: EDGE,
									})}
							</>
						)}
					</div>
					<SrOnly>
						<span id="ruler-keys">
							{t("Arrow keys move it by a day, Page Up and Page Down by a month or by its own length.")}
						</span>
					</SrOnly>
				</>
			) : null}
		</section>
	);
}
