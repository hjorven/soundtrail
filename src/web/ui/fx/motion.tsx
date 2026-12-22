/**
 * Motion and play. The rules that keep it from becoming too much:
 * - One showpiece per page at most (ink on Genres, orbit on Artists, the
 *   trail on the connect screen). Everything else is a short entrance.
 * - Motion plays once when something first appears, or answers what you do.
 *   Nothing loops except the "Updating" dots while something is loading.
 * - One switch (Options, "Animations") and the system's reduced-motion
 *   setting turn all of it off; every piece then shows its end state.
 * - Coming back to a page shows it finished. It plays again when its data
 *   changed. The curves are the four variables in styles/numbers-roll.css.
 * - Weak devices get the light version: short entrances stay, physics,
 *   big staggered grids and the page crossfade don't. See docs/README.md#motion.
 */
import { type CSSProperties, Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DATA_CHANGED } from "../data";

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
 * What already played during this visit, as page plus content, so coming back
 * to a page shows it finished instead of playing everything again. Other
 * numbers (another period, another source) are other content and play.
 */
const played = new Set<string>();
if (typeof window !== "undefined") window.addEventListener(DATA_CHANGED, () => played.clear());

const pageNow = () => location.hash.split("?")[0];

/** Everything a chart or list says: its text plus the values that only show when a mark is pointed at. */
function contentOf(el: HTMLElement): string {
	const tips = Array.from(
		el.querySelectorAll("[title], [data-tip]"),
		(n) => n.getAttribute("title") ?? n.getAttribute("data-tip"),
	);
	return `${el.className.replace(/ ?fx-\w+/, "")}|${el.textContent}|${tips.join("|")}`;
}

/**
 * Calls back once, when the element has come `inset` px into view. In pixels,
 * not as a share of the element: a fifth of a list of 50 songs is taller than
 * a laptop screen. What the phone's tab bar covers doesn't count as in view.
 */
function whenSeen(el: Element, inset: number, seen: () => void): () => void {
	if (!("IntersectionObserver" in window)) {
		seen();
		return () => {};
	}
	const bar = document.querySelector<HTMLElement>(".bottom-nav")?.offsetHeight ?? 0;
	const io = new IntersectionObserver(
		(entries) => {
			if (!entries.some((e) => e.isIntersecting)) return;
			io.disconnect();
			seen();
		},
		{ rootMargin: `0px 0px -${bar + inset}px 0px` },
	);
	io.observe(el);
	return () => io.disconnect();
}

/**
 * Wraps a chart or list. While it's off screen its marks wait (fx-wait),
 * when it scrolls into view they play once (fx-in), then it settles
 * (fx-done), which is when hover reactions are allowed. On a return to the
 * page with the same data it starts settled.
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
	const now = useRef(phase);
	now.current = phase;
	// Before the first paint, so a finished chart never blinks empty; noted when it
	// leaves, so the content is the one that was last on screen.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const page = pageNow();
		if (played.has(page + contentOf(el))) setPhase("done");
		return () => {
			if (now.current !== "wait") played.add(page + contentOf(el));
		};
	}, []);
	useEffect(() => {
		const el = ref.current;
		if (!motion || !el || phase !== "wait") return;
		return whenSeen(el, 40, () => setPhase("in"));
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

function Digit({ d, delay, rolls, seen }: { d: number; delay: number; rolls: boolean; seen: boolean }) {
	// Starts at 0 and waits there until it is in view, so the first look sees it roll up.
	const [shown, setShown] = useState(rolls ? 0 : d);
	useEffect(() => {
		if (seen) setShown(d);
	}, [d, seen]);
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
 * A number that rolls like an odometer when it first comes into view and when
 * it changes (period switch). Digits are keyed from the right, so the ones
 * stay the ones when the number gets longer. A long value wraps before a
 * number, never between a number and its unit ("37 days / 19 hr"). Screen
 * readers get the plain text.
 */
export function Roll({ text }: { text: string }) {
	const motion = useMotion();
	const ref = useRef<HTMLSpanElement>(null);
	const [page] = useState(pageNow);
	const [again] = useState(() => played.has(`${page}#${text}`));
	const [inView, setInView] = useState(again);
	const seen = inView || !motion;
	useEffect(() => {
		if (seen || !ref.current) return;
		return whenSeen(ref.current, 0, () => setInView(true));
	}, [seen]);
	useEffect(() => {
		if (!seen) return;
		return () => {
			played.add(`${page}#${text}`);
		};
	}, [seen, page, text]);
	const parts = text.split(/ (?=\d)/);
	const length = [...text].length;
	let at = 0;
	return (
		<span ref={ref} className={`roll${motion ? "" : " is-still"}`}>
			<span className="sr-only">{text}</span>
			<span aria-hidden="true">
				{parts.map((part, p) => {
					const from = at;
					const chars = [...part];
					at += chars.length + 1;
					return (
						<Fragment key={`p${parts.length - p}`}>
							{p > 0 && " "}
							<span className="roll-chars">
								{chars.map((ch, i) => {
									const key = `r${length - 1 - from - i}`;
									return /\d/.test(ch) ? (
										<Digit key={key} d={Number(ch)} delay={(from + i) * 40} rolls={motion && !again} seen={seen} />
									) : (
										<span key={`${key}${ch}`} className="roll-char">
											{ch}
										</span>
									);
								})}
							</span>
						</Fragment>
					);
				})}
			</span>
		</span>
	);
}

/** --ease-glide, --time-mid and --time-short for element.animate(), which can't read CSS variables. */
const GLIDE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const MID = 550;
const SHORT = 360;

/** Where an element is laid out on the page, whatever is scrolled or moving right now. */
function layoutPlace(el: HTMLElement): { x: number; y: number } {
	let x = 0;
	let y = 0;
	for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
		x += n.offsetLeft;
		y += n.offsetTop;
	}
	return { x, y };
}

/**
 * FLIP for ranked lists: when the order changes, each item slides from its old
 * place to its new one, so a track climbing from 7 to 2 is seen climbing.
 * Items (any depth) need a stable `data-key`. Places are kept relative to the
 * list, so scrolling in between doesn't count as moving, and new data in the
 * same order (a cover that came in) moves nothing. Only what can be followed
 * slides: an item whose old place is off screen fades in from the left like a
 * new one, and one that leaves the screen just goes. Runs only in answer to a
 * change (never on first paint) and not without motion.
 */
export function useFlip<T extends HTMLElement>(dep: unknown): React.RefObject<T> {
	const ref = useRef<T>(null);
	const motion = useMotion();
	const prev = useRef<{ dep: unknown; order: string; width: number; at: Map<string, { x: number; y: number }> }>();
	const moving = useRef(new Map<HTMLElement, Animation>());
	// After every render: a rank mark or a resized shelf can shift items without new data.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const items = Array.from(el.querySelectorAll<HTMLElement>("[data-key]"));
		const base = layoutPlace(el);
		const at = new Map<string, { x: number; y: number }>();
		for (const item of items) {
			const p = layoutPlace(item);
			at.set(item.dataset.key ?? "", { x: p.x - base.x, y: p.y - base.y });
		}
		const order = [...at.keys()].join("\n");
		const was = prev.current;
		prev.current = { dep, order, width: el.clientWidth, at };
		// Another width is another grid: the old places mean nothing in it.
		if (!motion || !was || was.dep === dep || was.order === order || was.width !== el.clientWidth) return;
		if (typeof el.animate !== "function") return;
		const top = el.getBoundingClientRect().top;
		const visible = (y: number, height: number) => top + y + height > 0 && top + y < window.innerHeight;
		// Read everything first, then start: mixing the two would lay the page out once per item.
		const plan = items.map((item) => {
			const key = item.dataset.key ?? "";
			const to = at.get(key) ?? { x: 0, y: 0 };
			let from = was.at.get(key);
			const running = moving.current.get(item);
			if (from && running?.playState === "running") {
				// Caught in the middle of a slide: go on from where it is seen.
				const m = new DOMMatrixReadOnly(getComputedStyle(item).transform);
				from = { x: from.x + m.e, y: from.y + m.f };
			}
			const height = item.offsetHeight;
			return { item, to, from: from && visible(from.y, height) ? from : undefined, shown: visible(to.y, height) };
		});
		for (const a of moving.current.values()) a.cancel();
		moving.current.clear();
		for (const { item, to, from, shown } of plan) {
			if (!shown) continue;
			if (!from) {
				item.animate(
					[
						{ opacity: 0, transform: "translateX(-16px)" },
						{ opacity: 1, transform: "none" },
					],
					{ duration: SHORT, delay: 120, easing: GLIDE, fill: "backwards" },
				);
				continue;
			}
			const dx = from.x - to.x;
			const dy = from.y - to.y;
			if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
			const slide = item.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
				duration: MID,
				easing: GLIDE,
			});
			moving.current.set(item, slide);
		}
	});
	return ref;
}

/** v kept between a and b. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
