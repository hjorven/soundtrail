/**
 * Home's showpiece: every play of the period is a dot, and the same dots order themselves by date,
 * by hour or by artist. One artist is Mint and can be followed through all three.
 *
 * Decisions:
 * - The dots appear once, in the order they were played, when they first come into view. After that
 *   they only move as an answer: another order or another artist. Another period brings other plays,
 *   so its dots appear anew instead of pretending to be the old ones.
 * - Weak devices and "animations off" get the finished picture.
 * - The order buttons are Paper: Mint means the artist here.
 * - With one play per dot, pointing at a dot names the play. Beyond that a dot stands for several,
 *   and a column says its exact number, also one with too few plays for a dot.
 * - A canvas, because 2,000 elements would be slow. Its words are in the line above it, in the
 *   slider's value for screen readers, and in the table.
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { LANG, LOCALE, t, tn } from "../../shared/i18n/i18n";
import type { DateUnit, DotOrder, PlayDots } from "../../shared/providers/local/plays";
import { Choice, Loaded } from "./components/basics";
import { ChartFigure } from "./components/charts";
import { formatHour, num, plays } from "./components/format";
import { ChartTitle, mouseMoved } from "./components/readout";
import { useStat } from "./data";
import { type DotLayout, nearestDot, stackDots, stageHeight, stepColumn, stepDot } from "./dots-core";
import { useLite, useMotion } from "./fx/motion";

/** More dots than this and they get too small to be told apart. */
const MOST = 2000;
const MOST_ON_PHONES = 1200;
const PHONE = "(max-width: 560px)";

/** Room for the names under the columns, in rem. */
const FOOT_REM = 1.75;
/** The dots appear over this time, one after the other; each grows for POP_MS. */
const APPEAR_MS = 1000;
const POP_MS = 220;
/** To another order: each dot travels MOVE_MS, the last one starts after SPREAD_MS. */
const MOVE_MS = 650;
const SPREAD_MS = 450;
/** A finger covers a dot: it may miss by this much (px). */
const FINGER = 18;
/** Sideways travel that makes a touch a reading instead of a scroll. */
const SLOP = 6;
/** Free space between two names under the columns (px). */
const MARK_GAP = 6;

const DOT = "#737a75";
const MINT = "#2ce5a0";
const PAPER = "#f3f5f2";
const MIST = "#a7b0ab";

const ORDERS: DotOrder[] = ["date", "hour", "artist"];

/** What already appeared during this visit: coming back shows it finished. */
const appeared = new Set<string>();
/** The order and the artist picked during this visit, for coming back from another page. */
const picked: { order: DotOrder; artist: string | null } = { order: "date", artist: null };

function usePhone(): boolean {
	const [on, setOn] = useState(() => matchMedia(PHONE).matches);
	useEffect(() => {
		const mq = matchMedia(PHONE);
		const update = () => setOn(mq.matches);
		mq.addEventListener("change", update);
		return () => mq.removeEventListener("change", update);
	}, []);
	return on;
}

const thisYear = (ms: number) => new Date(ms).getFullYear() === new Date().getFullYear();

/** A date column by its full name, for the line above the dots and the table. */
function dateName(ms: number, unit: DateUnit): string {
	const d = new Date(ms);
	const year = thisYear(ms) ? undefined : "numeric";
	if (unit === "day") return d.toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", year });
	if (unit === "week")
		return t("Week from {date}", { date: d.toLocaleDateString(LOCALE, { day: "numeric", month: "short", year }) });
	if (unit === "month") return d.toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
	return String(d.getFullYear());
}

/** The same in as few letters as possible, for under the columns. */
function dateMark(ms: number, unit: DateUnit, columns: number): string {
	const d = new Date(ms);
	if (unit === "year") return String(d.getFullYear());
	if (unit === "month")
		return d.toLocaleDateString(LOCALE, columns > 12 ? { month: "short", year: "2-digit" } : { month: "short" });
	if (unit === "day" && columns <= 7) return d.toLocaleDateString(LOCALE, { weekday: "short" });
	return d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

export function EveryPlay() {
	const phone = usePhone();
	const q = useStat<PlayDots>("playDots", { limit: phone ? MOST_ON_PHONES : MOST });
	return (
		<Loaded
			q={q}
			empty={(d) => d.plays === 0}
			// The tiles above say that nothing was played.
			emptyText={null}
			skeleton={<div className="skeleton dots-skeleton" />}
		>
			{(d) => <Dots of={d} />}
		</Loaded>
	);
}

function Dots({ of: d }: { of: PlayDots }) {
	const { source, window: win } = useApp();
	const [h24] = useSetting("use24HourTime");
	const [wanted, setOrder] = useState(picked.order);
	const [name, setName] = useState(picked.artist);
	// One day is one column: nothing to order by date.
	const order = wanted === "date" && d.dates.length < 2 ? "hour" : wanted;
	// The picked artist stays over a change of period, as long as they have a column there.
	const artist = Math.max(0, d.artists.indexOf(name ?? ""));
	const counts = d.counts[order];

	const text = useMemo(() => {
		const column = (c: number): string =>
			order === "date"
				? dateName(d.dates[c], d.unit)
				: order === "hour"
					? formatHour(c, h24)
					: (d.artists[c] ?? t("All others"));
		return {
			column,
			mark: (c: number): string =>
				order === "date"
					? dateMark(d.dates[c], d.unit, d.dates.length)
					: order === "hour"
						? c % 6 === 0
							? formatHour(c, h24)
							: ""
						: column(c),
			dot: (i: number): string | null => {
				const p = d.single?.[i];
				if (!p) return null;
				const day = dateName(p.at, "day");
				const time = new Date(p.at).toLocaleTimeString(LOCALE, {
					hour: "numeric",
					minute: "2-digit",
					hour12: LANG !== "de" && !h24,
				});
				return `${day}, ${time} · ${p.song} · ${p.artist}`;
			},
		};
	}, [d, order, h24]);

	const title =
		d.each === 1
			? tn(d.plays, "{n} play, one dot", "{n} plays, one dot each", num(d.plays))
			: t("{n} plays, one dot for every {each}", { n: num(d.plays), each: num(d.each) });
	const orders: { value: DotOrder; label: string }[] = [
		{ value: "date", label: t("Date") },
		{ value: "hour", label: t("Time of day") },
		{ value: "artist", label: t("Artist") },
	];
	return (
		<ChartFigure
			level={2}
			title={title}
			head={[orders.find((o) => o.value === order)?.label ?? "", t("Plays")]}
			rows={counts.map((n, c) => [text.column(c), num(n)])}
		>
			<Choice
				variant="segmented"
				className="dots-order"
				legend={t("Order by")}
				value={order}
				onChange={(to) => {
					picked.order = to;
					setOrder(to);
				}}
				options={d.dates.length < 2 ? orders.slice(1) : orders}
			/>
			<Stage
				d={d}
				// Its own id for "has appeared": the plays of a running period grow over the day.
				id={`${source}|${win.id}|${win.start}`}
				order={order}
				artist={artist}
				text={text}
				rest={`${plays(d.counts.artist[artist])} · ${d.artists[artist]}`}
			/>
			<Choice
				variant="chips"
				className="dots-artists"
				legend={t("Follow an artist")}
				value={d.artists[artist]}
				onChange={(to) => {
					picked.artist = to;
					setName(to);
				}}
				options={d.artists.map((a) => ({ value: a, label: a, title: a }))}
			/>
		</ChartFigure>
	);
}

interface Words {
	column(c: number): string;
	mark(c: number): string;
	/** Null when a dot is more than one play. */
	dot(i: number): string | null;
}

/** What is on the canvas right now, between two renders. */
interface Scene {
	at: Float32Array;
	pitch: number;
	/** How far each dot has grown, or null when all are there. */
	grown: ((dot: number) => number) | null;
	raf: number;
	/** What was laid out last. */
	d?: PlayDots;
	width: number;
}

const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const smooth = (x: number) => {
	const c = Math.min(1, Math.max(0, x));
	return c * c * (3 - 2 * c);
};

function Stage({
	d,
	id,
	order,
	artist,
	text,
	rest,
}: {
	d: PlayDots;
	id: string;
	order: DotOrder;
	artist: number;
	text: Words;
	rest: string;
}) {
	const box = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const scene = useRef<Scene>({ at: new Float32Array(), pitch: 0, grown: null, raf: 0, width: 0 });
	const touch = useRef<{ x: number; y: number; reading: boolean } | null>(null);
	const light = useLite();
	const motion = useMotion() && !light;
	const title = useContext(ChartTitle);
	const [width, setWidth] = useState(0);
	/** What is pointed at: a dot, or a column where a dot is several plays. It belongs to one picture. */
	const [read, setReading] = useState<{ i: number; d: PlayDots; order: DotOrder } | null>(null);
	const setRead = (i: number | null) => setReading(i === null ? null : { i, d, order });
	const [seen, setSeen] = useState(false);
	const dots = d.columns.date.length;
	const height = useMemo(
		() =>
			stageHeight(
				ORDERS.map((o) => ({ column: d.columns[o], columns: d.counts[o].length })),
				Math.max(1, width),
			),
		[d, width],
	);
	// A dot stays the same play in every order, a column doesn't.
	const hot = read && read.d === d && (d.single || read.order === order) ? read.i : null;
	const columnOf = (i: number) => (d.single ? d.columns[order][i] : i);

	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const measure = () => setWidth(el.clientWidth);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	useEffect(() => {
		const el = box.current;
		if (!el || !("IntersectionObserver" in window)) return setSeen(true);
		const io = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && setSeen(true), {
			threshold: 0.4,
		});
		io.observe(el);
		return () => io.disconnect();
	}, []);

	const layout: DotLayout = useMemo(
		() =>
			stackDots(
				d.columns[order],
				d.counts[order].length,
				(i) => d.columns.artist[i] === artist,
				Math.max(1, width),
				height,
			),
		[d, order, artist, width, height],
	);

	const paint = () => {
		const el = canvas.current;
		const c = el?.getContext("2d");
		if (!el || !c || !width) return;
		const { at, pitch, grown } = scene.current;
		const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		const foot = Math.round(FOOT_REM * rem);
		const scale = Math.min(3, window.devicePixelRatio || 1);
		if (el.width !== Math.round(width * scale) || el.height !== Math.round((height + foot) * scale)) {
			el.width = Math.round(width * scale);
			el.height = Math.round((height + foot) * scale);
			el.style.height = `${height + foot}px`;
		}
		c.setTransform(scale, 0, 0, scale, 0, 0);
		c.clearRect(0, 0, width, height + foot);
		const r = pitch * 0.39;
		for (const mint of [false, true]) {
			c.fillStyle = mint ? MINT : DOT;
			c.beginPath();
			for (let i = 0; i < dots; i++) {
				if ((d.columns.artist[i] === artist) !== mint) continue;
				const size = grown ? r * grown(i) : r;
				if (size <= 0) continue;
				c.moveTo(at[i * 2] + size, at[i * 2 + 1]);
				c.arc(at[i * 2], at[i * 2 + 1], size, 0, 2 * Math.PI);
			}
			c.fill();
		}
		const { slot, stacks } = layout;
		// Played, but too little for a dot: a flat mark, so the column doesn't look empty.
		c.fillStyle = DOT;
		d.counts[order].forEach((n, i) => {
			if (n > 0 && !stacks[i].length && !grown) c.fillRect((i + 0.5) * slot - 3, height - 2, Math.min(6, slot), 2);
		});
		const column = hot === null ? -1 : columnOf(hot);
		if (hot !== null && d.single) {
			c.strokeStyle = PAPER;
			c.lineWidth = 2;
			c.beginPath();
			c.arc(at[hot * 2], at[hot * 2 + 1], r + 2.5, 0, 2 * Math.PI);
			c.stroke();
		} else if (column >= 0) {
			c.fillStyle = PAPER;
			c.fillRect(column * slot + 1, height + 2, slot - 2, 2);
		}
		// From the right, so the newest date always has its mark; what would touch the next one is left out.
		c.font = `600 ${0.75 * rem}px Figtree, Arial, sans-serif`;
		c.textAlign = "center";
		const marks = d.counts[order].map((_, i) => (order === "artist" ? cut(c, text.mark(i), slot - 8) : text.mark(i)));
		// Dates stand at even steps; hours already do, and every artist has a name.
		const widest = Math.max(...marks.map((m) => c.measureText(m).width));
		const every = order === "date" ? Math.max(1, Math.ceil((widest + 10) / slot)) : 1;
		let free = Number.POSITIVE_INFINITY;
		for (let i = marks.length - 1; i >= 0; i -= every) {
			const mark = marks[i];
			if (!mark) continue;
			const half = c.measureText(mark).width / 2;
			const x = Math.max(half, Math.min(width - half, (i + 0.5) * slot));
			// The first and the last one are moved into the picture, closer to their neighbour.
			if (x + half + MARK_GAP > free) continue;
			free = x - half;
			c.fillStyle = i === column ? PAPER : MIST;
			c.fillText(mark, x, height + foot - 0.4 * rem);
		}
	};
	const latest = useRef(paint);
	latest.current = paint;

	// Lays the dots out: they appear, travel, or are simply there.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the layout holds everything that decides where dots go
	useLayoutEffect(() => {
		if (!width) return;
		const s = scene.current;
		cancelAnimationFrame(s.raf);
		const known = s.d === d;
		const sized = s.width === width;
		const waiting = known && s.grown !== null;
		const from = s.at;
		const pitch = s.pitch;
		s.d = d;
		s.width = width;
		const there = () => {
			s.at = layout.at;
			s.pitch = layout.pitch;
			s.grown = null;
		};
		if (!motion) {
			appeared.add(id);
			there();
			return latest.current();
		}
		if (!known || waiting) {
			there();
			// `known`: this period is on screen already and only got new plays (or a phone was turned).
			if (appeared.has(id)) return latest.current();
			s.grown = () => 0;
			if (!seen) return latest.current();
			const began = performance.now();
			const step = (now: number) => {
				const past = now - began;
				const done = past >= APPEAR_MS + POP_MS;
				s.grown = done ? null : (i) => easeOut((past - (APPEAR_MS * i) / dots) / POP_MS);
				if (done) appeared.add(id);
				latest.current();
				if (!done) s.raf = requestAnimationFrame(step);
			};
			s.raf = requestAnimationFrame(step);
			return () => cancelAnimationFrame(s.raf);
		}
		if (!sized || from.length !== layout.at.length) {
			there();
			return latest.current();
		}
		const began = performance.now();
		const at = new Float32Array(from.length);
		const step = (now: number) => {
			const past = now - began;
			const done = past >= MOVE_MS + SPREAD_MS;
			if (done) there();
			else {
				s.pitch = pitch + (layout.pitch - pitch) * smooth(past / (MOVE_MS + SPREAD_MS));
				for (let i = 0; i < dots; i++) {
					const k = smooth((past - (SPREAD_MS * i) / dots) / MOVE_MS);
					at[i * 2] = from[i * 2] + (layout.at[i * 2] - from[i * 2]) * k;
					at[i * 2 + 1] = from[i * 2 + 1] + (layout.at[i * 2 + 1] - from[i * 2 + 1]) * k;
				}
				s.at = at;
			}
			latest.current();
			if (!done) s.raf = requestAnimationFrame(step);
		};
		s.raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(s.raf);
	}, [layout, motion, seen, id]);
	// What is read, and the words: drawn anew without moving anything.
	// biome-ignore lint/correctness/useExhaustiveDependencies: paint reads the rest itself
	useEffect(() => {
		latest.current();
	}, [hot, text]);
	useEffect(() => {
		void document.fonts?.ready.then(() => latest.current());
	}, []);

	/** The dot under a point; with several plays per dot, the column. */
	const find = (e: React.PointerEvent, finger: boolean): number | null => {
		const el = canvas.current;
		if (!el) return null;
		const r = el.getBoundingClientRect();
		const x = e.clientX - r.left;
		if (!d.single) {
			return Math.max(0, Math.min(layout.stacks.length - 1, Math.floor(x / layout.slot)));
		}
		const i = nearestDot(layout.at, x, e.clientY - r.top, Math.max(layout.pitch * 1.5, finger ? FINGER : 0));
		return i < 0 ? null : i;
	};
	const newest = () =>
		d.single
			? (layout.stacks.filter((s) => s.length > 0).pop()?.[0] ?? 0)
			: d.counts[order].reduce((last, n, c) => (n > 0 ? c : last), 0);
	const say = (i: number): string => {
		const c = columnOf(i);
		const column = `${text.column(c)}: ${plays(d.counts[order][c])}`;
		const dot = text.dot(i);
		return dot ? `${dot}. ${column}` : column;
	};
	const onKeyDown = (e: React.KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key === "Escape" && hot !== null) {
			e.preventDefault();
			return setRead(null);
		}
		const from = hot ?? newest();
		const to = d.single ? stepDot(e.key, layout.stacks, from) : stepColumn(e.key, layout.stacks.length, from);
		if (to === null) return;
		e.preventDefault();
		setRead(to);
	};
	const shown = hot ?? newest();
	return (
		<>
			<p className="dots-line">{hot === null ? rest : (text.dot(hot) ?? say(hot))}</p>
			<div
				ref={box}
				className="dots"
				role="slider"
				tabIndex={0}
				aria-labelledby={title}
				aria-valuemin={1}
				aria-valuemax={d.counts[order].length}
				aria-valuenow={columnOf(shown) + 1}
				aria-valuetext={say(shown)}
				onPointerDown={(e) => {
					if (e.pointerType !== "mouse") touch.current = { x: e.clientX, y: e.clientY, reading: false };
				}}
				onPointerMove={(e) => {
					if (e.pointerType === "mouse") {
						if (mouseMoved(e)) setRead(find(e, false));
						return;
					}
					const from = touch.current;
					if (!from) return;
					const dx = Math.abs(e.clientX - from.x);
					if (!from.reading && (dx < SLOP || dx <= Math.abs(e.clientY - from.y))) return;
					from.reading = true;
					setRead(find(e, true));
				}}
				onPointerUp={(e) => {
					if (e.pointerType === "mouse" || !touch.current) return;
					touch.current = null;
					setRead(find(e, true));
				}}
				onPointerCancel={() => {
					touch.current = null;
				}}
				onPointerLeave={(e) => {
					if (e.pointerType === "mouse") setRead(null);
				}}
				onFocus={(e) => {
					if (e.target.matches(":focus-visible")) setRead(newest());
				}}
				onBlur={() => setRead(null)}
				onKeyDown={onKeyDown}
			>
				<canvas ref={canvas} />
			</div>
		</>
	);
}

/** A name shortened to fit under its column. */
function cut(c: CanvasRenderingContext2D, name: string, room: number): string {
	if (c.measureText(name).width <= room) return name;
	const letters = [...name];
	while (letters.length > 1 && c.measureText(`${letters.join("").trimEnd()}…`).width > room) letters.pop();
	return `${letters.join("").trimEnd()}…`;
}
