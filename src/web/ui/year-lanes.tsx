/**
 * The listening style month by month: a lane for each style, a dot for each month that has one, and
 * a line where months follow each other. A short slide next to the walking trail: the dots
 * appear from January on, then it is still. Tap or drag to a month to read why it has its style.
 */
import { type CSSProperties, type PointerEvent, useRef, useState } from "react";
import { LOCALE, t } from "../../shared/i18n/i18n";
import { lastMonth } from "./year-core";
import { styleLanes, type YearStyles } from "./year-style";
import { MONTHS_LONG } from "./year-trail";

const INITIALS = Array.from({ length: 12 }, (_, m) =>
	new Date(2026, m, 1).toLocaleDateString(LOCALE, { month: "narrow" }),
);
const ALL = Array.from({ length: 12 }, (_, m) => m);

export function StyleLanes({
	months,
	year,
	dataUntil,
	begins,
}: {
	months: YearStyles["months"];
	year: number;
	dataUntil?: number;
	/** The month the data begins in (0 to 11). */
	begins: number;
}) {
	const [picked, setPicked] = useState<number | null>(null);
	const held = useRef(false);
	const lanes = styleLanes(months);
	const laneOf = (m: number) => lanes.findIndex((l) => l.name === months[m]?.name);
	const at = picked ?? Math.max(...ALL.filter((m) => months[m]));

	const now = new Date();
	const calendar = now.getFullYear() === year ? now.getMonth() : 11;
	const last = lastMonth(year, dataUntil, now);
	const state = (m: number) =>
		months[m]?.name ??
		(m > calendar
			? t("still to come")
			: m > last || m < begins
				? t("not in your data")
				: t("too little data for a style"));

	const path = ALL.filter((m) => months[m])
		.map((m) => `${months[m - 1] ? "L" : "M"}${m + 0.5} ${laneOf(m) + 0.5}`)
		.join("");
	const choose = (e: PointerEvent<HTMLDivElement>) => {
		const r = e.currentTarget.getBoundingClientRect();
		setPicked(Math.max(0, Math.min(11, Math.floor(((e.clientX - r.left) / r.width) * 12))));
	};

	return (
		<>
			<div className="st-lanes st-in" style={{ "--i": 2, "--lanes": lanes.length } as CSSProperties}>
				<div className="ys-names" aria-hidden="true">
					{lanes.map((l) => (
						<span key={l.name} className={l.name === months[at]?.name ? "is-on" : undefined}>
							{l.name}
						</span>
					))}
				</div>
				{/* The slider below says the same to keyboards and screen readers. */}
				<div
					className="ys-plot"
					aria-hidden="true"
					onPointerDown={(e) => {
						held.current = e.button === 0;
						if (!held.current) return;
						// Neither a swipe nor a tap on the slide.
						e.stopPropagation();
						e.currentTarget.setPointerCapture(e.pointerId);
						choose(e);
					}}
					onPointerMove={(e) => {
						if (held.current && e.currentTarget.hasPointerCapture(e.pointerId)) choose(e);
					}}
					onClick={(e) => e.stopPropagation()}
				>
					<div className="ys-field">
						<svg viewBox={`0 0 12 ${lanes.length}`} preserveAspectRatio="none" aria-hidden="true">
							{lanes.map((l, i) => (
								<path key={l.name} d={`M0 ${i + 0.5}H12`} className="ys-lane" />
							))}
							<path d={path} className="ys-line" />
						</svg>
						{ALL.filter((m) => months[m]).map((m) => (
							<span
								key={m}
								className={`ys-dot${m === at ? " is-on" : ""}`}
								style={
									{
										left: `${((m + 0.5) / 12) * 100}%`,
										top: `${((laneOf(m) + 0.5) / lanes.length) * 100}%`,
										"--m": m,
									} as CSSProperties
								}
							/>
						))}
					</div>
					<div className="ys-months">
						{ALL.map((m) => (
							<span key={m} className={m === at ? "is-on" : undefined}>
								{INITIALS[m]}
							</span>
						))}
					</div>
				</div>
				<label className="sr-only">
					{t("Month")}
					<input
						type="range"
						min={0}
						max={11}
						step={1}
						value={at}
						aria-valuetext={`${MONTHS_LONG[at]}: ${[state(at), months[at]?.proof].filter(Boolean).join(". ")}`}
						onChange={(e) => setPicked(Number(e.target.value))}
					/>
				</label>
			</div>
			{/* Every month's text lies in the same place, so the longest one keeps the room and nothing jumps. */}
			<div className="ys-readout st-in" style={{ "--i": 6 } as CSSProperties} aria-hidden="true">
				{ALL.map((m) => (
					<p key={m} className={m === at ? "is-on" : undefined}>
						<strong>{MONTHS_LONG[m]}</strong> {state(m)}
						{months[m] && <span>{months[m].proof}</span>}
					</p>
				))}
			</div>
		</>
	);
}
