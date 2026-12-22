/** Share cards: ranked lists (artists, tracks, albums) and genres. Both return each row's strip (top, bottom). */
import { formatShare, genreTitle } from "../../../app/format";
import { genreTones, tonesFor } from "../data";
import { clamp, fit, font, type Palette } from "./canvas";
import type { Card, Format, Theme } from "./card";

/** Rank, picture and name per row; `bitmaps` holds the loaded pictures in the same order. */
export function drawRows(
	ctx: CanvasRenderingContext2D,
	rows: NonNullable<Card["rows"]>,
	bitmaps: (ImageBitmap | null)[],
	pictures: boolean,
	theme: Theme,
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
	const n = rows.length;
	const rowH = Math.min(bh / n, 168 * u * k);
	// The story card is narrow for its height: smaller pictures and type leave the names more of the line.
	const story = format === "story";
	const img = rowH * (story ? 0.64 : 0.74);
	// In the wide format the list is centred beside the title.
	const oy = wide ? (bh - rowH * n) / 2 : 0;
	const bands = Array.from({ length: n }, (_, i) => [by + oy + rowH * i, by + oy + rowH * (i + 1)] as [number, number]);
	// One size for every name on the card: a long name takes a second line instead of shrinking or being cut.
	const nameSize = Math.min(rowH * 0.3, 46 * u * (story ? Math.min(k, 1.25) : k));
	const lineH = nameSize * 1.08;
	const subSize = nameSize * 0.72;
	const subH = subSize * 1.3;
	// The same colours as the list on the page: neighbours never share one.
	const rowTones = tonesFor(rows.map((row) => row.name));
	rows.forEach((row, i) => {
		// Story rows are narrow: without an artist line the play count goes under the name.
		const stack = story && !row.sub;
		const r = stack ? { ...row, sub: row.value, value: undefined } : row;
		const cy = by + oy + rowH * i + rowH / 2;
		let x = bx;
		ctx.textBaseline = "middle";
		ctx.fillStyle = p.sub;
		ctx.font = font(800, Math.min(rowH * (story ? 0.24 : 0.3), 40 * u * k));
		ctx.textAlign = "right";
		ctx.fillText(String(r.rank), x + rowH * (story ? 0.26 : 0.34), cy);
		ctx.textAlign = "left";
		x += rowH * (story ? 0.4 : 0.52);
		if (pictures) {
			const tone = rowTones[i];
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
			x += img + rowH * (story ? 0.14 : 0.2);
		}
		const end = bx + bw;
		let right = end;
		// Without an artist line the count stands right of the name; with one it ends that line,
		// so the name gets the whole width.
		if (r.value && !r.sub) {
			ctx.font = font(700, subSize);
			ctx.fillStyle = p.sub;
			ctx.textAlign = "right";
			ctx.fillText(r.value, end, cy);
			right -= ctx.measureText(r.value).width + rowH * 0.2;
			ctx.textAlign = "left";
		}
		ctx.font = font(800, nameSize);
		const lines = clamp(ctx, r.name, right - x, 2);
		const top = cy - (lines.length * lineH + (r.sub ? subH : 0)) / 2;
		ctx.fillStyle = p.fg;
		lines.forEach((l, j) => {
			ctx.fillText(l, x, top + lineH * (j + 0.5));
		});
		if (r.sub) {
			const sy = top + lines.length * lineH + subH / 2;
			let room = end - x;
			if (r.value) {
				ctx.font = font(700, subSize);
				ctx.fillStyle = p.sub;
				ctx.textAlign = "right";
				ctx.fillText(r.value, end, sy);
				ctx.textAlign = "left";
				room -= ctx.measureText(r.value).width + subSize;
			}
			ctx.fillStyle = p.sub;
			ctx.font = font(500, subSize);
			ctx.fillText(fit(ctx, r.sub, room), x, sy);
		}
	});
	return bands;
}

/** Name and share per genre, with a bar under them. */
export function drawGenres(
	ctx: CanvasRenderingContext2D,
	genres: NonNullable<Card["genres"]>,
	theme: Theme,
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
	const n = genres.length;
	const rowH = Math.min(bh / n, 150 * u * k);
	const oy = wide ? (bh - rowH * n) / 2 : 0;
	const bands = Array.from({ length: n }, (_, i) => [by + oy + rowH * i, by + oy + rowH * (i + 1)] as [number, number]);
	const max = Math.max(...genres.map((g) => g.share));
	const tones = genreTones(genres.map((g) => g.name));
	// Name and share on their own line, the bar under them: a small genre keeps its whole name.
	const size = Math.min(rowH * 0.3, 40 * u * k);
	const barH = rowH * 0.3;
	ctx.textBaseline = "alphabetic";
	genres.forEach((g, i) => {
		const base = by + oy + rowH * i + size * 0.95;
		ctx.font = font(800, size);
		const pct = formatShare(g.share);
		ctx.fillStyle = p.sub;
		ctx.textAlign = "right";
		ctx.fillText(pct, bx + bw, base);
		ctx.textAlign = "left";
		ctx.fillStyle = p.fg;
		ctx.fillText(fit(ctx, genreTitle(g.name), bw - ctx.measureText(pct).width - size), bx, base);
		ctx.fillStyle = theme === "night" ? tones[i].bg : p.accent;
		ctx.beginPath();
		ctx.roundRect(bx, base + size * 0.4, Math.max(barH, bw * (g.share / max)), barH, barH / 2);
		ctx.fill();
	});
	return bands;
}
