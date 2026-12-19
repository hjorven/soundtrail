/**
 * Share cards: a picture of your stats to post or send.
 *
 * What you choose is on the left as radio groups (one choice each), the card
 * itself on the right, drawn on a canvas at full export size and scaled down
 * to fit. Three ways out: the system share sheet where the browser has one
 * (phones), copy as an image, or download. The caption is offered as text
 * too, because most places you post a picture also want a sentence.
 * Colours are the brand's solid ones; covers come from the source.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { genreTitle } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { LOCALE, midSentence, t, tn } from "../../shared/i18n/i18n";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../shared/providers/listenbrainz/client";
import { PERIOD_LABELS } from "../../shared/providers/periods";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { Buckets, Summary, TopAlbum, TopArtist, TopGenre, TopTrack } from "../../shared/providers/types";
import type { Tone } from "../brand";
import { Busy, Choice, duration, formatHour, num, SrOnly } from "./components";
import { sourceInSentence, toneOf, tonesFor, useStat } from "./data";
import { useMotion } from "./fx";
import { listenerPersona, type Persona } from "./insights";
import { printFrame, recordCardVideo, videoType } from "./video";

const CONTENTS = ["artists", "lineup", "receipt", "persona", "tracks", "albums", "genres", "numbers"] as const;
type Content = (typeof CONTENTS)[number];
export type Format = "story" | "square" | "wide";
export type Theme = "night" | "mint" | "colour";

export const SIZES: Record<Format, [number, number]> = { story: [1080, 1920], square: [1080, 1080], wide: [1600, 900] };
const NIGHT = "#0b0d0c";
const PAPER = "#f3f5f2";
const MINT = "#2ce5a0";

interface Palette {
	bg: string;
	fg: string;
	sub: string;
	accent: string;
	onAccent: string;
}

function palette(theme: Theme, tone: Tone): Palette {
	if (theme === "mint") return { bg: MINT, fg: NIGHT, sub: NIGHT, accent: NIGHT, onAccent: MINT };
	if (theme === "colour") return { bg: tone.bg, fg: tone.ink, sub: tone.ink, accent: tone.ink, onAccent: tone.bg };
	return { bg: NIGHT, fg: PAPER, sub: "#a7b0ab", accent: MINT, onAccent: NIGHT };
}

interface Row {
	rank: number;
	name: string;
	sub?: string;
	value?: string;
	image?: string;
	round?: boolean;
}

export interface Card {
	title: string;
	kicker: string;
	footer: string;
	rows?: Row[];
	genres?: { name: string; share: number }[];
	numbers?: { big: string; bigLabel: string; facts: [string, string][] };
	/** Festival-bill layout: the top artist headlines, then two smaller tiers. */
	lineup?: string[];
	persona?: Persona;
	/** A till receipt: top tracks as line items, totals underneath. */
	receipt?: Receipt;
}

interface Receipt {
	items: { name: string; sub?: string; value: string }[];
	totals: [string, string][];
	stamp: string;
}

/* ---------------- drawing ---------------- */

const FONT = "Figtree, Helvetica, Arial, sans-serif";
const font = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${FONT}`;

const images = new Map<string, Promise<ImageBitmap | null>>();
/** Covers are fetched as data (the image hosts allow it), so the canvas can still be exported. */
function loadImage(url: string | undefined): Promise<ImageBitmap | null> {
	if (!url) return Promise.resolve(null);
	let p = images.get(url);
	if (!p && url.startsWith("data:")) {
		// Generated artwork (sample data): decode through an <img>; fetch() of data: is outside connect-src.
		p = new Promise<ImageBitmap | null>((resolve) => {
			const img = new Image();
			img.onload = () => createImageBitmap(img).then(resolve, () => resolve(null));
			img.onerror = () => resolve(null);
			img.src = url;
		});
		images.set(url, p);
	}
	if (!p) {
		// A host that hangs must not hold the card (and Download) forever; a failed cover is
		// tried again next time instead of staying blank for the visit.
		p = fetch(url, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) })
			.then((r) => (r.ok ? r.blob() : Promise.reject()))
			.then((b) => createImageBitmap(b))
			.catch(() => {
				images.delete(url);
				return null;
			});
		images.set(url, p);
	}
	return p;
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
	if (ctx.measureText(text).width <= max) return text;
	let t = text;
	while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
	return `${t.trimEnd()}…`;
}

function logo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, p: Palette) {
	const s = size / 48;
	ctx.save();
	ctx.translate(x, y);
	ctx.scale(s, s);
	ctx.fillStyle = p.accent;
	ctx.beginPath();
	ctx.roundRect(0, 0, 48, 48, 13);
	ctx.fill();
	ctx.translate(1, -1.75);
	ctx.strokeStyle = p.onAccent;
	ctx.lineWidth = 4.4;
	ctx.lineCap = "round";
	ctx.setLineDash([0.01, 6.6]);
	ctx.stroke(new Path2D("M34 12.5H21.5a6 6 0 0 0 0 12"));
	ctx.setLineDash([]);
	ctx.stroke(new Path2D("M21.5 24.5h5a6 6 0 0 1 0 12H17"));
	ctx.fillStyle = p.onAccent;
	ctx.beginPath();
	ctx.arc(15, 36.5, 5, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = p.accent;
	ctx.beginPath();
	ctx.arc(15, 36.5, 1.8, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
}

/** Where the content sits on the card, so the video can bring it in piece by piece. */
export interface CardBox {
	x: number;
	y: number;
	w: number;
	h: number;
	/** How many pieces (rows, bars, items) the content has; the video reveals one band per piece. */
	pieces: number;
	/** The pieces' exact strips (top, bottom) where the layout knows them; otherwise equal bands. */
	bands?: [number, number][];
	/** The receipt slip, so it can be printed line by line instead of rising in bands. */
	print?: Print;
	bg: string;
}

/** A receipt slip's column and the bottom edge of each printed line, top to bottom. */
export interface Print {
	x: number;
	w: number;
	top: number;
	bottom: number;
	lines: number[];
}

export async function draw(
	canvas: HTMLCanvasElement,
	card: Card,
	format: Format,
	theme: Theme,
	pictures: boolean,
	withContent = true,
): Promise<CardBox | undefined> {
	const [W, H] = SIZES[format];
	const ctx = canvas.getContext("2d");
	if (!ctx) return undefined;
	await document.fonts?.load(font(900, 40)).catch(() => {});
	const bitmaps = pictures && card.rows ? await Promise.all(card.rows.map((r) => loadImage(r.image))) : [];
	canvas.width = W;
	canvas.height = H;
	const first = card.rows?.[0]?.name ?? card.genres?.[0]?.name ?? card.title;
	const p = palette(theme, toneOf(first));
	const u = Math.min(W, H) / 1080;
	const P = 72 * u;
	const wide = format === "wide";
	ctx.fillStyle = p.bg;
	ctx.fillRect(0, 0, W, H);
	ctx.textBaseline = "alphabetic";

	// Header: mark and wordmark.
	logo(ctx, P, P, 64 * u, p);
	ctx.fillStyle = p.fg;
	ctx.font = font(800, 40 * u);
	ctx.fillText("soundtrail", P + 82 * u, P + 46 * u);

	// Title block. In the wide format it sits left of the content, otherwise above it.
	const colW = wide ? W * 0.38 : W - 2 * P;
	let y = P + (wide ? 220 : 190) * u;
	ctx.font = font(700, 34 * u);
	ctx.fillStyle = p.sub;
	ctx.fillText(fit(ctx, card.kicker, colW), P, y);
	y += 84 * u;
	ctx.fillStyle = p.fg;
	const titleSize = (format === "story" ? 92 : 78) * u;
	ctx.font = font(900, titleSize);
	const words = card.title.split(" ");
	let line = "";
	for (const w of words) {
		const next = line ? `${line} ${w}` : w;
		if (ctx.measureText(next).width > colW && line) {
			ctx.fillText(line, P, y);
			y += titleSize * 1.02;
			line = w;
		} else line = next;
	}
	ctx.fillText(line, P, y);

	// Footer.
	ctx.font = font(700, 28 * u);
	ctx.fillStyle = p.sub;
	ctx.fillText(fit(ctx, card.footer, wide ? colW : W - 2 * P), P, H - P);

	// Content box.
	const bx = wide ? P + colW + 64 * u : P;
	const by = wide ? P : y + 64 * u;
	const bw = W - bx - P;
	const bh = (wide ? H - P : H - P - 72 * u) - by;
	// The tall story format has room: rows and type grow to use it instead of leaving the lower half empty.
	const k = format === "story" ? 1.55 : 1;
	const box: CardBox = {
		x: bx,
		y: by,
		w: bw,
		h: bh,
		pieces:
			card.rows?.length ||
			card.genres?.length ||
			(card.receipt ? card.receipt.items.length + 4 : 0) ||
			(card.numbers ? 1 + Math.ceil(card.numbers.facts.length / 2) : 0) ||
			(card.lineup ? 3 : 0) ||
			4,
		bg: p.bg,
	};
	if (!withContent) return box;

	if (card.rows?.length) {
		const n = card.rows.length;
		const rowH = Math.min(bh / n, 168 * u * k);
		const img = rowH * 0.74;
		// In the wide format the list is centred beside the title.
		const oy = wide ? (bh - rowH * n) / 2 : 0;
		box.bands = Array.from({ length: n }, (_, i) => [by + oy + rowH * i, by + oy + rowH * (i + 1)] as [number, number]);
		card.rows.forEach((row, i) => {
			// Story rows are narrow: the play count goes under the name instead of beside it.
			const stack = format === "story" && !row.sub;
			const r = stack ? { ...row, sub: row.value, value: undefined } : row;
			const cy = by + oy + rowH * i + rowH / 2;
			let x = bx;
			ctx.textBaseline = "middle";
			ctx.fillStyle = p.sub;
			ctx.font = font(800, Math.min(rowH * 0.3, 40 * u * k));
			ctx.textAlign = "right";
			ctx.fillText(String(r.rank), x + rowH * 0.34, cy);
			ctx.textAlign = "left";
			x += rowH * 0.52;
			if (pictures) {
				const tone = toneOf(r.name);
				ctx.save();
				ctx.beginPath();
				if (r.round) ctx.arc(x + img / 2, cy, img / 2, 0, Math.PI * 2);
				else ctx.roundRect(x, cy - img / 2, img, img, img * 0.1);
				ctx.clip();
				const bmp = bitmaps[i];
				if (bmp) {
					const s = Math.max(img / bmp.width, img / bmp.height);
					ctx.drawImage(bmp, x + (img - bmp.width * s) / 2, cy - (bmp.height * s) / 2, bmp.width * s, bmp.height * s);
				} else {
					ctx.fillStyle = theme === "colour" ? p.accent : tone.bg;
					ctx.fillRect(x, cy - img / 2, img, img);
					ctx.fillStyle = theme === "colour" ? p.onAccent : tone.ink;
					ctx.font = font(900, img * 0.46);
					ctx.textAlign = "center";
					ctx.fillText(r.name.trim().charAt(0).toUpperCase(), x + img / 2, cy + img * 0.03);
					ctx.textAlign = "left";
				}
				ctx.restore();
				x += img + rowH * 0.2;
			}
			let right = bx + bw;
			if (r.value) {
				ctx.font = font(700, Math.min(rowH * 0.24, 32 * u * k));
				ctx.fillStyle = p.sub;
				ctx.textAlign = "right";
				ctx.fillText(r.value, right, cy);
				right -= ctx.measureText(r.value).width + rowH * 0.2;
				ctx.textAlign = "left";
			}
			// A long name gets smaller, down to about three fifths, before it is cut: "The Lantern Club" fits whole.
			const fullSize = Math.min(rowH * 0.32, 46 * u * k);
			ctx.font = font(800, fullSize);
			// Whole pixels, rounded down, with a little room: a size that fits on paper must fit once rounded.
			const nameSize = Math.max(
				fullSize * 0.62,
				Math.min(fullSize, Math.floor((fullSize * (right - x) * 0.97) / ctx.measureText(r.name).width)),
			);
			ctx.fillStyle = p.fg;
			ctx.font = font(800, nameSize);
			ctx.fillText(fit(ctx, r.name, right - x), x, r.sub ? cy - fullSize * 0.42 : cy);
			if (r.sub) {
				ctx.fillStyle = p.sub;
				ctx.font = font(500, fullSize * 0.68);
				ctx.fillText(fit(ctx, r.sub, right - x), x, cy + fullSize * 0.62);
			}
		});
	} else if (card.genres?.length) {
		const n = card.genres.length;
		const rowH = Math.min(bh / n, 150 * u * k);
		const barH = rowH * 0.74;
		const oy = wide ? (bh - rowH * n) / 2 : 0;
		box.bands = Array.from({ length: n }, (_, i) => [by + oy + rowH * i, by + oy + rowH * (i + 1)] as [number, number]);
		const max = Math.max(...card.genres.map((g) => g.share));
		const tones = tonesFor(card.genres.map((g) => g.name));
		card.genres.forEach((g, i) => {
			const top = by + oy + rowH * i;
			// Never shorter than 45%, so a small genre's name still fits in its bar.
			const w = Math.max(bw * 0.45, bw * (g.share / max));
			ctx.fillStyle = theme === "night" ? tones[i].bg : p.accent;
			ctx.beginPath();
			ctx.roundRect(bx, top, w, barH, barH / 2);
			ctx.fill();
			ctx.fillStyle = theme === "night" ? tones[i].ink : p.onAccent;
			ctx.textBaseline = "middle";
			ctx.font = font(800, Math.min(barH * 0.42, 40 * u * k));
			const pct = t("{n}%", { n: Math.round(g.share * 100) });
			ctx.textAlign = "right";
			ctx.fillText(pct, bx + w - barH * 0.36, top + barH / 2);
			ctx.textAlign = "left";
			ctx.fillText(
				fit(ctx, genreTitle(g.name), w - barH * 0.8 - ctx.measureText(pct).width),
				bx + barH * 0.36,
				top + barH / 2,
			);
		});
	} else if (card.persona) {
		drawPersona(ctx, card.persona, bx, by, bw, bh, u, k, p);
	} else if (card.lineup?.length) {
		drawLineup(ctx, card.lineup, bx, by, bw, bh, u * k, p);
	} else if (card.receipt?.items.length) {
		box.print = drawReceipt(ctx, card.receipt, bx, by, bw, bh, u);
	} else if (card.numbers) {
		const nb = card.numbers;
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = p.accent;
		let size = (format === "story" ? 190 : 150) * u;
		ctx.font = font(900, size);
		while (ctx.measureText(nb.big).width > bw && size > 40) {
			size -= 6;
			ctx.font = font(900, size);
		}
		let ny = by + size * 0.9;
		ctx.fillText(nb.big, bx, ny);
		ny += 56 * u;
		ctx.fillStyle = p.sub;
		ctx.font = font(700, 36 * u);
		ctx.fillText(nb.bigLabel, bx, ny);
		ny += 96 * u;
		const cols = 2;
		const cw = bw / cols;
		const rh = Math.min(150 * u * k, (by + bh - ny) / Math.ceil(nb.facts.length / cols));
		nb.facts.forEach(([label, value], i) => {
			const fx = bx + (i % cols) * cw;
			const fy = ny + Math.floor(i / cols) * rh;
			ctx.fillStyle = p.sub;
			ctx.font = font(700, 28 * u * k);
			ctx.fillText(label, fx, fy);
			ctx.fillStyle = p.fg;
			ctx.font = font(800, 50 * u * k);
			ctx.fillText(fit(ctx, value, cw - 24 * u), fx, fy + 60 * u * k);
		});
	}
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	return box;
}

/** Words to lines of at most `max` px. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(" ")) {
		// A single word wider than the line is cut, not drawn past the edge.
		const w = fit(ctx, word, max);
		const next = line ? `${line} ${w}` : w;
		if (line && ctx.measureText(next).width > max) {
			lines.push(line);
			line = w;
		} else line = next;
	}
	if (line) lines.push(line);
	return lines;
}

/** The type: its name big in the accent, one line, the rule it passed, three facts. */
function drawPersona(
	ctx: CanvasRenderingContext2D,
	per: Persona,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	k: number,
	p: Palette,
) {
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	let size = 140 * u * k;
	ctx.font = font(900, size);
	while (ctx.measureText(per.name).width > bw && size > 40 * u) {
		size -= 4 * u;
		ctx.font = font(900, size);
	}
	let y = by + size * 0.9;
	ctx.fillStyle = p.accent;
	ctx.fillText(fit(ctx, per.name, bw), bx, y);
	y += 40 * u * k;
	ctx.fillStyle = p.fg;
	ctx.font = font(800, 48 * u * k);
	for (const l of wrap(ctx, per.line, bw)) {
		y += 56 * u * k;
		ctx.fillText(l, bx, y);
	}
	ctx.fillStyle = p.sub;
	ctx.font = font(600, 28 * u * k);
	y += 16 * u * k;
	for (const l of wrap(ctx, per.why, bw)) {
		y += 38 * u * k;
		ctx.fillText(l, bx, y);
	}
	const facts = per.facts.slice(0, 3);
	y += 64 * u * k;
	const rh = Math.min(120 * u * k, (by + bh - y) / Math.max(1, facts.length));
	for (const [label, value] of facts) {
		if (y + 52 * u * k > by + bh) break;
		ctx.fillStyle = p.sub;
		ctx.font = font(700, 26 * u * k);
		ctx.fillText(fit(ctx, label, bw), bx, y);
		ctx.fillStyle = p.fg;
		ctx.font = font(800, 44 * u * k);
		ctx.fillText(fit(ctx, value, bw), bx, y + 52 * u * k);
		y += Math.max(rh, 100 * u);
	}
}

/**
 * The lineup: names in three tiers, centred like a festival bill. Each tier
 * is one size; names never break, the trail's dots sit between them in the
 * accent. Everything shrinks together until the bill fits the box.
 */
function drawLineup(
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
			ctx.font = font(weights[t], size);
			// The headliner alone on its line: shrink it until it fits.
			if (t === 0) {
				while (ctx.measureText(names[0]).width > bw && size > 24 * u) {
					size -= 4 * u;
					ctx.font = font(weights[t], size);
				}
			}
			const lines: string[][] = [];
			let line: string[] = [];
			let w = 0;
			for (const n of names) {
				const nw = Math.min(ctx.measureText(n).width, bw);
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

const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';
const mono = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${MONO}`;

/**
 * A till receipt on a paper slip: line items, totals, and a row of trail dots
 * where a barcode would be. Solid shapes only; the torn edges are zigzags.
 * The type shrinks together until the slip fits the box.
 */
function drawReceipt(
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

/* ---------------- the page ---------------- */

function accountName(id: string): string | undefined {
	if (id === "statsfm") return readStatsFmConfig()?.username;
	if (id === "lastfm") return readLastFmConfig()?.username;
	if (id === "listenbrainz") return readListenBrainzConfig()?.username;
	return undefined;
}

const plays = (n?: number) => (n === undefined ? undefined : tn(n, "{n} play", "{n} plays", num(n)));

export function ShareView() {
	const { periodId, provider, providerId } = useApp();
	const [h24] = useSetting("use24HourTime");
	// #/share?what=persona opens on that card (the link from Home).
	const [content, setContent] = useState<Content>(() => {
		const what = new URLSearchParams(location.hash.split("?")[1] ?? "").get("what");
		return CONTENTS.includes(what as Content) ? (what as Content) : "artists";
	});
	const [format, setFormat] = useState<Format>("story");
	const [theme, setTheme] = useState<Theme>("night");
	const [count, setCount] = useState<"3" | "5" | "10">("5");
	const [pictures, setPictures] = useState(true);
	const [showName, setShowName] = useState(true);
	const [status, setStatus] = useState("");
	const [recording, setRecording] = useState(false);
	const [video, setVideo] = useState<File>();
	const canvas = useRef<HTMLCanvasElement>(null);

	const artists = useStat<TopArtist[]>("topArtists", { limit: 16 });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 10 });
	const albums = useStat<TopAlbum[]>("topAlbums", { limit: 10 });
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10 });
	const summary = useStat<Summary>("summary");
	const hourly = useStat<Buckets>("hourly");

	// Only offer what this source can fill.
	const contents = (
		[
			["artists", t("Artists"), artists.supported],
			["lineup", t("Lineup"), artists.supported],
			["receipt", t("Receipt"), tracks.supported],
			["persona", t("Your type"), summary.supported],
			["tracks", t("Tracks"), tracks.supported],
			["albums", t("Albums"), albums.supported],
			["genres", t("Genres"), genres.supported],
			["numbers", t("Numbers"), summary.supported],
		] as const
	).filter((c) => c[2]);
	const chosen = contents.some((c) => c[0] === content) ? content : (contents[0]?.[0] ?? "numbers");

	const period = PERIOD_LABELS[periodId];
	const who = showName ? accountName(providerId) : undefined;
	const n = format === "wide" ? Math.min(Number(count), 5) : Number(count);

	// The type needs all its inputs, or it flips while they load.
	const via = sourceInSentence(provider);
	const settled = [artists, hourly, genres].every((q) => !q.supported || q.data !== undefined || q.status === "error");
	const card = useMemo<Card | null>(() => {
		const footer = [who ? `@${who}` : null, t("via {source}", { source: via }), "soundtrail.jorven.de"]
			.filter(Boolean)
			.join(" · ");
		const base = { kicker: period, footer };
		if (chosen === "artists" && artists.data)
			return {
				...base,
				title: t("My top artists"),
				rows: artists.data
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, value: plays(a.count), image: a.image, round: true })),
			};
		if (chosen === "persona" && summary.data && settled) {
			const per = listenerPersona(summary.data, artists.data?.[0], hourly.data, genres.data?.length, (h) =>
				formatHour(h, h24),
			);
			// Too few plays for a type: an empty card says "pick a longer period".
			return per ? { ...base, title: t("My listening type"), persona: per } : { ...base, title: "", rows: [] };
		}
		if (chosen === "lineup" && artists.data)
			return { ...base, title: t("My lineup"), lineup: artists.data.map((a) => a.name) };
		if (chosen === "receipt" && tracks.data) {
			const s = summary.data;
			const totals: [string, string][] = [];
			if (s) totals.push([t("Plays"), num(s.plays)]);
			if (s?.durationMs !== undefined) totals.push([t("Time"), duration(s.durationMs)]);
			if (s?.uniqueArtists !== undefined) totals.push([t("Artists"), num(s.uniqueArtists)]);
			const now = new Date();
			return {
				...base,
				title: t("My listening receipt"),
				receipt: {
					items: tracks.data.slice(0, Math.max(n, 5)).map((x) => ({
						name: x.name,
						sub: x.artistName,
						value: x.count !== undefined ? num(x.count) : `#${x.rank}`,
					})),
					totals,
					stamp: `${now.toLocaleDateString(LOCALE)} ${now.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}`,
				},
			};
		}
		if (chosen === "tracks" && tracks.data)
			return {
				...base,
				title: t("My top tracks"),
				rows: tracks.data
					.slice(0, n)
					.map((t) => ({ rank: t.rank, name: t.name, sub: t.artistName, value: plays(t.count), image: t.image })),
			};
		if (chosen === "albums" && albums.data)
			return {
				...base,
				title: t("My top albums"),
				rows: albums.data
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, sub: a.artistName, value: plays(a.count), image: a.image })),
			};
		if (chosen === "genres" && genres.data)
			return {
				...base,
				title: t("My genres"),
				genres: genres.data.slice(0, n).map((g) => ({ name: g.name, share: g.share })),
			};
		if (chosen === "numbers" && summary.data) {
			const s = summary.data;
			const c = hourly.data?.counts;
			const peak = c?.some((v) => v > 0) ? c.indexOf(Math.max(...c)) : -1;
			const facts: [string, string][] = [];
			if (s.durationMs !== undefined) facts.push([t("Plays"), num(s.plays)]);
			if (s.uniqueArtists !== undefined) facts.push([t("Artists"), num(s.uniqueArtists)]);
			if (s.uniqueTracks !== undefined) facts.push([t("Tracks"), num(s.uniqueTracks)]);
			if (artists.data?.[0]) facts.push([t("Top artist"), artists.data[0].name]);
			if (s.topGenre) facts.push([t("Top genre"), genreTitle(s.topGenre.name)]);
			if (peak >= 0) facts.push([t("Busiest hour"), formatHour(peak, h24)]);
			return {
				...base,
				title: t("My listening"),
				numbers: {
					big: s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays),
					bigLabel: s.durationMs !== undefined ? t("of music") : t("plays"),
					facts: facts.slice(0, 6),
				},
			};
		}
		return null;
	}, [
		chosen,
		n,
		period,
		who,
		via,
		artists.data,
		tracks.data,
		albums.data,
		genres.data,
		summary.data,
		hourly.data,
		h24,
		settled,
	]);

	const empty = card
		? card.rows
			? card.rows.length === 0
			: card.genres
				? card.genres.length === 0
				: card.lineup
					? card.lineup.length === 0
					: card.receipt
						? card.receipt.items.length === 0
						: false
		: false;

	const motion = useMotion();
	// While the receipt prints, this jumps to the finished card (Share, Copy and Download read the canvas).
	const finishPrint = useRef<() => void>(() => {});
	// The draw in progress; reading the canvas waits for it, so an export never shows the previous card.
	const ready = useRef<Promise<void>>(Promise.resolve());
	// The look the receipt last finished printing in: data refreshing in the background doesn't reprint it.
	const printed = useRef("");
	useEffect(() => {
		const el = canvas.current;
		if (!el || !card || empty) return;
		let frame = 0;
		let stopped = false;
		const key = `${chosen}|${format}|${theme}|${pictures}`;
		const print = Boolean(card.receipt) && motion && printed.current !== key;
		// Every card is drawn off screen and copied over only if nothing newer started meanwhile.
		const full = document.createElement("canvas");
		const show = () => {
			el.width = full.width;
			el.height = full.height;
			el.getContext("2d")?.drawImage(full, 0, 0);
		};
		finishPrint.current = () => {};
		const job = (async () => {
			const box = await draw(full, card, format, theme, pictures);
			if (stopped) return;
			if (!print || !box?.print) {
				if (card.receipt) printed.current = key;
				return show();
			}
			const base = document.createElement("canvas");
			await draw(base, card, format, theme, pictures, false);
			const ctx = el.getContext("2d");
			if (stopped || !ctx) return;
			const pr = box.print;
			el.width = full.width;
			el.height = full.height;
			finishPrint.current = () => {
				if (stopped) return;
				stopped = true;
				cancelAnimationFrame(frame);
				printed.current = key;
				show();
			};
			const t0 = performance.now();
			const span = Math.min(2200, 140 * pr.lines.length);
			const tick = () => {
				if (stopped) return;
				const p = (performance.now() - t0) / span;
				ctx.drawImage(base, 0, 0);
				printFrame(ctx, full, pr, p);
				if (p < 1) frame = requestAnimationFrame(tick);
				else finishPrint.current();
			};
			tick();
		})();
		ready.current = job.catch(() => {});
		return () => {
			stopped = true;
			cancelAnimationFrame(frame);
		};
	}, [card, empty, format, theme, pictures, motion, chosen]);

	/** A sentence to post with the picture. */
	const caption = useMemo(() => {
		if (!card) return "";
		const where = midSentence(period);
		// Every shared card says where it came from, so people who see it can make their own.
		const tail = " soundtrail.jorven.de #soundtrail";
		if (card.rows)
			return `${card.title} (${where}): ${card.rows.map((r) => `${r.rank}. ${r.name}`).join(", ")}.${tail}`;
		if (card.genres)
			return `${card.title} (${where}): ${card.genres.map((g) => `${genreTitle(g.name)} ${t("{n}%", { n: Math.round(g.share * 100) })}`).join(", ")}.${tail}`;
		if (card.persona) return `${card.title} (${where}): ${card.persona.name}. ${card.persona.line}${tail}`;
		if (card.lineup) return `${card.title} (${where}): ${card.lineup.join(", ")}.${tail}`;
		if (card.receipt)
			return `${card.title} (${where}): ${card.receipt.items.map((it, i) => `${i + 1}. ${it.name}`).join(", ")}.${tail}`;
		if (card.numbers) return `${card.title} (${where}): ${card.numbers.big} ${card.numbers.bigLabel}.${tail}`;
		return "";
	}, [card, period]);

	const blob = async () => {
		await ready.current;
		finishPrint.current();
		return new Promise<Blob>((resolve, reject) =>
			canvas.current?.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
		);
	};
	const fileName = `soundtrail-${chosen}-${periodId}.png`;
	const canShare =
		typeof navigator.canShare === "function" &&
		navigator.canShare({ files: [new File([], "a.png", { type: "image/png" })] });
	const act = async (what: "share" | "copy" | "download" | "caption") => {
		try {
			if (what === "caption") {
				await navigator.clipboard.writeText(caption);
				return setStatus(t("Caption copied."));
			}
			if (what === "copy") {
				// The promise goes straight into the ClipboardItem: Safari only allows the write
				// while the click still counts, and drawing the card can take longer than that.
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blob() })]);
				return setStatus(t("Image copied. Paste it where you want it."));
			}
			const b = await blob();
			if (what === "share") {
				await navigator.share({ files: [new File([b], fileName, { type: "image/png" })], text: caption });
				return setStatus("");
			}
			const url = URL.createObjectURL(b);
			const a = document.createElement("a");
			a.href = url;
			a.download = fileName;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
			setStatus(t("Saved as {file}.", { file: fileName }));
		} catch (err) {
			// Closing the share sheet isn't an error.
			if ((err as Error)?.name === "AbortError") return;
			setStatus(
				what === "copy"
					? t("This browser can't copy images. Use Download instead.")
					: t("That didn't work. Try Download."),
			);
		}
	};

	// A finished video belongs to the card it was made from; any change to the card drops it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the dependencies are the trigger, not inputs.
	useEffect(() => setVideo(undefined), [card, format, theme, pictures]);
	const canVideo = videoType() !== undefined;
	const makeVideo = async () => {
		if (!card || recording) return;
		setVideo(undefined);
		setRecording(true);
		setStatus(t("Recording a 5-second video…"));
		try {
			const { blob: v, ext } = await recordCardVideo(card, format, theme, pictures);
			const name = `soundtrail-${chosen}-${periodId}.${ext}`;
			const file = new File([v], name, { type: v.type });
			// The share sheet needs a fresh tap (the one that started the recording has expired by now),
			// so a phone gets a "Share video" button; elsewhere the file is saved right away.
			if (
				typeof navigator.share === "function" &&
				typeof navigator.canShare === "function" &&
				navigator.canShare({ files: [file] })
			) {
				setVideo(file);
				return setStatus(t("Your video is ready."));
			}
			const url = URL.createObjectURL(v);
			const a = document.createElement("a");
			a.href = url;
			a.download = name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
			setStatus(t("Saved as {file}.", { file: name }));
		} catch {
			setStatus(t("This browser can't record the video. Use Download for a picture instead."));
		} finally {
			setRecording(false);
		}
	};

	const shareVideo = async () => {
		if (!video) return;
		try {
			await navigator.share({ files: [video], text: caption });
			setStatus("");
		} catch (err) {
			if ((err as Error)?.name !== "AbortError") setStatus(t("That didn't work. Try Download."));
		}
	};

	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{period}
						<SrOnly>: </SrOnly>
					</span>
					{t("Share")}
				</h1>
			</header>
			<div className="content share">
				<div className="share-controls">
					<Choice
						variant="chips"
						legend={t("What")}
						value={chosen}
						onChange={setContent}
						options={contents.map(([value, label]) => ({ value, label }))}
						className="share-choice"
					/>
					<Choice
						variant="chips"
						legend={t("Shape")}
						value={format}
						onChange={setFormat}
						options={[
							{ value: "story", label: t("Story 9:16") },
							{ value: "square", label: t("Square") },
							{ value: "wide", label: t("Wide 16:9") },
						]}
						className="share-choice"
					/>
					<Choice
						variant="chips"
						legend={t("Colour")}
						value={theme}
						onChange={setTheme}
						options={[
							{ value: "night", label: t("Night") },
							{ value: "mint", label: t("Mint") },
							{ value: "colour", label: t("Your colour") },
						]}
						className="share-choice"
					/>
					{chosen !== "numbers" && chosen !== "lineup" && chosen !== "persona" && (
						<Choice
							variant="chips"
							legend={t("How many")}
							value={count}
							onChange={setCount}
							options={[
								{ value: "3", label: "3" },
								{ value: "5", label: "5" },
								{ value: "10", label: "10" },
							]}
							unavailable={format === "wide" ? { values: ["10"], reason: t("Wide fits 5 at most.") } : undefined}
							className="share-choice"
						/>
					)}
					{/* Several independent options: checkboxes, squares with a check. */}
					{(chosen === "artists" || chosen === "tracks" || chosen === "albums" || accountName(providerId)) && (
						<fieldset className="check-list">
							<legend className="choice-legend">{t("Show")}</legend>
							{(chosen === "artists" || chosen === "tracks" || chosen === "albums") && (
								<label className="check-row">
									<input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} />
									{t("Pictures")}
								</label>
							)}
							{accountName(providerId) && (
								<label className="check-row">
									<input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
									{t("My username")}
								</label>
							)}
						</fieldset>
					)}
					<div className="share-actions">
						{canShare && (
							<button type="button" className="btn" disabled={!card || empty} onClick={() => void act("share")}>
								{t("Share")}
							</button>
						)}
						<button
							type="button"
							className={canShare ? "btn-outline" : "btn"}
							disabled={!card || empty}
							onClick={() => void act("download")}
						>
							{t("Download")}
						</button>
						<button type="button" className="btn-outline" disabled={!card || empty} onClick={() => void act("copy")}>
							{t("Copy image")}
						</button>
						{canVideo && (
							<button
								type="button"
								className="btn-outline"
								disabled={!card || empty || recording}
								onClick={() => void makeVideo()}
							>
								{recording ? <Busy text={t("Recording")} /> : t("Video (5 s)")}
							</button>
						)}
						{video && !recording && (
							<button type="button" className="btn" onClick={() => void shareVideo()}>
								{t("Share video")}
							</button>
						)}
					</div>
					{caption && (
						<div className="share-caption">
							<span className="choice-legend">{t("Caption")}</span>
							<p>{caption}</p>
							<button type="button" className="btn-outline is-small" onClick={() => void act("caption")}>
								{t("Copy caption")}
							</button>
						</div>
					)}
					<p className={status ? "note is-ok" : "sr-only"} role="status">
						{status}
					</p>
				</div>
				<div className="share-preview">
					{!card ? (
						<div className="skeleton tall" />
					) : empty ? (
						<p className="note">{t("Nothing to share for this period yet. Pick a longer period above.")}</p>
					) : (
						<canvas ref={canvas} className={`share-canvas is-${format}`} role="img" aria-label={caption} />
					)}
				</div>
			</div>
		</>
	);
}
