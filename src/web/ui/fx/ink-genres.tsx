/** The Genres page's showpiece. Rules for everything that moves: motion.tsx. */
import { useEffect, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../../app/format";
import { t } from "../../../shared/i18n/i18n";
import type { Tone } from "../../brand";
import { MAX_DROPS, mix, placeDrops, stepClock } from "./ink-layout";
import { clamp, isLite, useMotion } from "./motion";

export interface InkItem {
	name: string;
	/** 0..1 of all plays (or of the listening time) */
	share: number;
	/** Part that is this genre and another one at once, by the other's name (see TopGenre). */
	both?: Record<string, number>;
	tone: Tone;
}

const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
/** "41% of plays", or of the listening time when the page ranks by time. */
export const shareText = (share: number, byTime: boolean) =>
	byTime ? t("{p} of listening time", { p: formatShare(share) }) : t("{p} of plays", { p: formatShare(share) });

/**
 * Genres as drops of ink: drag one into another and they flow into one shape
 * that shows the plays that are one or the other, and how many are both. The
 * more they share, the deeper they flow into each other; let go and they pull
 * apart. Solid data colours only; the effect is shape (a metaball field on a
 * canvas). Only the drops take a finger, so the page scrolls between them.
 */
export function InkGenres({ items, byTime }: { items: InkItem[]; byTime: boolean }) {
	const motion = useMotion();
	const motionRef = useRef(motion);
	motionRef.current = motion;
	const stageRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [info, setInfo] = useState(t("Drag one genre into another to add them up."));
	const list = items.slice(0, MAX_DROPS);
	const sig = JSON.stringify([byTime, list.map((g) => [g.name, g.share, g.both])]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: sig stands for the list's content
	useEffect(() => {
		const stage = stageRef.current;
		const cv = canvasRef.current;
		if (!stage || !cv || list.length < 2) return;
		const ac = new AbortController();
		const on = { signal: ac.signal };
		const calm = () => !motionRef.current || isLite();
		const bg = hex("#1f2421");
		const text = getComputedStyle(stage).color;
		const btns = [...stage.querySelectorAll<HTMLButtonElement>(".ink-handle")];
		const blobs = list.map((g, i) => ({
			key: g.name,
			n: genreTitle(g.name),
			s: g.share,
			both: g.both,
			rgb: hex(g.tone.bg),
			ink: g.tone.ink,
			x: 0,
			y: 0,
			hx: 0,
			hy: 0,
			vx: 0,
			vy: 0,
			r: 0,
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
		/** A tap is not a mix: the drop has to be moved first. */
		let pulled = false;
		let sx = 0;
		let sy = 0;
		const clock = stepClock();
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

		const mixOf = (a: Blob, b: Blob) => mix(a.s, b.s, a.both?.[b.key]);
		const whole = (share: number) => Math.round(share * 100);

		function mixText(a: Blob, b: Blob): string {
			const m = mixOf(a, b);
			const names = { a: a.n, b: b.n };
			if (whole(m.from) !== whole(m.to)) {
				const range = { ...names, from: whole(m.from), to: whole(m.to) };
				return byTime
					? t("{a} + {b}: {from} to {to}% of your listening time", range)
					: t("{a} + {b}: {from} to {to}% of your plays", range);
			}
			const sum = { ...names, n: whole(m.from) };
			const text = byTime ? t("{a} + {b}: {n}% of your listening time", sum) : t("{a} + {b}: {n}% of your plays", sum);
			if (m.both === undefined) return text;
			return `${text}, ${m.both > 0 ? t("{p} is both", { p: formatShare(m.both) }) : t("nothing is both")}`;
		}

		function nameFits(c: CanvasRenderingContext2D, b: Blob, font: string): boolean {
			c.font = font;
			return b.r >= 30 && c.measureText(b.n).width <= b.r * 1.75;
		}
		function shorten(c: CanvasRenderingContext2D, name: string, room: number): string {
			if (c.measureText(name).width <= room) return name;
			const chars = [...name];
			while (chars.length > 3 && c.measureText(`${chars.join("")}…`).width > room) chars.pop();
			return `${chars.join("").trimEnd()}…`;
		}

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
			for (const b of blobs) {
				if (partner && (b === drag || b === partner)) continue;
				const fs = b.r < 34 || b.n.length > 10 ? 11 : 13;
				const inside = nameFits(ctx, b, font(700, fs));
				ctx.fillStyle = b.ink;
				if (inside) ctx.fillText(b.n, b.x, b.y + fs * 0.8);
				const pct = formatShare(b.s);
				ctx.font = font(800, fs + 3);
				if (ctx.measureText(pct).width > b.r * 1.8) ctx.font = font(800, 10);
				ctx.fillText(pct, b.x, inside ? b.y - fs * 0.6 : b.y);
				if (inside) continue;
				ctx.font = font(700, 11);
				ctx.fillStyle = text;
				const label = shorten(ctx, b.n, Math.min(150, W * 0.42));
				const half = ctx.measureText(label).width / 2 + 2;
				ctx.fillText(label, clamp(b.x, half, W - half), Math.min(H - 8, b.y + b.r + 11));
			}
			if (drag && partner) {
				const a = drag;
				const b = partner;
				const w = a.r * a.r + b.r * b.r;
				const cx = (a.x * a.r * a.r + b.x * b.r * b.r) / w;
				const cy = (a.y * a.r * a.r + b.y * b.r * b.r) / w;
				const m = mixOf(a, b);
				const [from, to] = [whole(m.from), whole(m.to)];
				ctx.fillStyle = (a.r >= b.r ? a : b).ink;
				ctx.font = font(900, 22);
				ctx.fillText(from === to ? formatShare(m.from) : t("{from} to {to}%", { from, to }), cx, cy);
			}
			for (const b of blobs) {
				if (!b.btn) continue;
				// At least 44 px for a finger, however small the drop.
				const half = Math.max(22, b.r);
				b.btn.style.width = b.btn.style.height = `${half * 2}px`;
				b.btn.style.transform = `translate(${b.x - half}px, ${b.y - half}px)`;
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
			const places = placeDrops(
				blobs.map((b) => b.s),
				W,
				H,
			);
			blobs.forEach((b, i) => {
				b.r = places[i].r;
				b.hx = places[i].x;
				b.hy = places[i].y;
				// A new size (a turned phone, a dragged window) is a new stage, nothing to glide to.
				if (b === drag) return;
				b.x = b.hx;
				b.y = b.hy;
				b.vx = b.vy = 0;
			});
			off = document.createElement("canvas");
			off.width = Math.ceil(W / S);
			off.height = Math.ceil(H / S);
			octx = off.getContext("2d");
			img = octx?.createImageData(off.width, off.height) ?? null;
			draw();
		}

		function findPartner() {
			if (!drag || !pulled) {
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

		function step(now: number) {
			raf = 0;
			const steps = clock.steps(now);
			findPartner();
			say(
				drag && partner
					? mixText(drag, partner)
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
					const k = (drag.r + b.r) * (0.72 - 0.42 * mixOf(drag, b).depth);
					tx = drag.x + (dx / l) * k;
					ty = drag.y + (dy / l) * k;
				}
				if (calm()) {
					b.x = tx;
					b.y = ty;
					b.vx = b.vy = 0;
					continue;
				}
				for (let i = 0; i < steps; i++) {
					b.vx = (b.vx + (tx - b.x) * 0.09) * 0.8;
					b.vy = (b.vy + (ty - b.y) * 0.09) * 0.8;
					b.x += b.vx;
					b.y += b.vy;
				}
				if (Math.abs(b.vx) + Math.abs(b.vy) > 0.03 || Math.abs(tx - b.x) + Math.abs(ty - b.y) > 0.3) moving = true;
				else {
					b.x = tx;
					b.y = ty;
				}
			}
			draw();
			if (moving) kick();
			else clock.stop();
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
			pulled = false;
			stage.classList.remove("is-grabbing");
			kick();
		};
		for (const b of blobs) {
			b.btn?.addEventListener(
				"pointerdown",
				(e) => {
					if (e.button !== 0) return;
					const [x, y] = point(e);
					release();
					drag = b;
					sx = x;
					sy = y;
					dox = b.x - x;
					doy = b.y - y;
					b.btn.setPointerCapture(e.pointerId);
					stage.classList.add("is-grabbing");
					kick();
				},
				on,
			);
			b.btn?.addEventListener(
				"pointermove",
				(e) => {
					if (drag !== b || !stage.classList.contains("is-grabbing")) return;
					const [x, y] = point(e);
					if (!pulled && Math.hypot(x - sx, y - sy) < 6) return;
					pulled = true;
					b.x = clamp(x + dox, 0, W);
					b.y = clamp(y + doy, 0, H);
					kick();
				},
				on,
			);
			b.btn?.addEventListener("pointerup", release, on);
			b.btn?.addEventListener("pointercancel", release, on);
			b.btn?.addEventListener(
				"keydown",
				(e) => {
					const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
					if (e.key === "Escape") return release();
					if (!m) return;
					e.preventDefault();
					drag = b;
					pulled = true;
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
						aria-label={`${genreTitle(g.name)}, ${shareText(g.share, byTime)}. ${t("Arrow keys move it towards another genre.")}`}
					/>
				))}
			</div>
		</figure>
	);
}
