/** Share card: your numbers. */

import { clamp, fit, font, type Palette, sizeFor } from "./canvas";
import type { Card, Format } from "./card";

/** The big total and what it counts; returns where the label's baseline ends up. */
export function drawTotal(
	ctx: CanvasRenderingContext2D,
	nb: { big: string; bigLabel: string },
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
		// It may end in the busiest hour: smaller rather than cut.
		ctx.font = font(700, sizeFor(ctx, [nb.bigLabel], 700, w, 1, 40 * u * s, 28 * u));
		ctx.fillText(fit(ctx, nb.bigLabel, w), x, label);
	}
	return label;
}

/**
 * The numbers card: the total on top (in the wide format it stands under the title instead),
 * then the facts in a grid. Facts and total scale together until they fit the box, and what is
 * left over goes above and below. A long value (an artist's name) takes a second line before it
 * is cut, and so does a label. Returns each row's strip.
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
	const cw = bw / cols;
	const room = cw - 24 * u;
	const bigSize = (format === "story" ? 190 : 150) * u;
	const lay = (s: number) => {
		const names = nb.facts.map(([label]) => label);
		const labelSize = sizeFor(
			ctx,
			names,
			700,
			room,
			1,
			Math.max((format === "square" ? 31 : 28) * u, 28 * u * s),
			28 * u,
		);
		const facts = nb.facts.map(([label, value]) => {
			ctx.font = font(700, labelSize);
			const labels = clamp(ctx, label, room, 2);
			const size = sizeFor(ctx, [value], 800, room, 2, 50 * u * s, 36 * u * s);
			ctx.font = font(800, size);
			return { labels, size, lines: clamp(ctx, value, room, 2) };
		});
		const rows: { facts: typeof facts; top: number; h: number }[] = [];
		for (let i = 0; i < facts.length; i += cols) {
			const row = facts.slice(i, i + cols);
			const values = Math.max(...row.map((f) => f.size * (0.95 + (f.lines.length - 1) * 1.05)));
			const top = labelSize * (0.05 + Math.max(...row.map((f) => f.labels.length)) * 1.2);
			rows.push({ facts: row, top, h: top + values + 44 * u * s });
		}
		const head = wide ? 0 : drawTotal(ctx, nb, bx, by, bw, bigSize, u, s, p, false) - by + 60 * u * s;
		return { labelSize, rows, head, height: head + rows.reduce((h, r) => h + r.h, 0) - 44 * u * s };
	};
	let s = wide ? 1.5 : k;
	while (lay(s).height > bh && s > 0.6) s -= 0.05;
	const { labelSize, rows, head, height } = lay(s);
	let y = by + Math.max(0, bh - height) / 2;
	const bands: [number, number][] = [];
	if (!wide) {
		drawTotal(ctx, nb, bx, y, bw, bigSize, u, s, p);
		y += head;
		bands.push([by, y - 22 * u * s]);
	}
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	for (const row of rows) {
		row.facts.forEach(({ labels, size, lines }, i) => {
			const x = bx + i * cw;
			ctx.fillStyle = p.sub;
			ctx.font = font(700, labelSize);
			// Right above the value, also beside a label of two lines.
			labels.forEach((l, j) => {
				ctx.fillText(l, x, y + row.top - labelSize * (0.4 + (labels.length - 1 - j) * 1.2));
			});
			ctx.fillStyle = p.fg;
			ctx.font = font(800, size);
			lines.forEach((l, j) => {
				ctx.fillText(l, x, y + row.top + size * (0.8 + j * 1.05));
			});
		});
		bands.push([y - 22 * u * s, y + row.h - 22 * u * s]);
		y += row.h;
	}
	if (bands.length) bands[bands.length - 1][1] = Math.max(bands[bands.length - 1][1], by + bh);
	return bands;
}
