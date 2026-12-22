/** The Genres page's showpiece. Rules for everything that moves: motion.tsx. */
import { useEffect, useRef, useState } from "react";
import { genreTitle } from "../../../app/format";
import { t } from "../../../shared/i18n/i18n";
import type { Tone } from "../../brand";
import { clamp, isLite, useMotion } from "./motion";

export interface InkItem {
	name: string;
	/** 0..1 */
	share: number;
	tone: Tone;
}

const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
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
