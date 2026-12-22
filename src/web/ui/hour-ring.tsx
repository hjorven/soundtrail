/**
 * The day as a dial, the showpiece of Listening times: 24 dots, midnight on top, each as large as its
 * hour has plays. The ring from the logo sits on one of them and the middle says what that hour holds.
 *
 * Decisions:
 * - Drag the ring round the clock, tap an hour, or use the arrow keys: that hour stays. A mouse that
 *   only points reads an hour and lets go of it again, like in the other charts.
 * - Only the ring itself holds a finger. Everywhere else up and down still scrolls the page.
 * - It starts on the strongest hour. The entrance runs once round the day and lands there. In a tie no
 *   hour is "this one", so the ring is Paper until you pick one.
 * - An hour sounds when you come to it, also the one the ring already sits on.
 */
import { type CSSProperties, useContext, useRef, useState } from "react";
import { t } from "../../shared/i18n/i18n";
import { ChartTitle, isEntering, mouseMoved } from "./components/readout";
import { Enter, haptic } from "./fx/motion";
import { freshStrike, pluck } from "./sound";
import { DOT, dialSizes, HOUR_DEG, hourAt, shortTurn, turnTo } from "./times-core";
import { soleWinner } from "./winner";

/** The drawing's own units; the stage scales it. */
const SIZE = 340;
const MID = SIZE / 2;
const RADIUS = 136;
/** Sideways travel that makes a touch a turn instead of a scroll. */
const SLOP = 6;

export function HourRing({
	counts,
	marks,
	label,
	value,
	share,
	tip,
}: {
	counts: number[];
	/** The plays of another time, to hold these against: a circle around each dot. */
	marks?: number[];
	/** Name of an hour. */
	label: (h: number) => string;
	value: (h: number) => string;
	share: (h: number) => string;
	/** All of it in one line, for screen readers. */
	tip: (h: number) => string;
}) {
	const stage = useRef<HTMLDivElement>(null);
	const title = useContext(ChartTitle);
	const max = Math.max(1, ...counts);
	const sizes = dialSizes(counts, marks);
	const winner = soleWinner(counts);
	const rest = winner >= 0 ? winner : counts.indexOf(Math.max(...counts));
	const [picked, setPicked] = useState<number | null>(null);
	const [pointed, setPointed] = useState<number | null>(null);
	/** Where the finger holds the ring, in degrees; between two hours it follows the finger. */
	const [held, setHeld] = useState<number | null>(null);
	const [touched, setTouched] = useState(false);
	const drag = useRef<{ x: number; y: number; turning: boolean } | null>(null);
	const hour = pointed ?? picked ?? rest;
	// Several events can come before React draws again.
	const now = useRef(hour);
	now.current = hour;
	/** The hour this visit of the pointer has already plucked. */
	const heard = useRef<number | null>(null);
	// Counts on past 360, so the ring takes the short way from 11 pm to midnight.
	const turn = useRef(0);
	turn.current += shortTurn(turn.current, held ?? hour * HOUR_DEG);

	const polar = (e: { clientX: number; clientY: number }) => {
		const r = stage.current?.getBoundingClientRect();
		if (!r) return { deg: 0, far: 0 };
		const x = e.clientX - r.left - r.width / 2;
		const y = e.clientY - r.top - r.height / 2;
		return { deg: (Math.atan2(x, -y) * 180) / Math.PI, far: Math.hypot(x, y) / ((r.width * RADIUS) / SIZE) };
	};
	const onDial = (far: number) => far > 0.62 && far < 1.3;

	const answer = (h: number, finger: boolean) => {
		now.current = h;
		if (h === heard.current) return;
		heard.current = h;
		if (counts[h] <= 0 || !stage.current || isEntering(stage.current) || !freshStrike(`ring${h}`)) return;
		pluck(counts[h] / max, h === winner);
		if (finger && h === winner) haptic();
	};
	const turnBy = (e: React.PointerEvent) => {
		const { deg } = polar(e);
		const h = hourAt(deg, now.current);
		answer(h, e.pointerType !== "mouse");
		setHeld(deg);
		setPicked(h);
		setPointed(null);
	};
	const start = (e: React.PointerEvent) => {
		if (drag.current) drag.current.turning = true;
		setTouched(true);
		stage.current?.setPointerCapture(e.pointerId);
	};
	const letGo = () => {
		drag.current = null;
		setHeld(null);
	};

	return (
		<div
			ref={stage}
			className={`hour-ring${held === null ? "" : " is-held"}${touched ? " is-touched" : ""}${winner < 0 && pointed === null && picked === null ? " is-tied" : ""}`}
			role="slider"
			tabIndex={0}
			aria-labelledby={title}
			aria-valuemin={0}
			aria-valuemax={23}
			aria-valuenow={hour}
			aria-valuetext={tip(hour)}
			onPointerDown={(e) => {
				if (e.button !== 0 || !e.isPrimary) return;
				const onRing = (e.target as Element).classList.contains("hr-grip");
				if (!onRing && !onDial(polar(e).far)) return;
				drag.current = { x: e.clientX, y: e.clientY, turning: false };
				if (onRing) answer(now.current, e.pointerType !== "mouse");
				if (e.pointerType === "mouse") {
					start(e);
					// The ring follows from where it was grabbed; anywhere else it comes to the pointer.
					if (!onRing) turnBy(e);
				} else if (onRing) start(e);
			}}
			onPointerMove={(e) => {
				const from = drag.current;
				if (from) {
					if (!from.turning) {
						const dx = Math.abs(e.clientX - from.x);
						if (dx < SLOP || dx <= Math.abs(e.clientY - from.y)) return;
						start(e);
					}
					return turnBy(e);
				}
				if (!mouseMoved(e)) return;
				const { deg, far } = polar(e);
				const h = onDial(far) ? hourAt(deg, pointed) : null;
				if (h !== null) {
					setTouched(true);
					answer(h, false);
				} else heard.current = null;
				setPointed(h);
			}}
			onPointerUp={(e) => {
				if (!drag.current) return;
				if (!drag.current.turning) {
					setTouched(true);
					turnBy(e);
				}
				letGo();
			}}
			onPointerCancel={letGo}
			onPointerLeave={() => {
				heard.current = null;
				setPointed(null);
			}}
			onKeyDown={(e) => {
				if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
				if (e.key === "Escape" && picked !== null) {
					e.preventDefault();
					return setPicked(null);
				}
				const to = turnTo(e.key, hour);
				if (to === null) return;
				e.preventDefault();
				setTouched(true);
				setPointed(null);
				if (to !== hour) {
					heard.current = null;
					answer(to, false);
				}
				setPicked(to);
			}}
		>
			<Enter className="hr-dial" aria-hidden="true" hold={1900}>
				<svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
					<circle cx={MID} cy={MID} r={RADIUS} className="hr-line" />
					{sizes.dots.map((size, h) => {
						const a = (h * HOUR_DEG * Math.PI) / 180;
						return (
							<circle
								key={label(h)}
								cx={MID + RADIUS * Math.sin(a)}
								cy={MID - RADIUS * Math.cos(a)}
								r={DOT}
								className={`hr-dot${h === hour ? " is-on" : ""}`}
								style={{ "--i": h, "--size": size.toFixed(3) } as CSSProperties}
								data-tip={tip(h)}
							/>
						);
					})}
					{marks?.map((v, h) => {
						const a = (h * HOUR_DEG * Math.PI) / 180;
						return v > 0 ? (
							<circle
								key={label(h)}
								cx={MID + RADIUS * Math.sin(a)}
								cy={MID - RADIUS * Math.cos(a)}
								r={DOT * sizes.marks[h]}
								className="hr-mark"
							/>
						) : null;
					})}
				</svg>
				{[0, 6, 12, 18].map((h) => (
					<span key={h} className={`hr-tick is-${h}`}>
						{label(h)}
					</span>
				))}
				<div
					className="hr-hand"
					style={
						{ "--turn": `${turn.current.toFixed(2)}deg`, "--land": `${360 + rest * HOUR_DEG}deg` } as CSSProperties
					}
				>
					<span className="hr-grip" />
				</div>
			</Enter>
			{/* Outside the entrance: picking an hour doesn't make the chart a new one. */}
			<div className="hr-mid" aria-hidden="true">
				<strong>{label(hour)}</strong>
				<span>{value(hour)}</span>
				<small>{t("{share} of all plays", { share: share(hour) })}</small>
			</div>
		</div>
	);
}
