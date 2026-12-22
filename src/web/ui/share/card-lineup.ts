/** Share card: the festival lineup. */
import { fit, font, type Palette, wrap } from "./canvas";

/**
 * The lineup: names in three tiers, centred like a festival bill. Each tier
 * is one size, small enough for its longest word; the trail's dots sit
 * between names in the accent. A name wider than the line breaks between
 * its words instead of being cut (the headliner first gets smaller, down to
 * half). Everything shrinks together until the bill fits the box.
 */
export function drawLineup(
	ctx: CanvasRenderingContext2D,
	names: string[],
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	p: Palette,
) {
	const tiers = [names.slice(0, 1), names.slice(1, 4), names.slice(4, 16)].filter((t) => t.length);
	const base = [150, 70, 44];
	const weights = [900, 800, 700];
	const colours = [p.accent, p.fg, p.fg];
	const sepGap = (size: number) => size * 0.9;

	const layout = (scale: number) => {
		const out: { lines: string[][]; size: number; weight: number; colour: string }[] = [];
		let height = 0;
		tiers.forEach((names, t) => {
			let size = base[t] * u * scale;
			const shrinkUntil = (fits: () => boolean, min: number) => {
				ctx.font = font(weights[t], size);
				while (!fits() && size > min) {
					size -= 2 * u;
					ctx.font = font(weights[t], size);
				}
			};
			const words = names.flatMap((n) => n.split(" "));
			shrinkUntil(() => words.every((w) => ctx.measureText(w).width <= bw), 12 * u);
			if (t === 0) shrinkUntil(() => ctx.measureText(names[0]).width <= bw, base[0] * u * scale * 0.5);
			const lines: string[][] = [];
			let line: string[] = [];
			let w = 0;
			for (const n of names) {
				const nw = ctx.measureText(n).width;
				if (nw > bw) {
					// Its own lines, word by word.
					if (line.length) lines.push(line);
					line = [];
					w = 0;
					for (const part of wrap(ctx, n, bw)) lines.push([part]);
					continue;
				}
				const add = line.length ? sepGap(size) + nw : nw;
				if (line.length && w + add > bw) {
					lines.push(line);
					line = [n];
					w = nw;
				} else {
					line.push(n);
					w += add;
				}
			}
			if (line.length) lines.push(line);
			out.push({ lines, size, weight: weights[t], colour: colours[t] });
			height += lines.length * size * 1.18 + (t ? size * 0.7 : 0);
		});
		return { out, height };
	};

	let scale = 1;
	let l = layout(scale);
	while (l.height > bh && scale > 0.3) {
		scale -= 0.05;
		l = layout(scale);
	}
	let y = by + Math.max(0, (bh - l.height) / 2);
	const cx = bx + bw / 2;
	ctx.textBaseline = "alphabetic";
	l.out.forEach((tier, t) => {
		if (t) y += tier.size * 0.7;
		ctx.font = font(tier.weight, tier.size);
		for (const line of tier.lines) {
			y += tier.size;
			const widths = line.map((n) => Math.min(ctx.measureText(n).width, bw));
			const total = widths.reduce((a, b) => a + b, 0) + sepGap(tier.size) * (line.length - 1);
			let x = cx - total / 2;
			line.forEach((n, i) => {
				ctx.fillStyle = tier.colour;
				ctx.textAlign = "left";
				ctx.fillText(fit(ctx, n, bw), x, y);
				x += widths[i];
				if (i < line.length - 1) {
					ctx.fillStyle = p.accent;
					ctx.beginPath();
					ctx.arc(x + sepGap(tier.size) / 2, y - tier.size * 0.33, Math.max(3, tier.size * 0.08), 0, Math.PI * 2);
					ctx.fill();
					x += sepGap(tier.size);
				}
			});
			y += tier.size * 0.18;
		}
	});
}
