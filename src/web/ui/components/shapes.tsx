/**
 * Placeholders in the shape of what is on its way. They use the classes of the real cards, rows and
 * charts, so they take the same room and nothing moves when the data arrives. Quiet on purpose: no
 * shimmer, and nothing for screen readers (the load bar says that the page is loading).
 */
import type { CSSProperties, ReactNode } from "react";

const many = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Lengths as uneven as names are, the same on every visit. */
const length = (i: number) => 46 + ((i * 37) % 41);

/** A line of text to come: as tall as the text around it. */
export function ShapeText({ width }: { width: string }) {
	return (
		<span className="shape-text" style={{ width }}>
			{"\u00a0"}
		</span>
	);
}

/** `shapes` is also what the way back to a scroll position waits for (shell/scroll.ts). */
function Shapes({ className = "", children }: { className?: string; children: ReactNode }) {
	return (
		<div className={`shapes ${className}`} aria-hidden="true">
			{children}
		</div>
	);
}

/** Artists and albums. */
export function CardShapes({ n, round, bar }: { n: number; round?: boolean; bar?: boolean }) {
	return (
		<Shapes className={`grid ${round ? "is-artists" : "is-albums"}`}>
			{many(n).map((i) => (
				<div key={i} className="card">
					<span className="card-art">
						<span className={`art${round ? " is-round" : ""}`} />
					</span>
					<span className="card-title">
						<ShapeText width={`${length(i)}%`} />
					</span>
					<span className="card-sub">
						<ShapeText width={`${length(i + 5) - 14}%`} />
					</span>
					{bar && <span className="row-bar" />}
				</div>
			))}
		</Shapes>
	);
}

function Row({ i, rank, bar }: { i: number; rank?: boolean; bar?: boolean }) {
	return (
		<div className={rank ? "row" : "row is-recent"}>
			{rank && (
				<span className="row-rank">
					<ShapeText width="1rem" />
				</span>
			)}
			<span className="art" />
			<span className="row-main">
				<span className="row-title">
					<ShapeText width={`${length(i) / 1.4}%`} />
				</span>
				<span className="row-sub">
					<ShapeText width={`${length(i + 5) / 2}%`} />
				</span>
				{bar && <span className="row-bar" />}
			</span>
			<span className="row-cell">
				<ShapeText width="2.5rem" />
			</span>
		</div>
	);
}

/** The ranked songs, with the line of column names above them. */
export function SongShapes({ n }: { n: number }) {
	return (
		<Shapes className="rank-list">
			<div className="row is-head">
				<span className="row-rank">#</span>
			</div>
			<div className="rows">
				{many(n).map((i) => (
					<Row key={i} i={i} rank bar />
				))}
			</div>
		</Shapes>
	);
}

/** The latest plays: a short list, or a trail with its day above it. */
export function PlayShapes({ n, trail }: { n: number; trail?: boolean }) {
	const rows = (
		<div className="rows">
			{many(n).map((i) =>
				trail ? (
					<div key={i} className="ht-play">
						<i className="ht-dot" />
						<Row i={i} />
					</div>
				) : (
					<Row key={i} i={i} />
				),
			)}
		</div>
	);
	if (!trail) return <Shapes>{rows}</Shapes>;
	return (
		<Shapes className="ht">
			<div className="ht-day">
				<p className="ht-date">
					<ShapeText width="9rem" />
				</p>
				{rows}
			</div>
		</Shapes>
	);
}

export function GenreShapes({ n }: { n: number }) {
	return (
		<Shapes className="genres">
			{many(n).map((i) => (
				<div key={i} className="genre-tile" />
			))}
		</Shapes>
	);
}

/** Tiles with a number each. The first one is twice as wide, unless they are all `equal`. */
export function TileShapes({ n, equal }: { n: number; equal?: boolean }) {
	return (
		<Shapes className="stats">
			{many(n).map((i) => (
				<div key={i} className={i || equal ? "stat" : "stat is-main"}>
					<span className="stat-label">
						<ShapeText width="4.5rem" />
					</span>
					<span className="stat-value">
						<ShapeText width={i ? "50%" : "40%"} />
					</span>
				</div>
			))}
		</Shapes>
	);
}

/** Heights of a usual day, so the bars look like bars and not like a wall. */
const DAY = [18, 11, 7, 5, 5, 8, 16, 30, 38, 36, 40, 44, 50, 52, 50, 54, 62, 72, 80, 84, 78, 64, 46, 30];
const WEEK = [64, 70, 60, 74, 84, 78, 66];

export function HourShapes({ ring }: { ring?: boolean }) {
	if (!ring)
		return (
			<Shapes className="bars">
				{DAY.map((v, h) => (
					<div key={h} className="bar-col">
						<span className="bar-track">
							<span className="bar" style={{ height: `${v}%` }} />
						</span>
						<span className="bar-tick" />
					</div>
				))}
			</Shapes>
		);
	return (
		<Shapes className="hour-ring">
			<div className="hr-dial">
				<svg viewBox="0 0 340 340" aria-hidden="true">
					<circle cx={170} cy={170} r={136} className="hr-line" />
					{DAY.map((v, h) => (
						<circle
							key={h}
							cx={170 + 136 * Math.sin((h * Math.PI) / 12)}
							cy={170 - 136 * Math.cos((h * Math.PI) / 12)}
							r={13 * Math.sqrt(v / 84)}
							className="shape-dot"
						/>
					))}
				</svg>
			</div>
		</Shapes>
	);
}

export function WeekdayShapes() {
	return (
		<Shapes className="hbars">
			{WEEK.map((v, i) => (
				<div key={i} className="hbar-row">
					<span />
					<span className="hbar-track">
						<span className="hbar" style={{ width: `${v}%` }} />
					</span>
				</div>
			))}
		</Shapes>
	);
}

/** The page of an artist, a song or an album: its numbers, then its first chart. */
export function DetailShapes() {
	return (
		<>
			<TileShapes n={4} equal />
			<div className="skeleton is-rest" aria-hidden="true" />
		</>
	);
}

/** 26 weeks of days, with their facts beside or below them. */
export function CalendarShapes() {
	return (
		<Shapes className="cal-layout is-weeks">
			<div className="cal-block">
				<div className="cal">
					<div className="cal-months">
						<span>{"\u00a0"}</span>
					</div>
					<div className="cal-days">
						{many(7).map((i) => (
							<span key={i} />
						))}
					</div>
					<div className="cal-grid">
						{many(182).map((i) => (
							<span key={i} className="cal-cell" />
						))}
					</div>
				</div>
				<span className="cal-legend">{"\u00a0"}</span>
			</div>
			<div className="cal-side">
				<p className="cal-side-head">
					<ShapeText width="8rem" />
				</p>
				<dl className="cal-facts">
					{many(3).map((i) => (
						<div key={i}>
							<dt>
								<ShapeText width="6rem" />
							</dt>
							<dd>
								<ShapeText width="4rem" />
							</dd>
						</div>
					))}
				</dl>
			</div>
		</Shapes>
	);
}

/** A panel that only comes with its data: its title and its stage, with what will lie on it as plain discs. */
export function StageShapes({
	title,
	aside,
	className,
	stage,
	discs,
}: {
	title: string;
	aside: string;
	className?: string;
	stage: string;
	/** [x, y, size] in percent of the stage, the size of its height. */
	discs: [number, number, number][];
}) {
	return (
		<Shapes className={`panel play-stage ${className ?? ""}`}>
			<div className="panel-head">
				<p className="shape-title">{title}</p>
				<span className="panel-aside">{aside}</span>
			</div>
			<div className={stage}>
				{discs.map(([x, y, size]) => (
					<i
						key={`${x} ${y}`}
						className="shape-disc"
						style={{ left: `${x}%`, top: `${y}%`, height: `${size}%` } as CSSProperties}
					/>
				))}
			</div>
		</Shapes>
	);
}
