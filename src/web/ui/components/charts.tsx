/** Charts: standing and lying bars, the trail line, and the figure with its data table. */
import { type CSSProperties, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../../shared/i18n/i18n";
import { Enter } from "../fx/motion";
import { pluck } from "../sound";
import { soleWinner } from "../winner";
import { num } from "./format";
import { Icon } from "./icons";

/** Whether the winner changed since the chart came up: only then does its number fade in after the bars have moved. */
function useMoved(peak: number): boolean {
	const first = useRef(peak);
	const [moved, setMoved] = useState(false);
	useEffect(() => {
		if (peak !== first.current) setMoved(true);
	}, [peak]);
	return moved || peak !== first.current;
}

/**
 * Vertical bars on one scale; the one highest is Mint and carries its value, everything else is one
 * neutral. A tie or a handful of plays has no winner. New values move the bars. Read through the data table.
 */
export function Bars({
	values,
	labels,
	ticks,
	minor,
	tip,
}: {
	values: number[];
	/** Name per bar (used in the tooltip). */
	labels: string[];
	/** Axis text per bar; empty string = no tick. */
	ticks: string[];
	/** Ticks that give way when the chart is narrow. */
	minor?: boolean[];
	tip: (i: number) => string;
}) {
	const max = Math.max(1, ...values);
	const peak = soleWinner(values);
	const moved = useMoved(peak);
	return (
		<Enter
			className="bars"
			aria-hidden="true"
			style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
		>
			{values.map((v, i) => (
				<div
					key={labels[i]}
					className="bar-col"
					title={tip(i)}
					onPointerEnter={(e) => e.pointerType === "mouse" && pluck(v / max)}
				>
					<div className="bar-track">
						<div
							className={`bar${i === peak ? " is-peak" : ""}${v > 0 ? "" : " is-none"}`}
							style={{ height: `${(v / max) * 100}%`, "--i": i } as React.CSSProperties}
						/>
						{i === peak && (
							<span className={`bar-top${moved ? " is-moved" : ""}`} style={{ "--i": i } as React.CSSProperties}>
								{num(v)}
							</span>
						)}
					</div>
					<span className={`bar-tick${minor?.[i] ? " is-minor" : ""}`}>{ticks[i]}</span>
				</div>
			))}
		</Enter>
	);
}

/**
 * A trend as a trail, the brand's own picture of time: points outside the
 * chosen period are grey dots, the chosen stretch is one solid Mint line with
 * a Mint dot on each point, and the Mint ring sits on the period's latest value. The ring and the one
 * highest point carry their value. A step that is still running is reached by dots, so its low value
 * doesn't read as a drop. Read through the data table, like the bars.
 */
export function TrailLine({
	values,
	solidFrom,
	solidTo,
	running,
	ticks,
	tip,
}: {
	/** One value per step; `undefined` = not loaded, drawn as a gap. */
	values: (number | undefined)[];
	/** First and last index inside the chosen period (-1 = none); this stretch is solid, the rest are dots. */
	solidFrom: number;
	solidTo?: number;
	/** Index of the step that isn't over yet. */
	running?: number;
	/** Axis text per point; empty string = no tick. */
	ticks: string[];
	tip: (i: number) => string;
}) {
	// Drawn at the width it gets, 1:1, so dots and line keep the chart grid's size on a phone
	// and on a wide screen instead of scaling with the panel.
	const box = useRef<HTMLDivElement>(null);
	const [W, setW] = useState(640);
	useLayoutEffect(() => {
		const el = box.current;
		if (!el) return;
		const measure = () => el.clientWidth > 0 && setW(Math.round(el.clientWidth));
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	const H = 150;
	const top = 30;
	const base = 140;
	const pad = 12;
	const n = values.length;
	const max = Math.max(1, ...values.map((v) => v ?? 0));
	const x = (i: number) => pad + (n > 1 ? (i * (W - 2 * pad)) / (n - 1) : (W - 2 * pad) / 2);
	const y = (v: number) => base - (v / max) * (base - top);
	const from = Math.max(0, Math.min(n - 1, solidFrom));
	// -1 = the chosen period has no step here: nothing is Mint.
	const to = solidFrom < 0 ? -1 : Math.max(from, Math.min(n - 1, solidTo ?? n - 1));
	const solid = (i: number) => i >= from && i <= to;
	// The solid line breaks where a step is missing, so it never invents a value.
	let d = "";
	let pen = false;
	let open = "";
	for (let i = from; i <= to; i++) {
		const v = values[i];
		if (v === undefined) {
			pen = false;
			continue;
		}
		if (i === running) {
			const before = i > from ? values[i - 1] : undefined;
			if (before !== undefined)
				open = `M${x(i - 1).toFixed(1)} ${y(before).toFixed(1)}L${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
			continue;
		}
		d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
		pen = true;
	}
	// The ring stays inside the chosen period.
	const ring = values.reduce<number>((a, v, i) => (v === undefined || !solid(i) ? a : i), -1);
	const peak = soleWinner(values.map((v) => v ?? 0));
	const marks = [...new Set([peak, ring])]
		.filter((i) => i >= 0)
		.map((i) => {
			const at = y(values[i] ?? 0);
			// Close to the peak's number the ring's own goes below, clear of the ring itself.
			const under = i !== peak && peak >= 0 && Math.abs(x(i) - x(peak)) < 56 && at - y(values[peak] ?? 0) < 18;
			return { i, y: under ? at + 24 : at - 14, text: num(values[i] ?? 0) };
		});
	const step = n > 1 ? (W - 2 * pad) / (n - 1) : W;
	return (
		<div ref={box}>
			<Enter className="trail-line" aria-hidden="true" hold={2200}>
				<svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
					<line x1={pad} x2={W - pad} y1={base} y2={base} className="tl-base" />
					{values.map((v, i) =>
						v === undefined || solid(i) ? null : (
							<circle
								key={`d${i}`}
								cx={x(i)}
								cy={y(v)}
								r={3.5}
								className={`tl-dot${i === running ? " is-running" : ""}`}
								style={{ "--i": i } as CSSProperties}
							/>
						),
					)}
					{d && <path d={d} pathLength={1} className="tl-solid" style={{ "--i": from } as CSSProperties} />}
					{open && <path d={open} className="tl-open" style={{ "--i": from } as CSSProperties} />}
					{/* The chosen weeks also get a Mint dot each, so a period of one week still shows. */}
					{values.map((v, i) =>
						v === undefined || !solid(i) ? null : (
							<circle key={`s${i}`} cx={x(i)} cy={y(v)} r={5} className="tl-on" style={{ "--i": i } as CSSProperties} />
						),
					)}
					{ring >= 0 && (
						<g className="tl-end" style={{ "--i": from } as CSSProperties}>
							<circle cx={x(ring)} cy={y(values[ring] ?? 0)} r={9} className="tl-ring" />
							<circle cx={x(ring)} cy={y(values[ring] ?? 0)} r={3.5} className="tl-hole" />
						</g>
					)}
					{marks.map((m) => (
						<text
							key={`v${m.i}`}
							x={x(m.i)}
							y={m.y}
							textAnchor="middle"
							className={`tl-value${solid(m.i) ? " is-on" : ""}`}
							style={{ "--i": from } as CSSProperties}
						>
							{m.text}
						</text>
					))}
					{/* One column per step over the full height, so every point answers and none covers its neighbour. */}
					{values.map((_, i) => (
						<rect key={`h${i}`} x={x(i) - step / 2} y={0} width={step} height={H} className="tl-hit">
							<title>{tip(i)}</title>
						</rect>
					))}
				</svg>
				{/* Ticks are HTML, so they keep a readable size when the chart shrinks on a phone. */}
				<div className="tl-ticks">
					{ticks.map((tick, i) =>
						tick ? (
							<span key={`t${i}`} className={i === 0 ? "is-first" : undefined} style={{ left: `${(x(i) / W) * 100}%` }}>
								{tick}
							</span>
						) : null,
					)}
				</div>
			</Enter>
		</div>
	);
}

/**
 * Lying bars for few categories (weekdays). Same 14 px mark as the hour bars
 * and calendar cells; standing bars this wide would read as blocks.
 */
export function HBars({
	values,
	labels,
	value,
	tip,
}: {
	values: number[];
	labels: string[];
	/** Text at the end of each bar. */
	value: (i: number) => string;
	tip: (i: number) => string;
}) {
	const max = Math.max(1, ...values);
	const peak = soleWinner(values);
	return (
		<Enter className="hbars" aria-hidden="true" hold={1100}>
			{values.map((v, i) => (
				<div
					key={labels[i]}
					className="hbar-row"
					title={tip(i)}
					onPointerEnter={(e) => e.pointerType === "mouse" && pluck(v / max)}
				>
					<span className="hbar-label">{labels[i]}</span>
					<span className="hbar-track">
						<span
							className={`hbar${i === peak ? " is-peak" : ""}${v > 0 ? "" : " is-none"}`}
							style={{ width: `${(v / max) * 100}%`, "--i": i } as React.CSSProperties}
						/>
					</span>
					<span className="hbar-value">{value(i)}</span>
				</div>
			))}
		</Enter>
	);
}

/**
 * Chart wrapper: a figure with its heading and one-line summary, plus a
 * "Show as table" toggle with the exact numbers (W3C complex images: give
 * the data in text, visible to everyone).
 */
export function ChartFigure({
	title,
	summary,
	rows,
	head,
	level = 3,
	children,
}: {
	title: string;
	/** Heading level, so the chart fits the page's outline. */
	level?: 2 | 3;
	summary?: ReactNode;
	/** [label, value] pairs for the table. */
	rows?: [string, string][];
	head?: [string, string];
	children: ReactNode;
}) {
	const [table, setTable] = useState(false);
	const id = useId();
	return (
		<figure className="panel chart" aria-labelledby={`${id}-t`}>
			<div className="panel-head">
				{level === 2 ? <h2 id={`${id}-t`}>{title}</h2> : <h3 id={`${id}-t`}>{title}</h3>}
				{summary && <span className="panel-aside">{summary}</span>}
			</div>
			{children}
			{rows && rows.length > 0 && (
				<>
					<button
						type="button"
						className="text-link chart-toggle"
						aria-expanded={table}
						aria-controls={`${id}-d`}
						onClick={() => setTable(!table)}
					>
						<Icon name="table" size={16} />
						{table ? t("Hide table") : t("Show as table")}
					</button>
					<div id={`${id}-d`} hidden={!table}>
						<table className="data-table">
							<caption className="sr-only">{title}</caption>
							<thead>
								<tr>
									<th scope="col">{head?.[0] ?? t("Item")}</th>
									<th scope="col">{head?.[1] ?? t("Value")}</th>
								</tr>
							</thead>
							<tbody>
								{rows.map(([k, v]) => (
									<tr key={k}>
										<th scope="row">{k}</th>
										<td>{v}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}
		</figure>
	);
}
