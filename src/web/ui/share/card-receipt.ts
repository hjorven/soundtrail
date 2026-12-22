/** Share card: the till receipt. */
import { LOCALE, t } from "../../../shared/i18n/i18n";
import { fit, NIGHT, PAPER } from "./canvas";

export interface Receipt {
	items: { name: string; sub?: string; value: string }[];
	totals: [string, string][];
	stamp: string;
}

/** A receipt slip's column and the bottom edge of each printed line, top to bottom. */
export interface Print {
	x: number;
	w: number;
	top: number;
	bottom: number;
	lines: number[];
}

const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';
const mono = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${MONO}`;

/**
 * A till receipt on a paper slip: line items, totals, and a row of trail dots
 * where a barcode would be. Solid shapes only; the torn edges are zigzags.
 * The type shrinks together until the slip fits the box.
 */
export function drawReceipt(
	ctx: CanvasRenderingContext2D,
	r: Receipt,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
): Print {
	const slipW = Math.min(bw, 760 * u);
	const sx = bx + (bw - slipW) / 2;
	const tooth = 18 * u;
	const pad = 44 * u;
	const inner = slipW - 2 * pad;
	const upper = (x: string) => x.toLocaleUpperCase(LOCALE);
	const rule = (y: number, size: number) => {
		ctx.font = mono(400, size);
		ctx.textAlign = "left";
		const dash = ctx.measureText("-").width;
		ctx.fillText("-".repeat(Math.max(1, Math.floor(inner / dash))), sx + pad, y);
	};

	// The bottom edge of each printed line (for the printing animation); a line's two texts share one.
	const lines: number[] = [];
	const mark = (bottom: number) => {
		if (lines.length && Math.abs(lines[lines.length - 1] - bottom) < 1) return;
		lines.push(bottom);
	};
	// Everything is laid out twice: once to measure at a scale, once to draw.
	const run = (scale: number, paint: boolean, top: number) => {
		const size = 30 * u * scale;
		const small = 24 * u * scale;
		const lh = size * 1.45;
		let y = top + tooth + pad;
		const text = (s: string, x: number, align: CanvasTextAlign, weight = 400, px = size) => {
			if (!paint) return;
			mark(y + px * 0.3);
			ctx.font = mono(weight, px);
			ctx.textAlign = align;
			ctx.fillText(s, x, y);
		};
		ctx.fillStyle = NIGHT;
		// Head.
		y += size * 1.3;
		text("SOUNDTRAIL", sx + slipW / 2, "center", 700, size * 1.3);
		y += lh;
		text(r.stamp, sx + slipW / 2, "center", 400, small);
		y += lh * 0.9;
		if (paint) {
			rule(y, size);
			mark(y + size * 0.3);
		}
		y += lh;
		text(upper(t("Item")), sx + pad, "left", 700, small);
		text(upper(t("Plays")), sx + slipW - pad, "right", 700, small);
		// Items: number, name, value on the right; the artist below in small type.
		r.items.forEach((it, i) => {
			y += lh;
			ctx.font = mono(400, size);
			const valueW = ctx.measureText(`  ${it.value}`).width;
			const num = `${String(i + 1).padStart(2, "0")} `;
			const nameW = inner - valueW - ctx.measureText(num).width;
			text(num + fit(ctx, upper(it.name), nameW), sx + pad, "left");
			text(it.value, sx + slipW - pad, "right");
			if (it.sub) {
				y += small * 1.3;
				ctx.font = mono(400, small);
				text(`   ${fit(ctx, it.sub, inner - ctx.measureText("   ").width)}`, sx + pad, "left", 400, small);
			}
		});
		y += lh * 0.8;
		if (paint) {
			rule(y, size);
			mark(y + size * 0.3);
		}
		for (const [label, value] of r.totals) {
			y += lh;
			ctx.font = mono(700, size);
			const room = inner - ctx.measureText(`  ${value}`).width;
			text(fit(ctx, upper(label), room), sx + pad, "left", 700);
			text(value, sx + slipW - pad, "right", 700);
		}
		y += lh * 0.8;
		if (paint) {
			rule(y, size);
			mark(y + size * 0.3);
		}
		// Where a barcode would be: the trail, dots of the same size at uneven steps.
		y += lh * 1.1;
		if (paint) {
			let x = sx + pad;
			let i = 0;
			const seed = r.items.map((it) => it.name).join("");
			while (x < sx + slipW - pad) {
				const c = seed.charCodeAt(i % Math.max(1, seed.length)) || 7;
				ctx.beginPath();
				ctx.arc(x + 4 * u * scale, y - 8 * u * scale, 4.5 * u * scale, 0, Math.PI * 2);
				ctx.fill();
				x += (12 + (c % 4) * 6) * u * scale;
				i++;
			}
			mark(y);
		}
		y += lh;
		text(upper(t("Thanks for listening")), sx + slipW / 2, "center", 700, small);
		y += lh * 0.6;
		return y + pad + tooth - top;
	};

	let scale = 1.5;
	let h = run(scale, false, by);
	while (h > bh && scale > 0.4) {
		scale -= 0.05;
		h = run(scale, false, by);
	}
	const top = by + Math.max(0, (bh - h) / 2);

	// The slip: paper with torn (zigzag) top and bottom edges, on every theme.
	ctx.fillStyle = PAPER;
	ctx.beginPath();
	const teeth = Math.max(8, Math.round(slipW / (tooth * 2)));
	const step = slipW / teeth;
	ctx.moveTo(sx, top + tooth);
	for (let i = 0; i < teeth; i++) {
		ctx.lineTo(sx + step * (i + 0.5), top);
		ctx.lineTo(sx + step * (i + 1), top + tooth);
	}
	ctx.lineTo(sx + slipW, top + h - tooth);
	for (let i = teeth; i > 0; i--) {
		ctx.lineTo(sx + step * (i - 0.5), top + h);
		ctx.lineTo(sx + step * (i - 1), top + h - tooth);
	}
	ctx.closePath();
	ctx.fill();

	ctx.textBaseline = "alphabetic";
	run(scale, true, top);
	ctx.textAlign = "left";
	// The torn bottom edge comes out last.
	lines.push(top + h);
	return { x: sx, w: slipW, top, bottom: top + h, lines: lines.sort((a, b) => a - b) };
}
