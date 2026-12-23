/**
 * "Your trail together", the showpiece of the artist page: one line from the first play to now.
 * What lies outside the chosen period is a dotted trail, the period is the solid Mint stretch with
 * the ring at its end. The line draws once; another period makes the stretch glide along it.
 * The moments on it (first play, 100th, strongest month, last) are named in the list below.
 */
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../app/state";
import { monthName, monthRange, monthYear, shortDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import type { ArtistDetail } from "../../shared/providers/types";
import {
	heightAt,
	inOrder,
	lastMonthRuns,
	type Moment,
	pieceOf,
	stepStart,
	stretchOf,
	type Trail,
	trailOf,
} from "./artist-core";
import { ChartFigure } from "./components/charts";
import { ago, num, plays, upTo } from "./components/format";
import { useReadout } from "./components/readout";
import { cutsBetween, slotAt } from "./components/readout-core";
import { Enter, useMotion } from "./fx/motion";
import { soleWinner } from "./winner";

/** "Sept 2026", or "Jul to Sept 2026" for a quarter. */
export function stepName(trail: Trail, i: number): string {
	const from = stepStart(trail, i);
	return trail.size === 1 ? monthYear(from) : monthRange(from, new Date(from.getFullYear(), from.getMonth() + 2, 1));
}

/** The last step and the last month while they still run and have plays, else -1. In an export that ended, neither grows. */
export function openEnd(d: Pick<ArtistDetail, "months" | "dataUntil">, trail: Trail): { step: number; month: number } {
	const step = trail.counts.length - 1;
	const month = d.months.length - 1;
	const open = trail.running && d.dataUntil === undefined;
	return {
		step: open && trail.counts[step] > 0 ? step : -1,
		month: open && lastMonthRuns(d) && d.months[month].count > 0 ? month : -1,
	};
}

export const soFar = (text: string, open: boolean) => (open ? t("{plays} so far", { plays: text }) : text);

interface Station extends Moment {
	label: string;
	value: string;
	sub?: string;
}

function stationsOf(d: ArtistDetail, trail: Trail, peak: number): (Station & { place: number })[] {
	const { firstPlayAt: first, lastPlayAt: last } = d;
	if (first === undefined || last === undefined) return [];
	const start: Station = {
		at: first,
		label: d.plays === 1 ? t("Only play so far") : d.startsWithData ? t("In your data since") : t("First heard"),
		value: shortDate(first),
		sub: d.firstTrack,
	};
	const out: Station[] = [];
	if (peak >= 0)
		out.push({
			at: stepStart(trail, peak).getTime(),
			place: peak,
			label: trail.size === 1 ? t("Strongest month") : t("Strongest quarter"),
			value: stepName(trail, peak),
			sub: plays(trail.counts[peak]),
		});
	for (const m of d.milestones ?? [])
		out.push({ at: m.at, label: t("Play number {n}", { n: num(m.n) }), value: shortDate(m.at), sub: m.track });
	const end: Station = { at: last, label: t("Last played"), value: ago(last), sub: d.lastTrack };
	return inOrder(trail, start, out, d.plays > 1 ? end : undefined);
}

type Stretch = [number, number] | null;
const GLIDE_MS = 550;

/** The chosen stretch on its way from the old period to the new one. */
export function useGlide(target: Stretch, motion: boolean): Stretch {
	const [now, setNow] = useState(target);
	const shown = useRef(target);
	const from = target?.[0];
	const to = target?.[1];
	useEffect(() => {
		const goal: Stretch = from === undefined || to === undefined ? null : [from, to];
		const put = (s: Stretch) => {
			shown.current = s;
			setNow(s);
		};
		// Coming from a period without this artist, the stretch grows out of its own end.
		const start = shown.current ?? (goal && [goal[1], goal[1]]);
		if (!motion || !goal || !start || (start[0] === goal[0] && start[1] === goal[1])) return put(goal);
		const begin = performance.now();
		let raf = requestAnimationFrame(function step(time) {
			const p = Math.min(1, Math.max(0, (time - begin) / GLIDE_MS));
			const e = 1 - (1 - p) ** 3;
			put(p === 1 ? goal : [start[0] + (goal[0] - start[0]) * e, start[1] + (goal[1] - start[1]) * e]);
			if (p < 1) raf = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(raf);
	}, [from, to, motion]);
	return motion ? now : target;
}

const H = 190;
const TOP = 36;
const BASE = 176;
const PAD = 14;

/** How much larger than usual the browser's text is set. */
export const textScale = (): number => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

/** Axis text: years on a long trail, months on a short one, as many as fit. */
function ticksOf(trail: Trail, x: (i: number) => number, scale: number): { i: number; text: string }[] {
	const n = trail.counts.length;
	const byYear = n * trail.size > 14;
	const room = (byYear ? 48 : 76) * scale;
	const out: { i: number; text: string }[] = [];
	const add = (i: number, text: string) => {
		const last = out[out.length - 1];
		if (last && x(i) - x(last.i) < room) {
			// The first step gives way to a whole year or month close behind it.
			if (out.length > 1 || last.i !== 0 || !byYear) return;
			out.pop();
		}
		out.push({ i, text });
	};
	for (let i = 0; i < n; i++) {
		const d = stepStart(trail, i);
		if (!byYear) add(i, i === 0 || d.getMonth() === 0 ? monthYear(d) : monthName(d));
		else if (i === 0 || d.getMonth() === 0) add(i, String(d.getFullYear()));
	}
	return out;
}

export function Line({
	trail,
	stretch,
	stations = [],
	peak,
	tip,
}: {
	trail: Trail;
	stretch: Stretch;
	stations?: (Station & { place: number })[];
	peak: number;
	/** A step in words. */
	tip: (i: number) => string;
}) {
	const { counts, running } = trail;
	const end = counts.length - 1;
	const max = Math.max(1, ...counts);
	const [W, setW] = useState(640);
	const scale = textScale();
	const x = (place: number) => PAD + (place * (W - 2 * PAD)) / end;
	const y = (v: number) => BASE - (v / max) * (BASE - TOP);
	const { ref, index, bind, value } = useReadout({
		count: counts.length,
		rest: peak >= 0 ? peak : end,
		top: peak,
		tip,
		height: (i) => counts[i] / max,
		at: (el, px, _y, now) =>
			slotAt(px - el.getBoundingClientRect().left, cutsBetween(counts.map((_, i) => [x(i), x(i)])), now),
		anchor: (el, i) => {
			const r = el.getBoundingClientRect();
			return { x: r.left + x(i), y: r.top + y(counts[i]) - 14 };
		},
	});
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const measure = () => el.clientWidth > 0 && setW(el.clientWidth);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, [ref]);
	const path = (from: number, to: number) =>
		pieceOf(counts, from, to)
			.map(([p, v], i) => `${i ? "L" : "M"}${x(p).toFixed(1)} ${y(v).toFixed(1)}`)
			.join("");
	// A step that still runs is reached by dots, so its low value doesn't read as a drop.
	const done = running ? end - 1 : end;
	const [from, to] = stretch ?? [end, end];
	const past = path(0, from);
	const later = stretch ? path(to, end) : "";
	const solid = stretch ? path(from, Math.min(to, done)) : "";
	const open = stretch ? path(Math.max(from, done), to) : "";
	const labelX = peak >= 0 ? Math.max(18, Math.min(W - 18, x(peak))) : 0;
	return (
		<div ref={ref} className="readout ot-line" {...bind}>
			<svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
				<line x1={PAD} x2={W - PAD} y1={BASE} y2={BASE} className="ot-base" />
				{past && <path d={past} className="ot-dots" />}
				{later && <path d={later} className="ot-dots" />}
				{solid && <path d={solid} className="ot-solid" />}
				{open && <path d={open} className="ot-dots is-on" />}
				{stations.map(({ label, place }) => (
					<circle
						key={label}
						cx={x(place)}
						cy={y(heightAt(counts, place))}
						r={5}
						className="ot-mark"
						style={{ "--at": x(place) / W } as CSSProperties}
					/>
				))}
				{stretch && (
					<g className="ot-ring" transform={`translate(${x(to)} ${y(heightAt(counts, to))})`}>
						<g>
							<circle r={9} />
							<circle r={3.5} className="ot-hole" />
						</g>
					</g>
				)}
				{peak >= 0 && index === null && (
					<text x={labelX} y={y(counts[peak]) - 16} textAnchor="middle" className="ot-value">
						{num(counts[peak])}
					</text>
				)}
				{index !== null && (
					<>
						<line x1={x(index)} x2={x(index)} y1={TOP - 12} y2={BASE} className="ot-cursor" />
						<g className="tl-read" transform={`translate(${x(index)} ${y(counts[index])})`}>
							<circle r={9} />
							<circle r={3.5} className="tl-hole" />
						</g>
					</>
				)}
			</svg>
			<div className="ot-ticks" aria-hidden="true">
				{ticksOf(trail, x, scale).map(({ i, text }) => (
					<span
						key={i}
						className={x(i) < 40 * scale ? "is-first" : x(i) > W - 40 * scale ? "is-last" : undefined}
						style={{ left: x(i) }}
					>
						{text}
					</span>
				))}
			</div>
			{value}
		</div>
	);
}

export function YourTrail({ d }: { d: ArtistDetail }) {
	const { window: win } = useApp();
	const motion = useMotion();
	const trail = trailOf(d);
	// With only one month there is no line to draw and none that stands out.
	const short = trail.counts.length === 1;
	const peak = short ? -1 : soleWinner(trail.counts);
	const stations = stationsOf(d, trail, peak);
	const open = openEnd(d, trail);
	const until = d.dataUntil ?? Date.now();
	const stretch = useGlide(stretchOf(trail, win, d.firstPlayAt ?? 0, Math.max(until, d.lastPlayAt ?? 0)), motion);
	const most =
		peak < 0
			? undefined
			: trail.size === 1
				? t("Most in {month}", { month: stepName(trail, peak) })
				: t("Most in the quarter {months}", { months: stepName(trail, peak) });
	const summary = [most, d.dataUntil !== undefined && upTo(d.dataUntil)].filter(Boolean).join(" · ");
	return (
		<ChartFigure
			level={2}
			title={t("Your trail together")}
			summary={summary || undefined}
			head={[t("Month"), t("Plays")]}
			rows={d.months.map((m, i) => [monthYear(new Date(`${m.key}-01T00:00`)), soFar(num(m.count), i === open.month)])}
		>
			<Enter className="your-trail" hold={2000}>
				{!short && (
					<Line
						trail={trail}
						stretch={stretch}
						stations={stations}
						peak={peak}
						tip={(i) => `${stepName(trail, i)}: ${soFar(plays(trail.counts[i]), i === open.step)}`}
					/>
				)}
				<ol className={`ot-stations${short ? " is-alone" : ""}`}>
					{stations.map((s, i) => (
						<li key={s.label} style={{ "--i": i } as CSSProperties}>
							<span className="ot-label">{s.label}</span>
							<span className="ot-when">{s.value}</span>
							{s.sub && <span className="ot-sub">{s.sub}</span>}
						</li>
					))}
				</ol>
			</Enter>
		</ChartFigure>
	);
}
