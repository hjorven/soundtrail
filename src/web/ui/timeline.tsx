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
	type Days,
	dayNumber,
	daysOf,
	dayTime,
	dotCounts,
	dotsFor,
	keyMove,
	moveBy,
	moveEdge,
	type Part,
	periodOf,
	type Reach,
	spanBetween,
	stepFor,
	ticksFor,
} from "./timeline-core";

/** Drawing every card, or asking an online source, is too much for every step of a drag: these follow on release. */
const ON_RELEASE = new Set<Page>(["share", "compare"]);
/** The part between the ends that can be taken hold of, also when the period is a single day. */
const GRIP = 24;
/** How far an end can be taken hold of, outwards. */
const EDGE = 28;
/** Less than this is a tap. */
const TAP = 4;
/** After the last key the period is chosen. */
const SETTLE_MS = 600;
/** Height of the line's strip, and its middle. */
const H = 28;

const monthName = new Intl.DateTimeFormat(LOCALE, { month: "short" });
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
	const { provider, providerId, window: win, setPeriod, tryPeriod, source } = useApp();
	const route = useRoute();
	const [weekStart] = useSetting("weekStart");
	const on = ANY_WINDOW_SOURCES.includes(providerId);
	const { first, days, waiting } = useHistory(on);

	const track = useRef<HTMLDivElement>(null);
	const grips = useRef<Partial<Record<Part, HTMLDivElement | null>>>({});
	const [width, setWidth] = useState(0);
	const today = dayNumber(Date.now());
	const from = first === undefined ? today : dayNumber(first);
	const reach = useMemo<Reach>(() => ({ from, to: today }), [from, today]);
	const show = on && from < today;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the line comes and goes with `show`
	useEffect(() => {
		const el = track.current;
		if (!el) return;
		const ro = new ResizeObserver(() => setWidth(el.clientWidth));
		ro.observe(el);
		setWidth(el.clientWidth);
		return () => ro.disconnect();
	}, [show]);

	// A whole past year on Share is no period of the bar, but it is a stretch of the line.
	const year = shareYear(route, providerId);
	const chosen = daysOf(year === null ? win : yearWindow(year), reach);
	const [held, setHeld] = useState<Days | null>(null);
	const [dragging, setDragging] = useState(false);
	const shown = held ?? chosen;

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
	const hold = (d: Days) => {
		setHeld(d);
		if (!live) return;
		getReady();
		next.current.id = periodOf(d, reach);
		if (!next.current.frame) next.current.frame = requestAnimationFrame(follow);
	};
	const choose = (d: Days) => {
		stop();
		setHeld(null);
		if (d.from === chosen.from && d.to === chosen.to && year !== null) return;
		leaveLink();
		setPeriod(periodOf(d, reach));
	};
	const letGo = () => {
		stop();
		setHeld(null);
		tryPeriod(null);
	};
	// Another page, or another source: nothing stays half chosen.
	const leave = useRef(letGo);
	leave.current = letGo;
	// biome-ignore lint/correctness/useExhaustiveDependencies: leaving is the event
	useEffect(() => () => leave.current(), [route.visit, providerId]);

	/* ---------- mouse and finger ---------- */
	const perDay = width / (reach.to - reach.from + 1);
	const x = (day: number) => (day - reach.from) * perDay;
	const left = x(shown.from);
	const right = x(shown.to + 1);
	// The ends are taken from outside, so a single day can be moved as a whole too.
	const grip = Math.max(GRIP, right - left);
	const gripLeft = (left + right - grip) / 2;
	const drag = useRef<{ part: Part | "new"; x: number; at: Days; moved: boolean; last: Days } | null>(null);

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
		clearTimeout(next.current.settle);
		drag.current = { part, x: e.clientX, at: shown, moved: false, last: shown };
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
					? moveBy(d.at, Math.round(by / perDay), reach)
					: moveEdge(d.at, d.part, (d.part === "from" ? d.at.from : d.at.to + 1) + by / perDay, reach, step, weekStart);
		if (to.from === d.last.from && to.to === d.last.to) return;
		d.last = to;
		hold(to);
	};
	const up = (e: PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		drag.current = null;
		setDragging(false);
		if (!d) return;
		if (d.moved) return choose(d.last);
		if (d.part !== "new") return held ? choose(held) : undefined;
		// A tap beside the period brings it there.
		const at = reach.from + (e.clientX - e.currentTarget.getBoundingClientRect().left) / perDay;
		const to = moveBy(d.at, Math.round(at - (d.at.from + d.at.to + 1) / 2), reach);
		if (to.from !== d.at.from) choose(to);
	};
	const cancel = () => {
		if (!drag.current) return;
		drag.current = null;
		setDragging(false);
		letGo();
	};

	/* ---------- keys ---------- */
	const key = (part: Part) => (e: React.KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === "Escape" && (held || drag.current)) {
			drag.current = null;
			setDragging(false);
			return letGo();
		}
		const to = keyMove(shown, part, e.key, reach);
		if (!to) return;
		e.preventDefault();
		if (to.from === shown.from && to.to === shown.to) return;
		hold(to);
		clearTimeout(next.current.settle);
		next.current.settle = window.setTimeout(() => choose(to), SETTLE_MS);
	};
	const blur = () => {
		if (held && !drag.current) choose(held);
	};

	const lastDay = days?.[days.length - 1]?.date;
	const counts = useMemo(() => {
		if (!width) return [];
		const n = dotsFor(reach, width);
		if (!days || !lastDay) return Array<number>(n).fill(0.2);
		const end = (dayNumber(new Date(`${lastDay}T00:00`).getTime()) - reach.from) / (reach.to - reach.from + 1);
		return dotCounts(days, reach, n).map((c, i) => (i / n > end ? undefined : c));
	}, [days, lastDay, reach, width]);
	// In rem, for a larger browser font.
	const ticks = useMemo(() => ticksFor(reach, width, 44), [reach, width]);

	if (!on || (!waiting && !show)) return null;
	const text = spanText(dayTime(shown.from), dayTime(shown.to));
	const n = shown.to - shown.from + 1;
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
								<div className="ruler-dots is-chosen" style={{ clipPath: `inset(0 ${width - right}px 0 ${left}px)` }}>
									<Dots counts={counts} width={width} />
								</div>
								<i className="ruler-start" style={{ transform: `translateX(${left}px)` }} />
								<i className="ruler-ring" style={{ transform: `translateX(${right}px)` }} />
								{ticks.map((tick) => (
									<span key={tick.day} className="ruler-tick" style={{ left: `${tick.at * 100}%` }} aria-hidden="true">
										{tick.year ? new Date(dayTime(tick.day)).getFullYear() : monthName.format(dayTime(tick.day))}
									</span>
								))}
								{slider("from", t("First day"), shown.from, fullDay.format(dayTime(shown.from)), {
									left: gripLeft - EDGE,
									width: EDGE,
								})}
								{slider("all", t("Whole period"), shown.from, text, { left: gripLeft, width: grip })}
								{slider("to", t("Last day"), shown.to, fullDay.format(dayTime(shown.to)), {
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
