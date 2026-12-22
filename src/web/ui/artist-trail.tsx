/**
 * "Your trail together", the showpiece of the artist page: one line from the first play to now.
 * What lies outside the chosen period is a dotted trail, the period is the solid Mint stretch with
 * the ring at its end. The line draws once; another period makes the stretch glide along it.
 * The moments on it (first play, 100th, strongest month, last) are named in the list below.
 */
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../app/state";
import { LOCALE, t } from "../../shared/i18n/i18n";
import type { ArtistDetail } from "../../shared/providers/types";
import { heightAt, pieceOf, placeOf, stepStart, stretchOf, type Trail, trailOf } from "./artist-core";
import { ChartFigure } from "./components/charts";
import { ago, num, plays, upTo } from "./components/format";
import { Enter, useMotion } from "./fx/motion";
import { pluck } from "./sound";
import { soleWinner } from "./winner";

const MONTH = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "numeric" });
/** "Sept.": written as in "Sept. 2026", which some languages shorten differently on its own. */
const monthOnly = (d: Date) => MONTH.formatToParts(d).find((p) => p.type === "month")?.value ?? "";

/** "Sept 2026", or "Jul – Sept 2026" for a quarter. */
function stepName(trail: Trail, i: number): string {
	const from = stepStart(trail, i);
	if (trail.size === 1) return MONTH.format(from);
	return MONTH.formatRange(from, new Date(from.getFullYear(), from.getMonth() + 2, 1));
}

function dayName(at: number): string {
	return new Date(at).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

interface Station {
	at: number;
	/** Where on the trail, when that isn't simply its moment. */
	place?: number;
	label: string;
	value: string;
	sub?: string;
}

function stationsOf(d: ArtistDetail, trail: Trail, peak: number): Station[] {
	const { firstPlayAt: first, lastPlayAt: last } = d;
	if (first === undefined || last === undefined) return [];
	const out: Station[] = [
		{
			at: first,
			label: d.plays === 1 ? t("Only play so far") : d.startsWithData ? t("In your data since") : t("First heard"),
			value: dayName(first),
			sub: d.firstTrack,
		},
	];
	if (peak >= 0)
		out.push({
			at: stepStart(trail, peak).getTime(),
			place: peak,
			label: trail.size === 1 ? t("Strongest month") : t("Strongest quarter"),
			value: stepName(trail, peak),
			sub: plays(trail.counts[peak]),
		});
	for (const m of d.milestones ?? [])
		out.push({ at: m.at, label: t("Play number {n}", { n: num(m.n) }), value: dayName(m.at), sub: m.track });
	if (d.plays > 1) out.push({ at: last, label: t("Last played"), value: ago(last), sub: d.lastTrack });
	// By their place, so the list reads like the line: from left to right.
	const placeIn = (s: Station) => s.place ?? placeOf(trail, s.at);
	return out
		.map((s, i) => ({ s, i }))
		.sort((a, b) => placeIn(a.s) - placeIn(b.s) || a.i - b.i)
		.map((x) => x.s);
}

type Stretch = [number, number] | null;
const GLIDE_MS = 550;

/** The chosen stretch on its way from the old period to the new one. */
function useGlide(target: Stretch, motion: boolean): Stretch {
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

/** Axis text: years on a long trail, months on a short one, as many as fit. */
function ticksOf(trail: Trail, x: (i: number) => number): { i: number; text: string }[] {
	const n = trail.counts.length;
	const byYear = n * trail.size > 14;
	const room = byYear ? 48 : 76;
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
		if (!byYear) add(i, i === 0 || d.getMonth() === 0 ? MONTH.format(d) : monthOnly(d));
		else if (i === 0 || d.getMonth() === 0) add(i, String(d.getFullYear()));
	}
	return out;
}

function Line({
	trail,
	stretch,
	stations,
	peak,
	at,
	onPoint,
}: {
	trail: Trail;
	stretch: Stretch;
	stations: Station[];
	peak: number;
	/** The step being read. */
	at: number | null;
	onPoint: (i: number | null) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	const [W, setW] = useState(640);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const measure = () => el.clientWidth > 0 && setW(el.clientWidth);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const { counts, running } = trail;
	const end = counts.length - 1;
	const max = Math.max(1, ...counts);
	const x = (place: number) => PAD + (place * (W - 2 * PAD)) / end;
	const y = (v: number) => BASE - (v / max) * (BASE - TOP);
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
	const point = (e: React.PointerEvent) => {
		const r = e.currentTarget.getBoundingClientRect();
		const i = Math.round(((e.clientX - r.left - PAD) / (r.width - 2 * PAD)) * end);
		const next = Math.max(0, Math.min(end, i));
		if (next === at) return;
		onPoint(next);
		if (e.pointerType === "mouse") pluck(counts[next] / max);
	};
	const labelX = peak >= 0 ? Math.max(18, Math.min(W - 18, x(peak))) : 0;
	return (
		<div ref={box} className="ot-line" aria-hidden="true">
			<svg
				viewBox={`0 0 ${W} ${H}`}
				width={W}
				height={H}
				aria-hidden="true"
				onPointerMove={point}
				onPointerDown={point}
				onPointerLeave={() => onPoint(null)}
				onPointerCancel={() => onPoint(null)}
			>
				<line x1={PAD} x2={W - PAD} y1={BASE} y2={BASE} className="ot-base" />
				{past && <path d={past} className="ot-dots" />}
				{later && <path d={later} className="ot-dots" />}
				{solid && <path d={solid} className="ot-solid" />}
				{open && <path d={open} className="ot-dots is-on" />}
				{stations.map((s) => {
					const place = s.place ?? placeOf(trail, s.at);
					return (
						<circle
							key={s.label}
							cx={x(place)}
							cy={y(heightAt(counts, place))}
							r={5}
							className="ot-mark"
							style={{ "--at": x(place) / W } as CSSProperties}
						/>
					);
				})}
				{stretch && (
					<g className="ot-ring" transform={`translate(${x(to)} ${y(heightAt(counts, to))})`}>
						<g>
							<circle r={9} />
							<circle r={3.5} className="ot-hole" />
						</g>
					</g>
				)}
				{peak >= 0 && at === null && (
					<text x={labelX} y={y(counts[peak]) - 16} textAnchor="middle" className="ot-value">
						{num(counts[peak])}
					</text>
				)}
				{at !== null && (
					<>
						<line x1={x(at)} x2={x(at)} y1={TOP - 12} y2={BASE} className="ot-cursor" />
						<circle cx={x(at)} cy={y(counts[at])} r={5} className="ot-read" />
					</>
				)}
			</svg>
			<div className="ot-ticks">
				{ticksOf(trail, x).map(({ i, text }) => (
					<span
						key={i}
						className={x(i) < 40 ? "is-first" : x(i) > W - 40 ? "is-last" : undefined}
						style={{ left: x(i) }}
					>
						{text}
					</span>
				))}
			</div>
		</div>
	);
}

export function YourTrail({ d }: { d: ArtistDetail }) {
	const { window: win } = useApp();
	const motion = useMotion();
	const [at, setAt] = useState<number | null>(null);
	const trail = trailOf(d);
	// With only one month there is no line to draw and none that stands out.
	const short = trail.counts.length === 1;
	const peak = short ? -1 : soleWinner(trail.counts);
	const stations = stationsOf(d, trail, peak);
	const until = d.dataUntil ?? Date.now();
	const stretch = useGlide(stretchOf(trail, win, d.firstPlayAt ?? 0, Math.max(until, d.lastPlayAt ?? 0)), motion);
	const read = at !== null && at < trail.counts.length ? at : null;
	const most =
		peak < 0
			? undefined
			: trail.size === 1
				? t("Most in {month}", { month: stepName(trail, peak) })
				: t("Most in the quarter {months}", { months: stepName(trail, peak) });
	const summary =
		read !== null
			? `${stepName(trail, read)}: ${plays(trail.counts[read])}`
			: [most, d.dataUntil !== undefined && upTo(d.dataUntil)].filter(Boolean).join(" · ");
	return (
		<ChartFigure
			level={2}
			title={t("Your trail together")}
			summary={summary || undefined}
			head={[t("Month"), t("Plays")]}
			rows={d.months.map((m) => [MONTH.format(new Date(`${m.key}-01T00:00`)), num(m.count)])}
		>
			<Enter className="your-trail" hold={2000}>
				{!short && <Line trail={trail} stretch={stretch} stations={stations} peak={peak} at={read} onPoint={setAt} />}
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
