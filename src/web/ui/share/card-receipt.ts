/** Share card: the till receipt. */
import { LOCALE, t } from "../../../shared/i18n/i18n";
import { clamp, fit, NIGHT, PAPER } from "./canvas";

export interface Receipt {
	/** Without `value` where the source has no counts. */
	items: { name: string; sub?: string; value?: string }[];
	/** What the values count: plays, or time. */
	column: string;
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
	/** Size unit: 1 on a card 1080 px wide. */
	u: number;
	/** Colour of the slot the slip comes out of. */
	slot: string;
}

const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';
const mono = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${MONO}`;

/** Sizes on a card 1080 px wide. Nothing on the slip gets smaller than this: 11 px on a phone. */
const SMALLEST = 31;
const LARGEST = 50;
/** Line distance, in em. */
const LEAD = 1.28;
/** The slip is this many characters wide where the card has the room. */
const COLUMNS = 34;
/** In a narrow box the type stays small enough for this many. */
const LEAST_COLUMNS = 22;

/** No name takes more lines than this. */
const MOST_LINES = 3;

/** What the slip leaves out, step by step, when its box is too small for everything. */
const LEVELS = [
	{ nameLines: MOST_LINES, artists: true, extras: true },
	{ nameLines: 2, artists: true, extras: true },
	{ nameLines: 1, artists: true, extras: true },
	{ nameLines: 1, artists: true, extras: false },
	{ nameLines: 1, artists: false, extras: true },
	{ nameLines: 1, artists: false, extras: false },
];

/** Lines that single entries get on top of what the level allows, by their place in the list. */
interface Extra {
	names: number[];
	artists: number[];
}

/**
 * A till receipt on a paper slip: line items, totals, and a row of trail dots
 * where a barcode would be. Solid shapes only; the torn edges are zigzags.
 * The type is as large as the box allows. Where even the smallest readable
 * size is too tall, the slip prints less instead of printing smaller.
 */
export function drawReceipt(
	ctx: CanvasRenderingContext2D,
	r: Receipt,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	slot: string,
): Print {
	const upper = (x: string) => x.toLocaleUpperCase(LOCALE);
	const numbered = (i: number) => `${String(i + 1).padStart(2, "0")} `;
	const counted = r.items.some((it) => it.value !== undefined);
	const metrics = (size: number) => {
		ctx.font = mono(400, size);
		const pad = size * 0.9;
		const slipW = Math.min(bw, ctx.measureText("0").width * COLUMNS + 2 * pad);
		return { pad, slipW, sx: bx + (bw - slipW) / 2, tooth: size * 0.42 };
	};

	const roomFor = (size: number, columns: number) => {
		const { slipW, pad } = metrics(size);
		return ctx.measureText("0").width * columns <= slipW - 2 * pad;
	};

	// The bottom edge of each printed line (for the printing animation); a line's two texts share one.
	const lines: number[] = [];
	const mark = (bottom: number) => {
		if (lines.length && Math.abs(lines[lines.length - 1] - bottom) < 1) return;
		lines.push(bottom);
	};
	/** Song names that the last layout had to cut. */
	let cut = 0;
	// Everything is laid out several times: to measure at a size, and at last to draw.
	const run = (size: number, level: (typeof LEVELS)[number], paint: boolean, top: number, extra?: Extra) => {
		const { pad, slipW, sx, tooth } = metrics(size);
		const left = sx + pad;
		const right = sx + slipW - pad;
		const inner = slipW - 2 * pad;
		const small = Math.max(SMALLEST * u, size * 0.8);
		const lh = size * LEAD;
		let y = top + tooth + pad * 0.6;
		const text = (s: string, x: number, align: CanvasTextAlign, weight = 400, px = size) => {
			if (!paint) return;
			mark(y + px * 0.3);
			ctx.font = mono(weight, px);
			ctx.textAlign = align;
			ctx.fillText(s, x, y);
		};
		const rule = () => {
			if (!paint) return;
			ctx.font = mono(400, size);
			ctx.textAlign = "left";
			ctx.fillText("-".repeat(Math.max(1, Math.floor(inner / ctx.measureText("-").width))), left, y);
			mark(y + size * 0.3);
		};
		ctx.fillStyle = NIGHT;
		cut = 0;
		// Head.
		y += size * 1.2;
		text("SOUNDTRAIL", sx + slipW / 2, "center", 700, size * 1.3);
		y += lh;
		text(r.stamp, sx + slipW / 2, "center", 400, small);
		y += lh * 0.8;
		rule();
		if (level.extras) {
			y += lh * 0.9;
			text(upper(t("Item")), left, "left", 700, small);
			if (counted) text(upper(r.column), right, "right", 700, small);
		}
		// Items: number, name, value on the right; the artist below in small type.
		r.items.forEach((it, i) => {
			y += lh;
			ctx.font = mono(400, size);
			const valueW = it.value === undefined ? 0 : ctx.measureText(`  ${it.value}`).width;
			const num = numbered(i);
			const indent = ctx.measureText(num).width;
			const full = upper(it.name);
			const [name, ...more] = clamp(ctx, full, inner - valueW - indent, level.nameLines + (extra?.names[i] ?? 0));
			if ((more[more.length - 1] ?? name)?.endsWith("…") && !full.endsWith("…")) cut++;
			text(num + (name ?? ""), left, "left");
			if (it.value !== undefined) text(it.value, right, "right");
			for (const part of more) {
				y += lh * 0.95;
				text(part, left + indent, "left");
			}
			if (it.sub && level.artists) {
				y += small * 1.2;
				ctx.font = mono(400, small);
				clamp(ctx, it.sub, inner - indent, 1 + (extra?.artists[i] ?? 0)).forEach((part, n) => {
					if (n) y += small * 1.15;
					text(part, left + indent, "left", 400, small);
				});
			}
		});
		y += lh * 0.8;
		rule();
		for (const [label, value] of r.totals) {
			y += lh;
			ctx.font = mono(700, size);
			const room = inner - ctx.measureText(`  ${value}`).width;
			text(fit(ctx, upper(label), room), left, "left", 700);
			text(value, right, "right", 700);
		}
		if (r.totals.length) {
			y += lh * 0.8;
			rule();
		}
		// Where a barcode would be: the trail, dots of the same size at uneven steps.
		y += lh * 0.8;
		if (paint) {
			const dot = size * 0.15;
			let x = left + dot;
			let i = 0;
			const seed = r.items.map((it) => it.name).join("");
			while (x < right) {
				const c = seed.charCodeAt(i % Math.max(1, seed.length)) || 7;
				ctx.beginPath();
				ctx.arc(x, y - dot * 1.8, dot, 0, Math.PI * 2);
				ctx.fill();
				x += dot * (2.7 + (c % 4) * 1.3);
				i++;
			}
			mark(y);
		}
		if (level.extras) {
			y += lh;
			text(upper(t("Thanks for listening")), sx + slipW / 2, "center", 700, small);
		}
		return y + pad * 0.9 + tooth - top;
	};

	const smallest = SMALLEST * u;
	/** The slip at a size. Room to spare goes to names that are cut, the first place first; then to their artists. */
	const settle = (size: number, level: (typeof LEVELS)[number]) => {
		const extra: Extra = { names: r.items.map(() => 0), artists: r.items.map(() => 0) };
		let h = run(size, level, false, by);
		const give = (lines: number[], most: number) => {
			for (let i = 0; i < lines.length; i++)
				while (lines[i] < most) {
					lines[i]++;
					const next = run(size, level, false, by, extra);
					// No taller: the name was whole already.
					if (next > h && next <= bh) h = next;
					else {
						lines[i]--;
						break;
					}
				}
		};
		give(extra.names, MOST_LINES - level.nameLines);
		if (level.artists) give(extra.artists, 1);
		run(size, level, false, by, extra);
		return { size, extra, h, cut };
	};
	let size = smallest;
	let level = LEVELS[LEVELS.length - 1];
	const fitting = LEVELS.find((l) => run(smallest, l, false, by) <= bh);
	if (fitting) {
		level = fitting;
		size = LARGEST * u;
		// Wide enough for the totals in full ("ZEIT  3 Std. 20 Min.").
		const columns = Math.max(LEAST_COLUMNS, ...r.totals.map(([label, value]) => label.length + value.length + 2));
		while (size > smallest && !roomFor(size, columns)) size = Math.max(smallest, size - u);
		while (size > smallest && run(size, level, false, by) > bh) size = Math.max(smallest, size - u);
	}
	let slip = settle(size, level);
	// Smaller type, down to the smallest, where fewer names are cut with it.
	for (let s = size - u; slip.cut && s >= smallest; s -= u) {
		const next = settle(s, level);
		if (next.cut < slip.cut) slip = next;
	}
	const { extra, h } = slip;
	size = slip.size;
	const { slipW, sx, tooth } = metrics(size);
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
	run(size, level, true, top, extra);
	ctx.textAlign = "left";
	// The torn bottom edge comes out last.
	lines.push(top + h);
	return { x: sx, w: slipW, top, bottom: top + h, lines: lines.sort((a, b) => a - b), u, slot };
}
