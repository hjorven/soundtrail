/** Share card: your numbers. */

import { fit, font, type Palette } from "./canvas";
import type { Card, Format } from "./card";

/** The big total and what it counts; returns where the label's baseline ends up. */
export function drawTotal(
	ctx: CanvasRenderingContext2D,
	nb: NonNullable<Card["numbers"]>,
	x: number,
	top: number,
	w: number,
	size: number,
	u: number,
	s: number,
	p: Palette,
	paint = true,
): number {
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	let big = size;
	ctx.font = font(900, big);
	while (ctx.measureText(nb.big).width > w && big > 40 * u) {
		big -= 4 * u;
		ctx.font = font(900, big);
	}
	const y = top + big * 0.9;
	const label = y + 60 * u * s;
	if (paint) {
		ctx.fillStyle = p.accent;
		ctx.fillText(nb.big, x, y);
		ctx.fillStyle = p.sub;
		ctx.font = font(700, 40 * u * s);
		ctx.fillText(fit(ctx, nb.bigLabel, w), x, label);
	}
	return label;
}

/**
 * The numbers card: the total on top (in the wide format it stands under the title instead),
 * then the facts in a grid. Facts and total scale together until they fit the box, and the
 * story card centres them so its lower half isn't left empty. Returns each row's strip.
 */
export function drawFacts(
	ctx: CanvasRenderingContext2D,
	nb: NonNullable<Card["numbers"]>,
	format: Format,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	k: number,
	p: Palette,
): [number, number][] {
	const wide = format === "wide";
	const cols = format === "square" && nb.facts.length > 4 ? 3 : 2;
	const rows = Math.ceil(nb.facts.length / cols);
	const rowH = (s: number) => 150 * u * s;
	const factsH = (s: number) => (rows ? rows * rowH(s) - 50 * u * s : 0);
	const bigSize = (format === "story" ? 190 : 150) * u;
	const total = (s: number) =>
		wide ? factsH(s) : drawTotal(ctx, nb, bx, by, bw, bigSize, u, s, p, false) - by + 96 * u * s + factsH(s);
	let s = wide ? 1.5 : k;
	while (total(s) > bh && s > 0.6) s -= 0.05;
	const top = by + (format === "square" ? 0 : Math.max(0, (bh - total(s)) / 2));
	const bands: [number, number][] = [];
	let y = top;
	if (!wide) {
		y = drawTotal(ctx, nb, bx, top, bw, bigSize, u, s, p) + 96 * u * s;
		bands.push([by, y - 40 * u * s]);
	}
	const cw = bw / cols;
	const room = cw - 24 * u;
	for (let r = 0; r < rows; r++) bands.push([y + rowH(s) * r - 20 * u * s, y + rowH(s) * (r + 1) - 20 * u * s]);
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	nb.facts.forEach(([label, value], i) => {
		const fx = bx + (i % cols) * cw;
		const fy = y + Math.floor(i / cols) * rowH(s) + 28 * u * s;
		ctx.fillStyle = p.sub;
		ctx.font = font(700, 28 * u * s);
		ctx.fillText(fit(ctx, label, room), fx, fy);
		// A long value (an artist's name) gets a little smaller before it is cut.
		let vs = 50 * u * s;
		ctx.font = font(800, vs);
		while (ctx.measureText(value).width > room && vs > 38 * u * s) {
			vs -= 2 * u;
			ctx.font = font(800, vs);
		}
		ctx.fillStyle = p.fg;
		ctx.fillText(fit(ctx, value, room), fx, fy + 60 * u * s);
	});
	if (bands.length) bands[bands.length - 1][1] = Math.max(bands[bands.length - 1][1], by + bh);
	return bands;
}
