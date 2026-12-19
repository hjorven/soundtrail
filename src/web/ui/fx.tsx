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
import { genreTitle } from "../../app/format";
import { useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import type { TopArtist } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { duration } from "./components";

/* ---------------- the switch ---------------- */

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

/* ---------------- weak devices ---------------- */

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

/* ---------------- haptics ---------------- */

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

/* ---------------- entrances ---------------- */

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

/* ---------------- rolling numbers ---------------- */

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

/* ---------------- ink genres ---------------- */

export interface InkItem {
	name: string;
	/** 0..1 */
	share: number;
	tone: Tone;
}

const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const HOMES_WIDE = [
	[0.17, 0.36],
	[0.42, 0.3],
	[0.7, 0.36],
	[0.28, 0.74],
	[0.55, 0.72],
	[0.83, 0.7],
];
const HOMES_NARROW = [
	[0.29, 0.2],
	[0.72, 0.24],
	[0.28, 0.5],
	[0.72, 0.53],
	[0.3, 0.8],
	[0.72, 0.82],
];

/**
 * Genres as drops of ink: drag one into another and they flow into one shape
 * that shows their combined share; let go and they pull apart. Solid data
 * colours only; the effect is shape (a metaball field on a canvas).
 */
export function InkGenres({ items }: { items: InkItem[] }) {
	const motion = useMotion();
	const motionRef = useRef(motion);
	motionRef.current = motion;
	const stageRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [info, setInfo] = useState(t("Drag one genre into another to add them up."));
	const list = items.slice(0, 6);
	const sig = list.map((g) => `${g.name}:${Math.round(g.share * 100)}`).join("|");

	// biome-ignore lint/correctness/useExhaustiveDependencies: sig stands for the list's content
	useEffect(() => {
		const stage = stageRef.current;
		const cv = canvasRef.current;
		if (!stage || !cv || list.length < 2) return;
		const ac = new AbortController();
		const on = { signal: ac.signal };
		const calm = () => !motionRef.current || isLite();
		const bg = hex("#1f2421");
		const btns = [...stage.querySelectorAll<HTMLButtonElement>(".ink-handle")];
		const blobs = list.map((g, i) => ({
			n: genreTitle(g.name),
			s: Math.max(1, Math.round(g.share * 100)),
			rgb: hex(g.tone.bg),
			ink: g.tone.ink,
			x: 0,
			y: 0,
			hx: 0,
			hy: 0,
			vx: 0,
			vy: 0,
			r: 0,
			init: false,
			btn: btns[i],
		}));
		type Blob = (typeof blobs)[number];
		let W = 0;
		let H = 0;
		let S = 1.5;
		let ctx: CanvasRenderingContext2D | null = null;
		let off: HTMLCanvasElement | null = null;
		let octx: CanvasRenderingContext2D | null = null;
		let img: ImageData | null = null;
		let drag: Blob | null = null;
		let partner: Blob | null = null;
		let raf = 0;
		let dox = 0;
		let doy = 0;
		let lastInfo = "";

		const say = (t: string) => {
			if (t !== lastInfo) {
				lastInfo = t;
				setInfo(t);
			}
		};

		function draw() {
			if (!img || !ctx || !off || !octx) return;
			const d = img.data;
			const ow = off.width;
			const oh = off.height;
			let p = 0;
			for (let j = 0; j < oh; j++) {
				const y = (j + 0.5) * S;
				for (let i = 0; i < ow; i++) {
					const x = (i + 0.5) * S;
					let sum = 0;
					let best = 0;
					let bi = 0;
					for (let q = 0; q < blobs.length; q++) {
						const b = blobs[q];
						const dx = x - b.x;
						const dy = y - b.y;
						let v = (b.r * b.r) / (dx * dx + dy * dy + 1);
						v *= v;
						sum += v;
						if (v > best) {
							best = v;
							bi = q;
						}
					}
					const a = clamp((sum - 1) * blobs[bi].r * 0.21 + 0.5, 0, 1);
					const c = blobs[bi].rgb;
					d[p] = bg[0] + (c[0] - bg[0]) * a;
					d[p + 1] = bg[1] + (c[1] - bg[1]) * a;
					d[p + 2] = bg[2] + (c[2] - bg[2]) * a;
					d[p + 3] = 255;
					p += 4;
				}
			}
			octx.putImageData(img, 0, 0);
			ctx.clearRect(0, 0, W, H);
			ctx.imageSmoothingEnabled = true;
			ctx.drawImage(off, 0, 0, W, H);
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			const font = (w: number, px: number) => `${w} ${px}px Figtree, Helvetica, Arial, sans-serif`;
			const merged = drag && partner;
			for (const b of blobs) {
				if (merged && (b === drag || b === partner)) continue;
				ctx.fillStyle = b.ink;
				const fs = b.r < 34 || b.n.length > 10 ? 11 : 13;
				ctx.font = font(800, fs + 3);
				ctx.fillText(t("{n}%", { n: b.s }), b.x, b.y - fs * 0.6);
				if (b.r >= 30) {
					ctx.font = font(700, fs);
					const label =
						ctx.measureText(b.n).width > b.r * 1.8 ? `${b.n.slice(0, Math.max(3, Math.floor(b.r / 4.5)))}…` : b.n;
					ctx.fillText(label, b.x, b.y + fs * 0.8);
				}
			}
			if (drag && partner) {
				const a = drag;
				const b = partner;
				const w = a.r * a.r + b.r * b.r;
				const cx = (a.x * a.r * a.r + b.x * b.r * b.r) / w;
				const cy = (a.y * a.r * a.r + b.y * b.r * b.r) / w;
				ctx.fillStyle = (a.r >= b.r ? a : b).ink;
				ctx.font = font(900, 22);
				ctx.fillText(t("{n}%", { n: a.s + b.s }), cx, cy);
			}
			for (const b of blobs) {
				if (!b.btn) continue;
				b.btn.style.width = b.btn.style.height = `${b.r * 2}px`;
				b.btn.style.transform = `translate(${b.x - b.r}px, ${b.y - b.r}px)`;
			}
		}

		function layout() {
			if (!cv || !stage) return;
			const r = cv.getBoundingClientRect();
			const dpr = Math.min(2, window.devicePixelRatio || 1);
			W = r.width;
			H = r.height;
			if (W < 10 || H < 10) return;
			cv.width = Math.round(W * dpr);
			cv.height = Math.round(H * dpr);
			ctx = cv.getContext("2d");
			ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
			// The field is computed at 1/S resolution; weak devices compute a coarser one.
			S = (W > 700 ? 1.5 : 1.25) * (isLite() ? 2 : 1);
			const narrow = W < 560;
			const k = narrow ? 0.8 : clamp(W / 820, 0.7, 1);
			const homes = narrow ? HOMES_NARROW : HOMES_WIDE;
			// Radius follows the share, between a readable minimum and a maximum that still leaves room to drag.
			const top = Math.max(...blobs.map((b) => b.s));
			blobs.forEach((b, i) => {
				b.r = clamp(Math.sqrt(b.s / top) * 68, 26, 68) * k;
				b.hx = homes[i][0] * W;
				b.hy = homes[i][1] * H;
				if (!b.init || calm()) {
					b.x = b.hx;
					b.y = b.hy;
					b.init = true;
				}
			});
			off = document.createElement("canvas");
			off.width = Math.ceil(W / S);
			off.height = Math.ceil(H / S);
			octx = off.getContext("2d");
			img = octx?.createImageData(off.width, off.height) ?? null;
			draw();
		}

		function findPartner() {
			if (!drag) {
				partner = null;
				return;
			}
			if (partner) {
				if (Math.hypot(drag.x - partner.hx, drag.y - partner.hy) < (drag.r + partner.r) * 2.1) return;
				partner = null;
			}
			let bd = 1e9;
			for (const b of blobs) {
				if (b === drag) continue;
				const d = Math.hypot(drag.x - b.x, drag.y - b.y);
				if (d < (drag.r + b.r) * 1.25 && d < bd) {
					bd = d;
					partner = b;
				}
			}
		}

		function step() {
			raf = 0;
			findPartner();
			say(
				drag && partner
					? t("{a} + {b}: {n}% of your plays", { a: drag.n, b: partner.n, n: drag.s + partner.s })
					: drag
						? t("Bring it close to another genre.")
						: t("Drag one genre into another to add them up."),
			);
			let moving = false;
			for (const b of blobs) {
				if (b === drag) continue;
				let tx = b.hx;
				let ty = b.hy;
				if (b === partner && drag) {
					const dx = b.hx - drag.x;
					const dy = b.hy - drag.y;
					const l = Math.hypot(dx, dy) || 1;
					const k = (drag.r + b.r) * 0.5;
					tx = drag.x + (dx / l) * k;
					ty = drag.y + (dy / l) * k;
				}
				if (calm()) {
					b.x = tx;
					b.y = ty;
					b.vx = b.vy = 0;
					continue;
				}
				b.vx = (b.vx + (tx - b.x) * 0.09) * 0.8;
				b.vy = (b.vy + (ty - b.y) * 0.09) * 0.8;
				b.x += b.vx;
				b.y += b.vy;
				if (Math.abs(b.vx) + Math.abs(b.vy) > 0.03 || Math.abs(tx - b.x) + Math.abs(ty - b.y) > 0.3) moving = true;
				else {
					b.x = tx;
					b.y = ty;
				}
			}
			draw();
			if (moving) kick();
		}
		const kick = () => {
			if (!raf) raf = requestAnimationFrame(step);
		};
		const point = (e: PointerEvent) => {
			const r = cv.getBoundingClientRect();
			return [e.clientX - r.left, e.clientY - r.top];
		};
		const release = () => {
			if (!drag) return;
			drag = null;
			partner = null;
			cv.classList.remove("is-grabbing");
			kick();
		};
		cv.addEventListener(
			"pointerdown",
			(e) => {
				const [x, y] = point(e);
				let hit: Blob | null = null;
				let bd = 1e9;
				for (const b of blobs) {
					const d = Math.hypot(x - b.x, y - b.y);
					if (d < b.r * 1.1 && d < bd) {
						bd = d;
						hit = b;
					}
				}
				if (!hit) return;
				drag = hit;
				dox = hit.x - x;
				doy = hit.y - y;
				cv.setPointerCapture(e.pointerId);
				cv.classList.add("is-grabbing");
				kick();
			},
			on,
		);
		cv.addEventListener(
			"pointermove",
			(e) => {
				if (!drag) return;
				const [x, y] = point(e);
				drag.x = clamp(x + dox, 0, W);
				drag.y = clamp(y + doy, 0, H);
				kick();
			},
			on,
		);
		cv.addEventListener("pointerup", release, on);
		cv.addEventListener("pointercancel", release, on);
		for (const b of blobs) {
			b.btn?.addEventListener(
				"keydown",
				(e) => {
					const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
					if (e.key === "Escape") return release();
					if (!m) return;
					e.preventDefault();
					drag = b;
					b.x = clamp(b.x + m[0] * 18, 0, W);
					b.y = clamp(b.y + m[1] * 18, 0, H);
					kick();
				},
				on,
			);
			b.btn?.addEventListener("blur", () => drag === b && release(), on);
		}
		const ro = new ResizeObserver(layout);
		ro.observe(stage);
		void document.fonts?.ready.then(draw);
		return () => {
			ac.abort();
			ro.disconnect();
			cancelAnimationFrame(raf);
		};
	}, [sig]);

	if (list.length < 2) return null;
	return (
		<figure className="panel play-stage">
			<div className="panel-head">
				<h2>{t("Mix your genres")}</h2>
				<span className="panel-aside" role="status">
					{info}
				</span>
			</div>
			<div className="ink-stage" ref={stageRef}>
				<canvas ref={canvasRef} />
				{list.map((g) => (
					<button
						key={g.name}
						type="button"
						className="ink-handle"
						aria-label={t("{name}, {n}% of plays. Arrow keys move it towards another genre.", {
							name: g.name,
							n: Math.round(g.share * 100),
						})}
					/>
				))}
			</div>
		</figure>
	);
}

/* ---------------- artist orbit ---------------- */

const NS = "http://www.w3.org/2000/svg";
function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
	const e = document.createElementNS(NS, tag);
	for (const k in attrs) e.setAttribute(k, String(attrs[k]));
	parent?.appendChild(e);
	return e;
}

/**
 * The top artists circling "you": the more plays, the closer and bigger.
 * Drag (or arrow keys) to spin; pick an artist to see who it is. The ring in
 * the middle is the logo's "you are here".
 */
export function ArtistOrbit({
	artists,
	tones,
	href,
}: {
	artists: TopArtist[];
	tones: Tone[];
	href: (a: TopArtist) => string;
}) {
	const motion = useMotion();
	const motionRef = useRef(motion);
	motionRef.current = motion;
	const stageRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const [sel, setSel] = useState(-1);
	const { rank } = useApp();
	const byTime = rank === "minutes" && artists.some((a) => a.durationMs !== undefined);
	const list = artists.slice(0, 10);
	const sig = `${byTime}|${list.map((a) => `${a.uri || a.name}:${a.count ?? ""}:${a.durationMs ?? ""}`).join("|")}`;

	// biome-ignore lint/correctness/useExhaustiveDependencies: sig stands for the list's content
	useEffect(() => {
		const stage = stageRef.current;
		const svg = svgRef.current;
		if (!stage || !svg || list.length < 3) return;
		const ac = new AbortController();
		const on = { signal: ac.signal };
		const calm = () => !motionRef.current || isLite();
		// Without play counts (stats.fm Free) the rank is the weight.
		const weight = list.map((a, i) => (byTime ? (a.durationMs ?? 0) : (a.count ?? list.length - i)));
		const max = Math.max(...weight);
		const min = Math.min(...weight);
		const base = list.map((_, i) => i * 2.39996 + 0.6);
		let W = 0;
		let H = 0;
		let cx = 0;
		let cy = 0;
		let theta = 0;
		let av = 0;
		let raf = 0;
		let moved = 0;
		let drag: { a: number } | null = null;
		let current = -1;
		let nodes: { g: SVGGElement; orb: SVGCircleElement; ring: SVGCircleElement; rr: number; speed: number }[] = [];

		const pos = (i: number) => {
			const a = base[i] + theta * nodes[i].speed;
			return [cx + Math.cos(a) * nodes[i].rr, cy + Math.sin(a) * nodes[i].rr];
		};
		const place = () => {
			nodes.forEach((n, i) => {
				const [x, y] = pos(i);
				n.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
			});
		};
		const select = (i: number) => {
			if (nodes[current]) {
				nodes[current].orb.setAttribute("stroke", "#2b312d");
				nodes[current].ring.setAttribute("stroke", "none");
			}
			current = i;
			if (nodes[i]) {
				nodes[i].orb.setAttribute("stroke", "#2ce5a0");
				nodes[i].ring.setAttribute("stroke", "#2ce5a0");
			}
			setSel(i);
		};
		function build() {
			if (!stage || !svg) return;
			const r = stage.getBoundingClientRect();
			W = r.width;
			H = r.height;
			if (W < 10 || H < 10) return;
			cx = W / 2;
			cy = H / 2;
			svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
			svg.innerHTML = "";
			nodes = [];
			const R = Math.min(W, H) / 2 - 34;
			const minR = Math.max(64, R * 0.38);
			const k = clamp(Math.min(W, H) / 400, 0.7, 1);
			const orbits = sv("g", {}, svg);
			sv("circle", { cx, cy, r: 15, fill: "#2ce5a0" }, svg);
			sv("circle", { cx, cy, r: 5.4, fill: "#1f2421" }, svg);
			const centre = sv(
				"text",
				{ x: cx, y: cy + 31, "text-anchor": "middle", fill: "#a7b0ab", "font-size": 12, "font-weight": 700 },
				svg,
			);
			centre.textContent = t("you");
			const arts = sv("g", {}, svg);
			list.forEach((a, i) => {
				const far = max === min ? i / Math.max(1, list.length - 1) : (max - weight[i]) / (max - min);
				const rr = minR + (R - minR) * far ** 0.9;
				const size = (13 + 17 * Math.sqrt(weight[i] / max)) * k;
				const orb = sv(
					"circle",
					{
						cx,
						cy,
						r: rr,
						fill: "none",
						stroke: "#2b312d",
						"stroke-width": 3,
						"stroke-linecap": "round",
						"stroke-dasharray": "0.01 10",
					},
					orbits,
				);
				const g = sv("g", { class: "orbit-node", tabindex: 0, role: "button" }, arts);
				g.setAttribute(
					"aria-label",
					t("Number {n}: {name}", { n: i + 1, name: a.name }) +
						(a.count !== undefined ? `, ${tn(a.count, "{n} play", "{n} plays", a.count.toLocaleString(LOCALE))}` : ""),
				);
				// Invisible 44 px touch target; the visible circle stays its true size.
				sv("circle", { r: Math.max(22, size + 4), fill: "none", "pointer-events": "all" }, g);
				const ring = sv("circle", { r: size + 4, fill: "none", stroke: "none", "stroke-width": 2 }, g);
				sv("circle", { r: size, fill: tones[i].bg }, g);
				const letter = sv(
					"text",
					{
						"text-anchor": "middle",
						"dominant-baseline": "central",
						fill: tones[i].ink,
						"font-size": Math.round(size * 0.8),
						"font-weight": 900,
					},
					g,
				);
				letter.textContent = a.name.trim().charAt(0).toUpperCase();
				if (a.image) {
					const im = sv(
						"image",
						{
							href: a.image,
							x: -size,
							y: -size,
							width: size * 2,
							height: size * 2,
							preserveAspectRatio: "xMidYMid slice",
						},
						g,
					);
					im.style.clipPath = "circle(50%)";
					im.addEventListener("error", () => im.remove(), on);
				}
				g.addEventListener("focus", () => select(i), on);
				g.addEventListener(
					"keydown",
					(e) => {
						const d =
							e.key === "ArrowLeft" || e.key === "ArrowUp"
								? -1
								: e.key === "ArrowRight" || e.key === "ArrowDown"
									? 1
									: 0;
						if (!d) return;
						e.preventDefault();
						if (calm()) {
							theta += d * 0.12;
							place();
						} else {
							av += d * 0.022;
							loop();
						}
					},
					on,
				);
				nodes.push({ g, orb, ring, rr, speed: 1.5 - 0.8 * far });
			});
			place();
			if (current >= 0) select(current);
		}
		const frame = () => {
			raf = 0;
			if (drag) return;
			theta += av;
			av *= 0.94;
			place();
			if (Math.abs(av) > 0.0004) loop();
			else av = 0;
		};
		const loop = () => {
			if (!raf) raf = requestAnimationFrame(frame);
		};
		const angle = (e: PointerEvent) => {
			const r = svg.getBoundingClientRect();
			return Math.atan2(e.clientY - r.top - cy, e.clientX - r.left - cx);
		};
		svg.addEventListener(
			"pointerdown",
			(e) => {
				drag = { a: angle(e) };
				moved = 0;
				av = 0;
				svg.setPointerCapture(e.pointerId);
				svg.classList.add("is-grabbing");
			},
			on,
		);
		svg.addEventListener(
			"pointermove",
			(e) => {
				if (!drag) return;
				const a = angle(e);
				let d = a - drag.a;
				if (d > Math.PI) d -= 2 * Math.PI;
				if (d < -Math.PI) d += 2 * Math.PI;
				drag.a = a;
				theta += d;
				moved += Math.abs(d);
				av = d * 0.8;
				place();
			},
			on,
		);
		const up = (e: PointerEvent) => {
			if (!drag) return;
			drag = null;
			svg.classList.remove("is-grabbing");
			// A press without a drag is a pick.
			if (moved < 0.03) {
				const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".orbit-node");
				const i = nodes.findIndex((n) => n.g === el);
				// Focus has already picked a pressed artist; a press on empty space clears the pick.
				select(i);
			}
			if (calm()) av = 0;
			else loop();
		};
		svg.addEventListener("pointerup", up, on);
		svg.addEventListener("pointercancel", up, on);
		const ro = new ResizeObserver(build);
		ro.observe(stage);
		return () => {
			ac.abort();
			ro.disconnect();
			cancelAnimationFrame(raf);
			svg.innerHTML = "";
		};
	}, [sig]);

	if (list.length < 3) return null;
	const picked = list[sel];
	return (
		<figure className="panel play-stage">
			<div className="panel-head">
				<h2>{t("Your orbit")}</h2>
				<span className="panel-aside" role="status">
					{picked ? (
						<>
							#{sel + 1} {picked.name}
							{byTime && picked.durationMs !== undefined
								? ` · ${duration(picked.durationMs)}`
								: picked.count !== undefined &&
									` · ${tn(picked.count, "{n} play", "{n} plays", picked.count.toLocaleString(LOCALE))}`}{" "}
							·{" "}
							<a className="credit" href={href(picked)} target="_blank" rel="noreferrer noopener">
								{t("Open in Spotify")}
								<span className="sr-only">{t(" (opens in a new tab)")}</span>
							</a>
						</>
					) : byTime ? (
						t("Closer means more listening time. Drag to spin, pick an artist.")
					) : (
						t("Closer means more plays. Drag to spin, pick an artist.")
					)}
				</span>
			</div>
			<div className="orbit-stage" ref={stageRef}>
				<svg ref={svgRef} aria-label={t("Your top artists in orbit. Arrow keys spin it.")} />
			</div>
		</figure>
	);
}

/* ---------------- lists that reorder ---------------- */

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
