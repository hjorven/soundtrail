/** Share card: your listening type. */
import type { Persona } from "../insights";
import { font, type Palette, sizeFor, whole, wrap } from "./canvas";
import type { Format } from "./card";

/**
 * The type: its name big in the accent, one line, the rule it passed, and the facts behind it: side by
 * side on the square card, below each other elsewhere. Returns the strips of its blocks. If the box is
 * too low, everything gets a little smaller, then the number of plays goes, never the fact that proves the type.
 */
export function drawPersona(
	ctx: CanvasRenderingContext2D,
	per: Persona,
	format: Format,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	k: number,
	p: Palette,
): [number, number][] {
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	const square = format === "square";
	const small = (s: number) => Math.max((square ? 31 : 28) * u, 28 * u * s);

	// Laid out first to measure, then to draw.
	const run = (top: number, s: number, facts: Persona["facts"], paint: boolean) => {
		const bands: [number, number][] = [];
		let y = top;
		/** Lines of text under each other; their strip is as high as the lines. */
		const block = (lines: string[], weight: number, size: number, colour: string, x = bx, from = y) => {
			ctx.font = font(weight, size);
			ctx.fillStyle = colour;
			lines.forEach((l, i) => {
				if (paint) ctx.fillText(l, x, from + size * (0.9 + i * 1.18));
			});
			return from + size * 1.18 * lines.length;
		};
		const lay = (text: string, weight: number, size: number, max: number, limit?: number) => {
			ctx.font = font(weight, size);
			return wrap(ctx, text, max, limit);
		};
		const next = (end: number, gap: number) => {
			bands.push([y, end + gap / 2]);
			y = end + gap;
		};
		// On one line as long as that is large, else on two.
		let nameSize = sizeFor(ctx, [per.name], 900, bw, 1, 140 * u * s, 84 * u);
		if (!whole(ctx, per.name, bw, 1)) nameSize = sizeFor(ctx, [per.name], 900, bw, 2, 120 * u * s, 60 * u);
		next(block(lay(per.name, 900, nameSize, bw, 2), 900, nameSize, p.accent), 14 * u * s);
		next(block(lay(per.line, 800, 48 * u * s, bw), 800, 48 * u * s, p.fg), 18 * u * s);
		next(block(lay(per.why, 600, small(s), bw), 600, small(s), p.sub), 44 * u * s);
		const valueSize = 44 * u * s;
		if (square) {
			const gap = 28 * u;
			const w = (bw - gap * (facts.length - 1)) / Math.max(1, facts.length);
			// Labels stand on the same bottom line, so each is next to its value and the values are level.
			const labels = facts.map(([label]) => lay(label, 700, small(s), w, 2));
			const labelH = Math.max(0, ...labels.map((l) => l.length)) * small(s) * 1.18;
			const vs = sizeFor(
				ctx,
				facts.map((f) => f[1]),
				800,
				w,
				2,
				valueSize,
				34 * u,
			);
			let end = y;
			facts.forEach(([, value], i) => {
				const x = bx + i * (w + gap);
				block(labels[i], 700, small(s), p.sub, x, y + labelH - labels[i].length * small(s) * 1.18);
				end = Math.max(end, block(lay(value, 800, vs, w, 2), 800, vs, p.fg, x, y + labelH));
			});
			next(end, 0);
		} else {
			for (const [label, value] of facts) {
				const under = block(lay(label, 700, small(s), bw, 1), 700, small(s), p.sub);
				next(block(lay(value, 800, valueSize, bw, 1), 800, valueSize, p.fg, bx, under), 24 * u * s);
			}
			y -= facts.length ? 24 * u * s : 0;
		}
		return { height: y - top, bands };
	};

	let facts = per.facts.slice(0, 3);
	let s = k;
	while (run(by, s, facts, false).height > bh) {
		if (s > k * 0.7) s -= 0.04;
		else if (facts.length > 1) {
			facts = facts.slice(1);
			s = k;
		} else break;
	}
	const spare = Math.max(0, bh - run(by, s, facts, false).height);
	return run(by + (square ? spare / 3 : spare / 2), s, facts, true).bands;
}
