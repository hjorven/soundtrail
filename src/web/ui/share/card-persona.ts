/** Share card: your listening type. */
import type { Persona } from "../insights";
import { fit, font, type Palette, wrap } from "./canvas";

/** The type: its name big in the accent, one line, the rule it passed, three facts. */
export function drawPersona(
	ctx: CanvasRenderingContext2D,
	per: Persona,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	k: number,
	p: Palette,
	centre: boolean,
) {
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	let size = 140 * u * k;
	ctx.font = font(900, size);
	while (ctx.measureText(per.name).width > bw && size > 40 * u) {
		size -= 4 * u;
		ctx.font = font(900, size);
	}
	const facts = per.facts.slice(0, 3);
	// Laid out twice: once to measure, then (on the tall card, centred in the box) to draw.
	const run = (top: number, paint: boolean) => {
		let y = top + size * 0.9;
		ctx.fillStyle = p.accent;
		ctx.font = font(900, size);
		if (paint) ctx.fillText(fit(ctx, per.name, bw), bx, y);
		y += 40 * u * k;
		ctx.fillStyle = p.fg;
		ctx.font = font(800, 48 * u * k);
		for (const l of wrap(ctx, per.line, bw)) {
			y += 56 * u * k;
			if (paint) ctx.fillText(l, bx, y);
		}
		ctx.fillStyle = p.sub;
		ctx.font = font(600, 28 * u * k);
		y += 16 * u * k;
		for (const l of wrap(ctx, per.why, bw)) {
			y += 38 * u * k;
			if (paint) ctx.fillText(l, bx, y);
		}
		y += 64 * u * k;
		const rh = Math.min(120 * u * k, (by + bh - y) / Math.max(1, facts.length));
		let end = y;
		for (const [label, value] of facts) {
			if (y + 52 * u * k > by + bh) break;
			if (paint) {
				ctx.fillStyle = p.sub;
				ctx.font = font(700, 26 * u * k);
				ctx.fillText(fit(ctx, label, bw), bx, y);
				ctx.fillStyle = p.fg;
				ctx.font = font(800, 44 * u * k);
				ctx.fillText(fit(ctx, value, bw), bx, y + 52 * u * k);
			}
			end = y + 64 * u * k;
			y += Math.max(rh, 100 * u);
		}
		return end - top;
	};
	run(centre ? by + Math.max(0, (bh - run(by, false)) / 2) : by, true);
}
