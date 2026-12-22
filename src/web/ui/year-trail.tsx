/**
 * The year as twelve months on one winding path, each dot sized by plays (concept 09).
 *
 * The ring walks the year once: every month appears as the line reaches it, then the ring glides
 * back to the biggest one, and only then is it named. After that the ring is yours: tap a month,
 * drag it along the trail, or use the slider below. What hasn't happened yet stays dotted.
 */
import { type PointerEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import { LOCALE, t } from "../../shared/i18n/i18n";
import { plays } from "./components/format";
import { useMotion } from "./fx/motion";
import { soleWinner } from "./winner";
import { lastMonth, TRAIL_LENGTH, TRAIL_PATH, trailAt, trailMonth, trailPoint } from "./year-core";

// Month names from Intl in the UI language ("Jan" / "Jan.", "March" / "März").
const monthName = (m: number, month: "short" | "long") => new Date(2026, m, 1).toLocaleDateString(LOCALE, { month });
const MONTHS = Array.from({ length: 12 }, (_, m) => monthName(m, "short"));
export const MONTHS_LONG = Array.from({ length: 12 }, (_, m) => monthName(m, "long"));

const WAIT_MS = 250;
const WALK_MS = 1450;
const GLIDE_MS = 500;
/** A tap this near to a month (in units of the drawing) means the month, not "next slide". */
const NEAR = 40;

const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2);

/** A "biggest month" needs every month, and no second one with as many plays. */
export const biggestMonth = (months: (number | undefined)[]): number =>
	months.every((m) => m !== undefined) ? soleWinner(months as number[]) : -1;

export function YearTrail({
	months,
	year,
	dataUntil,
	begins = 0,
}: {
	months: (number | undefined)[];
	year: number;
	dataUntil?: number;
	/** The month the data begins in (0 to 11): the ones before it aren't months without music. */
	begins?: number;
}) {
	const motion = useMotion();
	const known = months.map((m) => m ?? 0);
	const now = new Date();
	const calendar = now.getFullYear() === year ? now.getMonth() : 11;
	const last = lastMonth(year, dataUntil, now);
	const first = Math.max(
		begins,
		months.findIndex((m) => m !== undefined),
	);
	const peak = biggestMonth(months);
	const max = Math.max(1, ...known);
	const [at, setAt] = useState(peak >= 0 ? peak : last);
	/** The month the line has reached; null once the walk is over. */
	const [walk, setWalk] = useState<number | null>(motion ? first : null);
	const [touched, setTouched] = useState(false);
	const line = useRef<SVGPathElement>(null);
	const ring = useRef<SVGCircleElement>(null);
	const held = useRef(false);
	const from = trailAt(first);

	const draw = useCallback(
		(lineTo: number, ringAt: number) => {
			line.current?.setAttribute("stroke-dasharray", `0 ${from} ${Math.max(0.01, lineTo - from)} ${TRAIL_LENGTH}`);
			const p = trailPoint(ringAt);
			ring.current?.setAttribute("cx", String(p.x));
			ring.current?.setAttribute("cy", String(p.y));
		},
		[from],
	);

	const walking = walk !== null && motion;
	const goal = useRef(at);
	goal.current = at;
	useLayoutEffect(() => {
		if (!walking) draw(trailAt(last), trailAt(at));
	}, [walking, at, last, draw]);
	useLayoutEffect(() => {
		if (!walking) {
			setWalk(null);
			return;
		}
		const end = trailAt(last);
		const back = trailAt(goal.current);
		// A short year so far is a short walk.
		const walkMs = end === from ? 0 : 500 + ((WALK_MS - 500) * (end - from)) / TRAIL_LENGTH;
		let frame = 0;
		let start = 0;
		const step = (time: number) => {
			start ||= time;
			const ms = time - start - WAIT_MS;
			const there = from + (end - from) * ease(Math.max(0, Math.min(1, ms / Math.max(1, walkMs))));
			const home = ease(Math.max(0, Math.min(1, (ms - walkMs) / GLIDE_MS)));
			draw(there, there + (back - there) * home);
			let reached = first;
			while (reached < last && trailAt(reached + 1) <= there + 0.5) reached++;
			if (ms >= walkMs + (back === end ? 0 : GLIDE_MS)) setWalk(null);
			else {
				setWalk(reached);
				frame = requestAnimationFrame(step);
			}
		};
		draw(from, from);
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [walking, first, last, from, draw]);

	const choose = (month: number) => {
		setWalk(null);
		setTouched(true);
		setAt(month);
	};
	const monthUnder = (e: PointerEvent<SVGSVGElement>) => {
		const m = e.currentTarget.getScreenCTM()?.inverse();
		if (!m) return null;
		const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
		return trailMonth(p.x, p.y);
	};
	const shown = walking ? walk : at;
	const state = (m: number) =>
		m > calendar
			? t("still to come")
			: m > last || m < begins
				? t("not in your data")
				: months[m] === undefined
					? t("not loaded")
					: plays(known[m]);

	return (
		<div className="year-trail">
			{/* The slider says the same to keyboards and screen readers. */}
			<svg
				viewBox="0 0 420 240"
				aria-hidden="true"
				className={walking ? "is-walking" : undefined}
				onPointerDown={(e) => {
					const hit = monthUnder(e);
					held.current = !!hit && hit.distance <= NEAR && e.button === 0;
					if (!hit || !held.current) return;
					// Neither a swipe nor a tap on the slide.
					e.stopPropagation();
					e.currentTarget.setPointerCapture(e.pointerId);
					choose(hit.month);
				}}
				onPointerMove={(e) => {
					if (!held.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
					const hit = monthUnder(e);
					if (hit) choose(hit.month);
				}}
				onClick={(e) => {
					if (held.current) e.stopPropagation();
				}}
			>
				<path d={TRAIL_PATH} className="yt-path is-open" />
				<path ref={line} d={TRAIL_PATH} className="yt-path" />
				{months.map((_, m) => {
					const p = trailPoint(trailAt(m));
					const open = m > last || m < first;
					return (
						<g key={MONTHS[m]}>
							<circle
								cx={p.x}
								cy={p.y}
								r={open ? 6 : 4 + (known[m] / max) * 16}
								className={`yt-dot${open ? " is-open" : m === peak && !walking ? " is-peak" : ""}${
									walking && !open && m > walk ? " is-waiting" : ""
								}`}
							/>
							<text x={p.x} y={p.y + (m < 6 ? -36 : 48)} className="yt-label">
								{MONTHS[m]}
							</text>
						</g>
					);
				})}
				<circle ref={ring} r={26} className="yt-ring" />
			</svg>
			<label className="yt-slider">
				<span className="sr-only">{t("Month")}</span>
				<input
					type="range"
					min={0}
					max={11}
					step={1}
					value={shown}
					aria-valuetext={`${MONTHS_LONG[at]}: ${state(at)}`}
					onChange={(e) => choose(Number(e.target.value))}
				/>
			</label>
			{/* Silent while the ring walks by itself: twelve months in a row would be noise. */}
			<p className="yt-readout" aria-live={touched ? "polite" : "off"}>
				<span>
					<strong>{MONTHS_LONG[shown]}</strong> {state(shown)}
				</span>
				{peak >= 0 && (
					<span className="yt-badge-line">
						{!walking && at === peak && <span className="yt-badge">{t("your biggest month")}</span>}
					</span>
				)}
			</p>
		</div>
	);
}
