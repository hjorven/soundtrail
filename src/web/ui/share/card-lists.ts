/** Share cards: ranked lists (artists, tracks, albums) and genres. Both return where each entry stands. */
import { formatShare, genreTitle } from "../../../app/format";
import { genreTones, tonesFor } from "../data";
import { clamp, drawPicture, font, type Palette, whole } from "./canvas";
import type { Card, Countdown, Format, Place, Theme } from "./card";

type Row = NonNullable<Card["rows"]>[number];

/** More rows than this stand in two columns on the square card; in one they would be too small to read on a phone. */
const ONE_COLUMN = 5;
/** Up to this many rows, the first one stands large on the story card, with the others under it. */
const FEW = 3;

/** Two columns on the square card, one everywhere else. */
function columns(format: Format, n: number, bw: number, u: number) {
	const cols = format === "square" && n > ONE_COLUMN ? 2 : 1;
	const gap = 40 * u;
	const width = (bw - gap * (cols - 1)) / cols;
	return { cols, perCol: Math.ceil(n / cols), width, step: width + gap };
}

/** Rank, picture and name per row; `bitmaps` holds the loaded pictures in the same order. */
export function drawRows(
	ctx: CanvasRenderingContext2D,
	all: Row[],
	bitmaps: (ImageBitmap | null)[],
	pictures: boolean,
	theme: Theme,
	format: Format,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	p: Palette,
): Countdown {
	const story = format === "story";
	// The same colours as the list on the page: neighbours never share one.
	const tones = tonesFor(all.map((row) => row.name)).map((tone) =>
		theme === "colour" ? { bg: p.accent, ink: p.onAccent } : tone,
	);
	const hero = story && all.length <= FEW;
	const rows = hero ? all.slice(1) : all;
	const n = rows.length;
	const { cols, perCol, width, step } = columns(format, n, bw, u);
	const rowH = n ? Math.min((hero ? bh * 0.4 : bh) / perCol, (story ? (hero ? 230 : 330) : 230) * u) : 0;
	const places: Place[] = [];
	let top = by;
	if (hero) {
		const h = bh - rowH * n - (n ? 24 * u : 0);
		const at = drawFirst(ctx, all[0], bitmaps[0], pictures, tones[0], bx, by, bw, h, u, n > 0, p);
		top = by + bh - rowH * n;
		places.push({ x: bx, y: by, w: bw, h: top - by, at });
	} else top += (bh - rowH * perCol) / 2;

	// Every number and picture in the list takes the same room, so the names line up.
	const rankSize = Math.max(31 * u, Math.min(rowH * 0.24, 56 * u));
	ctx.font = font(800, rankSize);
	const rankW = Math.max(...rows.map((r) => ctx.measureText(String(r.rank)).width), 0);
	const img = Math.min(rowH * (story ? 0.66 : 0.72), cols > 1 ? 76 * u : rowH);
	const gap = (cols > 1 ? 14 : 24) * u;
	const textX = rankW + gap + (pictures ? img + gap : 0);
	const room = width - textX;

	// The count: at the end of the artist line, right of the name without one, and under the name where the
	// row is narrow. Two columns have no room for artist and count; the artist matters more.
	const parts = rows.map((r) => {
		if (cols > 1) return { sub: r.sub ?? r.value };
		if (story && !r.sub) return { sub: r.value };
		return r.sub ? { sub: r.sub, end: r.value } : { side: r.value };
	});
	// Two lines of a name and its artist fill a row of two columns: the lines stand closer there.
	const line = cols > 1 ? 1.04 : 1.08;
	const subLine = cols > 1 ? 1.16 : 1.3;
	// One size for every name: the largest at which all stand whole, on one or two lines.
	const least = (story ? 40 : cols > 1 ? 32 : 34) * u;
	const subOf = (size: number) => Math.max((story ? 34 : 31) * u, size * 0.68);
	const linesAt = (size: number, sub: boolean) =>
		Math.max(1, Math.min(2, Math.floor((rowH - (sub ? subOf(size) * subLine : 0)) / (size * line))));
	const nameRoom = (i: number, size: number) => {
		const side = parts[i].side;
		if (!side) return room;
		ctx.font = font(700, subOf(size));
		return room - ctx.measureText(side).width - gap;
	};
	let nameSize = Math.min(rowH * 0.3, (story ? 62 : cols > 1 ? 34 : 50) * u);
	let twoLines = least;
	for (; nameSize > least; nameSize -= 2 * u) {
		if (twoLines === least && rows.every((_, i) => linesAt(nameSize, Boolean(parts[i].sub)) === 2)) twoLines = nameSize;
		const fits = rows.every((r, i) => {
			const w = nameRoom(i, nameSize);
			ctx.font = font(800, nameSize);
			return whole(ctx, r.name, w, linesAt(nameSize, Boolean(parts[i].sub)));
		});
		if (fits) break;
	}
	// Nothing holds the longest name: it is cut then, and doesn't make the others small.
	if (nameSize <= least) nameSize = Math.max(least, Math.min(twoLines, 44 * u));
	const subSize = subOf(nameSize);

	rows.forEach((r, i) => {
		const x = bx + Math.floor(i / perCol) * step;
		const cy = top + rowH * (i % perCol) + rowH / 2;
		const { sub, end, side } = parts[i];
		places.push({ x, y: cy - rowH / 2, w: width, h: rowH, at: cy });
		ctx.textBaseline = "middle";
		ctx.fillStyle = p.sub;
		ctx.font = font(800, rankSize);
		ctx.textAlign = "right";
		ctx.fillText(String(r.rank), x + rankW, cy);
		if (pictures) {
			const at = hero ? i + 1 : i;
			const ix = x + rankW + gap;
			ctx.save();
			ctx.beginPath();
			if (r.round) ctx.arc(ix + img / 2, cy, img / 2, 0, Math.PI * 2);
			else ctx.roundRect(ix, cy - img / 2, img, img, img * 0.1);
			ctx.clip();
			drawPicture(ctx, bitmaps[at], r.name, [ix, cy - img / 2, img, img], tones[at].bg, tones[at].ink);
			ctx.restore();
		}
		const right = x + width;
		const w = nameRoom(i, nameSize);
		ctx.font = font(800, nameSize);
		const lines = clamp(ctx, r.name, w, linesAt(nameSize, Boolean(sub)));
		const lineH = nameSize * line;
		const y = cy - (lines.length * lineH + (sub ? subSize * subLine : 0)) / 2;
		ctx.textAlign = "left";
		ctx.fillStyle = p.fg;
		lines.forEach((l, j) => {
			ctx.fillText(l, x + textX, y + lineH * (j + 0.5));
		});
		ctx.fillStyle = p.sub;
		const subY = y + lines.length * lineH + (subSize * subLine) / 2;
		const count = end ?? side;
		let left = room;
		if (count) {
			ctx.font = font(700, subSize);
			ctx.textAlign = "right";
			ctx.fillText(count, right, side ? cy : subY);
			ctx.textAlign = "left";
			left -= ctx.measureText(count).width + subSize;
		}
		if (sub) {
			ctx.font = font(500, subSize);
			ctx.fillText(clamp(ctx, sub, left, 1)[0] ?? "", x + textX, subY);
		}
	});
	return { places, dot: p.sub, ring: p.accent, u };
}

/** Number one on the story card: a wide picture with the name under it, or the name on a panel without pictures. Returns the middle of the name's first line. */
function drawFirst(
	ctx: CanvasRenderingContext2D,
	r: Row,
	bmp: ImageBitmap | null | undefined,
	pictures: boolean,
	tone: { bg: string; ink: string },
	x: number,
	y: number,
	w: number,
	h: number,
	u: number,
	ranked: boolean,
	p: Palette,
): number {
	const pad = pictures ? 0 : 48 * u;
	const subSize = 42 * u;
	const sub = [r.sub, r.value].filter(Boolean).join(" · ");
	const subH = sub ? subSize * 1.5 : 0;
	const rank = ranked ? `${r.rank}` : "";
	const measureRank = (size: number) => {
		ctx.font = font(900, size);
		return rank ? ctx.measureText(rank).width + size * 0.35 : 0;
	};
	let size = 116 * u;
	const least = 56 * u;
	for (; size > least; size -= 2 * u) {
		const room = w - 2 * pad - measureRank(size);
		if (whole(ctx, r.name, room, 2)) break;
	}
	const indent = measureRank(size);
	const lines = clamp(ctx, r.name, w - 2 * pad - indent, 2);
	const textH = lines.length * size * 1.04 + subH;
	const gap = 28 * u;
	const picH = pictures ? Math.min(h - textH - gap, w) : h;
	// What the picture doesn't need goes above and below.
	const top = y + (pictures ? Math.max(0, h - textH - gap - picH) / 2 : 0);
	ctx.save();
	ctx.beginPath();
	ctx.roundRect(x, top, w, picH, 40 * u);
	ctx.clip();
	if (pictures) drawPicture(ctx, bmp, r.name, [x, top, w, picH], tone.bg, tone.ink);
	else {
		ctx.fillStyle = tone.bg;
		ctx.fillRect(x, top, w, picH);
	}
	ctx.restore();
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	const tx = x + pad;
	let base = (pictures ? top + picH + gap : top + picH - pad - textH) + size * 0.84;
	const middle = base - size * 0.34;
	ctx.font = font(900, size);
	ctx.fillStyle = pictures ? p.accent : tone.ink;
	ctx.fillText(rank, tx, base);
	ctx.fillStyle = pictures ? p.fg : tone.ink;
	for (const l of lines) {
		ctx.fillText(l, tx + indent, base);
		base += size * 1.04;
	}
	ctx.fillStyle = pictures ? p.sub : tone.ink;
	ctx.font = font(600, subSize);
	if (sub) ctx.fillText(clamp(ctx, sub, w - 2 * pad - indent, 1)[0], tx + indent, base - size * 0.84 + subSize * 1.05);
	return middle;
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
	p: Palette,
): [number, number][] {
	const story = format === "story";
	const { perCol, width, step } = columns(format, genres.length, bw, u);
	const rowH = Math.min(bh / perCol, (story ? 440 : 230) * u);
	const top = by + (bh - rowH * perCol) / 2;
	const bands = Array.from({ length: perCol }, (_, i): [number, number] => [top + rowH * i, top + rowH * (i + 1)]);
	const max = Math.max(...genres.map((g) => g.share ?? 0));
	const tones = genreTones(genres.map((g) => g.name));
	const names = genres.map((g) => genreTitle(g.name));
	const least = (story ? 40 : 32) * u;
	if (genres.some((g) => g.share === undefined)) {
		// Only the order is known: a tile per genre with its rank, all the same length, because a bar would claim an amount.
		const h = rowH - 14 * u;
		const pad = Math.min(h * 0.3, 40 * u);
		let size = Math.max(least, Math.min(h * 0.42, (story ? 96 : 56) * u));
		const indent = () => {
			ctx.font = font(900, size);
			return ctx.measureText(String(genres.length)).width + size * 0.45;
		};
		for (; size > least; size -= 2 * u) {
			const room = width - 2 * pad - indent();
			ctx.font = font(800, size);
			if (names.every((name) => ctx.measureText(name).width <= room)) break;
		}
		// Nothing holds the longest name: it is cut then, and doesn't make the others small.
		if (size <= least) size = Math.max(least, Math.min(h * 0.42, 44 * u));
		const nameX = pad + indent();
		ctx.textBaseline = "middle";
		ctx.textAlign = "left";
		names.forEach((name, i) => {
			const x = bx + Math.floor(i / perCol) * step;
			const cy = top + rowH * (i % perCol) + rowH / 2;
			ctx.fillStyle = theme === "night" ? tones[i].bg : p.accent;
			ctx.beginPath();
			ctx.roundRect(x, cy - h / 2, width, h, Math.min(24 * u, h * 0.25));
			ctx.fill();
			ctx.fillStyle = theme === "night" ? tones[i].ink : p.onAccent;
			ctx.font = font(900, size);
			ctx.fillText(String(i + 1), x + pad, cy);
			ctx.font = font(800, size);
			ctx.fillText(clamp(ctx, name, width - pad - nameX, 1)[0] ?? "", x + nameX, cy);
		});
		return bands;
	}
	const shares = genres.map((g) => formatShare(g.share ?? 0));
	// Name and share on their own line, the bar under them: a small genre keeps its whole name.
	let size = Math.max(least, Math.min(rowH * 0.3, (story ? 96 : 56) * u));
	for (; size > least; size -= 2 * u) {
		ctx.font = font(800, size);
		if (names.every((name, i) => ctx.measureText(name).width + ctx.measureText(shares[i]).width + size <= width)) break;
	}
	const barH = rowH * 0.3;
	ctx.textBaseline = "alphabetic";
	genres.forEach((g, i) => {
		const x = bx + Math.floor(i / perCol) * step;
		// Name, gap and bar stand in the middle of the row.
		const base = top + rowH * (i % perCol) + (rowH - size * 1.2 - barH) / 2 + size * 0.8;
		ctx.font = font(800, size);
		ctx.fillStyle = p.sub;
		ctx.textAlign = "right";
		ctx.fillText(shares[i], x + width, base);
		ctx.textAlign = "left";
		ctx.fillStyle = p.fg;
		ctx.fillText(clamp(ctx, names[i], width - ctx.measureText(shares[i]).width - size, 1)[0] ?? "", x, base);
		ctx.fillStyle = theme === "night" ? tones[i].bg : p.accent;
		ctx.beginPath();
		ctx.roundRect(x, base + size * 0.4, Math.max(barH, width * ((g.share ?? 0) / max)), barH, barH / 2);
		ctx.fill();
	});
	return bands;
}
