/** Share card: your listening type. */
import type { Persona } from "../insights";
import { font, type Palette, sizeFor, whole, wrap } from "./canvas";
import type { Band, CardBox, Format, Theme } from "./card";
import { type Box, figurePainter } from "./persona-figure";

/** The least height for the figure, on the story and on the square card. */
const FIGURE_LEAST = { story: 600, square: 350 };

/**
 * The type: its figure, its name, one line, the rule it passed, and the facts behind it: side by
 * side on the square card and under the story's figure, below each other elsewhere. The figure stands above the text on the story, beside the
 * title elsewhere (`free`; on the square card it reaches down to the text). Returns where the text begins,
 * its strips and the figure for the video. If the box is too low, everything gets a little smaller, then the number of plays goes, never the fact that proves the type.
 */
export function drawPersona(
	ctx: CanvasRenderingContext2D,
	per: Persona,
	format: Format,
	theme: Theme,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	free: Box | undefined,
	u: number,
	k: number,
	p: Palette,
): Pick<CardBox, "y" | "h" | "bands" | "figure"> {
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	const square = format === "square";
	// The figure on the story takes the height the facts would need below each other.
	const level = square || (format === "story" && !!per.figure);
	const small = (s: number) => Math.max((square ? 31 : 28) * u, 28 * u * s);

	// Laid out first to measure, then to draw.
	const run = (top: number, s: number, facts: Persona["facts"], paint: boolean) => {
		const bands: Band[] = [];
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
		next(block(lay(per.name, 900, nameSize, bw, 2), 900, nameSize, per.figure ? p.fg : p.accent), 14 * u * s);
		next(block(lay(per.line, 800, 48 * u * s, bw), 800, 48 * u * s, p.fg), 18 * u * s);
		next(block(lay(per.why, 600, small(s), bw), 600, small(s), p.sub), 44 * u * s);
		const valueSize = 44 * u * s;
		if (level) {
			const gap = 28 * u;
			const room = bw - gap * (facts.length - 1);
			const width = (text: string, weight: number, size: number) => {
				ctx.font = font(weight, size);
				return ctx.measureText(text).width;
			};
			// The least width at which a label stands in two lines; a long artist's name gets no more than its part.
			const inTwo = (label: string) => {
				const words = label.split(" ");
				const cuts = words.map((_, i) =>
					Math.max(...[words.slice(0, i + 1), words.slice(i + 1)].map((x) => width(x.join(" "), 700, small(s)))),
				);
				return Math.min(room / facts.length, ...cuts);
			};
			// Each column as wide as its value and its label need, and what is left shared out.
			// Where that doesn't fit even in small type the columns are equal and a value takes two lines.
			let widths: number[] = [];
			let vs = valueSize;
			for (; vs >= 34 * u && !widths.length; vs -= 2) {
				const need = facts.map(([label, value]) => Math.max(width(value, 800, vs), inTwo(label)));
				const left = room - need.reduce((a, b) => a + b, 0);
				if (left >= 0) widths = need.map((n) => Math.ceil(n + left / facts.length));
			}
			if (widths.length) vs += 2;
			else {
				widths = facts.map(() => room / facts.length);
				const values = facts.map((f) => f[1]);
				vs = sizeFor(ctx, values, 800, widths[0], 2, valueSize, 34 * u);
			}
			// Labels stand on the same bottom line, so each is next to its value and the values are level.
			const labels = facts.map(([label], i) => lay(label, 700, small(s), widths[i], 2));
			const labelH = Math.max(0, ...labels.map((l) => l.length)) * small(s) * 1.18;
			let end = y;
			let x = bx;
			facts.forEach(([, value], i) => {
				block(labels[i], 700, small(s), p.sub, x, y + labelH - labels[i].length * small(s) * 1.18);
				end = Math.max(end, block(lay(value, 800, vs, widths[i], 2), 800, vs, p.fg, x, y + labelH));
				x += widths[i] + gap;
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

	// Mint is for the one thing that matters in the figure; without a figure that is the name.
	const { figure } = per;
	const gap = 40 * u;
	const least = !figure || format === "wide" ? 0 : format === "story" ? FIGURE_LEAST.story * u + gap : 0;
	// On the square card the figure begins above the box, so the text only has to leave it the rest.
	const room = figure && free && square ? Math.min(bh, by + bh - free[1] - FIGURE_LEAST.square * u - gap) : bh - least;
	let facts = per.facts.slice(0, 3);
	let s = k;
	while (run(by, s, facts, false).height > room) {
		if (s > k * 0.7) s -= 0.04;
		else if (facts.length > 1) {
			facts = facts.slice(1);
			s = k;
		} else break;
	}
	const { height } = run(by, s, facts, false);
	const spare = Math.max(0, bh - height);
	if (!figure || (free && !square)) {
		const y = by + (square ? spare / 3 : spare / 2);
		const { bands } = run(y, s, facts, true);
		const paint = figure && free && figurePainter(ctx, figure, free, small(1), theme, p);
		paint?.(ctx, 1);
		return { y, h: height, bands, figure: paint };
	}
	const y = by + spare;
	const { bands } = run(y, s, facts, true);
	const box: Box = free ? [free[0], free[1], free[2], y - gap - free[1]] : [bx, by, bw, Math.min(bw, y - gap - by)];
	const paint = figurePainter(ctx, figure, box, small(s), theme, p);
	paint(ctx, 1);
	return { y, h: height, bands, figure: paint };
}
