/**
 * Motion and play. The rules that keep it from becoming too much:
 * - One showpiece per page at most (ink on Genres, orbit on Artists, the
 *   trail on the connect screen). Everything else is a short entrance.
 * - Motion plays once when something first appears, or answers what you do.
 *   Nothing loops except the "Updating" dots while something is loading.
 * - One switch (Options, "Animations") and the system's reduced-motion
 *   setting turn all of it off; every piece then shows its end state.
 * - Weak devices get the light version: short entrances stay, physics,
 *   big staggered grids and the page crossfade don't. See docs/README.md#motion.
 */
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

const KEY = "soundtrail:motion";
const EVENT = "soundtrail:motion";

function readPref(): boolean {
	try {
		return localStorage.getItem(KEY) !== "off";
	} catch {
		return true;
	}
}

export function setMotionPref(on: boolean): void {
	try {
		localStorage.setItem(KEY, on ? "on" : "off");
	} catch {}
	window.dispatchEvent(new Event(EVENT));
}

/** [the user's choice, whether the system asks for reduced motion]. */
export function useMotionPref(): [boolean, boolean] {
	const [pref, setPref] = useState(readPref);
	const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
	useEffect(() => {
		const mq = matchMedia("(prefers-reduced-motion: reduce)");
		const onPref = () => setPref(readPref());
		const onMq = () => setReduced(mq.matches);
		window.addEventListener(EVENT, onPref);
		mq.addEventListener("change", onMq);
		return () => {
			window.removeEventListener(EVENT, onPref);
			mq.removeEventListener("change", onMq);
		};
	}, []);
	return [pref, reduced];
}

export function useMotion(): boolean {
	const [pref, reduced] = useMotionPref();
	return pref && !reduced;
}

const LITE_EVENT = "soundtrail:lite";

type DeviceHints = Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };

/** Few cores, little memory or Data Saver: known before anything moves. */
function startsLite(): boolean {
	try {
		const n = navigator as DeviceHints;
		return (
			(n.hardwareConcurrency > 0 && n.hardwareConcurrency <= 2) ||
			(n.deviceMemory !== undefined && n.deviceMemory <= 2) ||
			n.connection?.saveData === true
		);
	} catch {
		return false;
	}
}

let lite = typeof navigator !== "undefined" && startsLite();

/** Whether this device gets the light version of the motion. */
export function isLite(): boolean {
	return lite;
}

function markLite(): void {
	if (lite) return;
	lite = true;
	window.dispatchEvent(new Event(LITE_EVENT));
}

export function useLite(): boolean {
	const [on, setOn] = useState(lite);
	useEffect(() => {
		const update = () => setOn(lite);
		window.addEventListener(LITE_EVENT, update);
		update();
		return () => window.removeEventListener(LITE_EVENT, update);
	}, []);
	return on;
}

let probed = false;

/**
 * Watches 90 frames a few seconds after start (once the first data work is
 * done): if most take longer than 40 ms (under 25 frames a second) the
 * device is struggling, and the rest of the visit gets the light version.
 * Gaps over 250 ms are a one-off stall (an import, garbage collection, a tab
 * switch) and say nothing about the device, so they don't count. Hiding the
 * tab starts the sample over. Runs once per visit.
 */
export function probeFrames(): () => void {
	if (lite || probed || typeof requestAnimationFrame !== "function") return () => {};
	const gaps: number[] = [];
	let last = 0;
	let raf = 0;
	const restart = () => {
		gaps.length = 0;
		last = 0;
	};
	const stop = () => {
		clearTimeout(wait);
		cancelAnimationFrame(raf);
		document.removeEventListener("visibilitychange", restart);
	};
	const step = (now: number) => {
		const gap = last ? now - last : 0;
		last = now;
		if (gap > 0 && gap <= 250) gaps.push(gap);
		if (gaps.length < 90) {
			raf = requestAnimationFrame(step);
			return;
		}
		probed = true;
		stop();
		if (gaps.filter((g) => g > 40).length > gaps.length / 2) markLite();
	};
	document.addEventListener("visibilitychange", restart);
	const wait = window.setTimeout(() => {
		raf = requestAnimationFrame(step);
	}, 4000);
	return stop;
}

/**
 * A short tick under the finger when you change page or slide on a phone.
 * Same switch as motion (it is the touch side of it), touch screens only,
 * and only where the browser has vibration (Android; iOS has none).
 */
export function haptic(ms = 8): void {
	try {
		if (document.documentElement.dataset.motion !== "on") return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		if (!matchMedia("(pointer: coarse)").matches) return;
		if (typeof navigator.vibrate === "function") navigator.vibrate(ms);
	} catch {}
}

/**
 * Wraps a chart or list. While it's off screen its marks wait (fx-wait),
 * when it scrolls into view they play once (fx-in), then it settles
 * (fx-done), which is when hover reactions are allowed.
 */
export function Enter({
	as: Tag = "div",
	className = "",
	hold = 1500,
	heavy = false,
	children,
	...rest
}: {
	as?: "div" | "ol";
	className?: string;
	/** Many pieces at once (the calendar's 180 cells): skipped on weak devices. */
	heavy?: boolean;
	/** How long the entrance takes before the element counts as settled. */
	hold?: number;
	children: ReactNode;
	style?: CSSProperties;
	"aria-hidden"?: boolean | "true";
}) {
	const light = useLite();
	const motion = useMotion() && !(heavy && light);
	const ref = useRef<HTMLElement>(null);
	const [phase, setPhase] = useState<"wait" | "in" | "done">("wait");
	useEffect(() => {
		const el = ref.current;
		if (!motion || !el || phase !== "wait") return;
		if (!("IntersectionObserver" in window)) return setPhase("done");
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					io.disconnect();
					setPhase("in");
				}
			},
			{ threshold: 0.2 },
		);
		io.observe(el);
		return () => io.disconnect();
	}, [motion, phase]);
	useEffect(() => {
		if (phase !== "in") return;
		const t = setTimeout(() => setPhase("done"), hold);
		return () => clearTimeout(t);
	}, [phase, hold]);
	const cls = `${className}${motion ? ` fx-${phase}` : ""}`;
	const props = { className: cls, ...rest };
	return Tag === "ol" ? (
		<ol ref={ref as React.RefObject<HTMLOListElement>} {...props}>
			{children}
		</ol>
	) : (
		<div ref={ref as React.RefObject<HTMLDivElement>} {...props}>
			{children}
		</div>
	);
}

function Digit({ d, delay, motion }: { d: number; delay: number; motion: boolean }) {
	// Starts at 0 so the first view rolls up to the value.
	const [shown, setShown] = useState(motion ? 0 : d);
	useEffect(() => setShown(d), [d]);
	return (
		<span className="roll-slot">
			<span className="roll-strip" style={{ transform: `translateY(${-shown * 10}%)`, transitionDelay: `${delay}ms` }}>
				{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
					<span key={n}>{n}</span>
				))}
			</span>
		</span>
	);
}

/**
 * A number that rolls like an odometer when it changes (period switch).
 * Digits are keyed from the right, so the ones stay the ones when the
 * number gets longer. Screen readers get the plain text.
 */
export function Roll({ text }: { text: string }) {
	const motion = useMotion();
	const chars = [...text];
	return (
		<span className={`roll${motion ? "" : " is-still"}`}>
			<span className="sr-only">{text}</span>
			<span aria-hidden="true" className="roll-chars">
				{chars.map((ch, i) => {
					const key = `r${chars.length - 1 - i}`;
					return /\d/.test(ch) ? (
						<Digit key={key} d={Number(ch)} delay={i * 40} motion={motion} />
					) : (
						<span key={`${key}${ch}`} className="roll-char">
							{ch}
						</span>
					);
				})}
			</span>
		</span>
	);
}

/**
 * FLIP for ranked lists: when the period changes, each item slides from its
 * old place to its new one, so a track climbing from 7 to 2 is seen climbing.
 * Items (any depth) need a stable `data-key`. New items fade in from the left. Runs
 * only in answer to a change (never on first paint) and not without motion.
 */
export function useFlip<T extends HTMLElement>(dep: unknown): React.RefObject<T> {
	const ref = useRef<T>(null);
	const motion = useMotion();
	const prev = useRef<Map<string, DOMRect>>(new Map());
	// biome-ignore lint/correctness/useExhaustiveDependencies: measure after every change of the list
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const next = new Map<string, DOMRect>();
		const had = prev.current.size > 0;
		for (const child of Array.from(el.querySelectorAll<HTMLElement>("[data-key]"))) {
			const k = child.dataset.key;
			if (!k) continue;
			const r = child.getBoundingClientRect();
			next.set(k, r);
			if (!motion || !had || typeof child.animate !== "function") continue;
			const old = prev.current.get(k);
			if (old) {
				const dx = old.left - r.left;
				const dy = old.top - r.top;
				if (Math.abs(dx) > 1 || Math.abs(dy) > 1)
					child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
						duration: 520,
						easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
					});
			} else {
				child.animate(
					[
						{ opacity: 0, transform: "translateX(-16px)" },
						{ opacity: 1, transform: "none" },
					],
					{
						duration: 360,
						delay: 120,
						easing: "ease-out",
						fill: "backwards",
					},
				);
			}
		}
		prev.current = next;
	}, [dep, motion]);
	return ref;
}

/** v kept between a and b. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
