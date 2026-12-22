/** Drawing helpers and colours every share card uses. */
import type { Tone } from "../../brand";
import type { Theme } from "./card";

export const NIGHT = "#0b0d0c";
export const PAPER = "#f3f5f2";
const MINT = "#2ce5a0";

export interface Palette {
	bg: string;
	fg: string;
	sub: string;
	accent: string;
	onAccent: string;
}

export function palette(theme: Theme, tone: Tone): Palette {
	if (theme === "mint") return { bg: MINT, fg: NIGHT, sub: NIGHT, accent: NIGHT, onAccent: MINT };
	if (theme === "colour") return { bg: tone.bg, fg: tone.ink, sub: tone.ink, accent: tone.ink, onAccent: tone.bg };
	return { bg: NIGHT, fg: PAPER, sub: "#a7b0ab", accent: MINT, onAccent: NIGHT };
}

const FONT = "Figtree, Helvetica, Arial, sans-serif";
export const font = (weight: number, px: number) => `${weight} ${Math.round(px)}px ${FONT}`;

const images = new Map<string, Promise<void>>();
/** Pictures that have arrived: `draw` takes them from here and never waits. */
const arrived = new Map<string, ImageBitmap>();

/** The picture if it is already here. */
export const pictureOf = (url: string | undefined): ImageBitmap | null => (url && arrived.get(url)) || null;

/** Covers are fetched as data (the image hosts allow it), so the canvas can still be exported. */
function loadImage(url: string): Promise<void> {
	let p = images.get(url);
	if (p) return p;
	const keep = (b: ImageBitmap) => void arrived.set(url, b);
	if (url.startsWith("data:")) {
		// Generated artwork (sample data): decode through an <img>; fetch() of data: is outside connect-src.
		p = new Promise<ImageBitmap>((resolve, reject) => {
			const img = new Image();
			img.onload = () => {
				// Through a canvas of the picture's own size: WebKit otherwise hands out an SVG at the size
				// it last had on a page, which left a quarter of the picture on the card.
				const c = document.createElement("canvas");
				c.width = img.naturalWidth || 300;
				c.height = img.naturalHeight || 300;
				c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
				createImageBitmap(c).then(resolve, reject);
			};
			img.onerror = reject;
			img.src = url;
		}).then(keep, () => {});
	} else {
		// A host that hangs must not be waited for forever; a failed cover is
		// tried again next time instead of staying blank for the visit.
		p = fetch(url, { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) })
			.then((r) => (r.ok ? r.blob() : Promise.reject()))
			.then((b) => createImageBitmap(b))
			.then(keep)
			.catch(() => void images.delete(url));
	}
	images.set(url, p);
	return p;
}

/** Loads these pictures; `each` runs whenever one more is here. Null when there is nothing to wait for. */
export function loadPictures(urls: (string | undefined)[], each?: () => void): Promise<unknown> | null {
	const missing = [...new Set(urls)].filter((u): u is string => !!u && !arrived.has(u));
	if (!missing.length) return null;
	return Promise.all(missing.map((u) => loadImage(u).then(() => (arrived.has(u) ? each?.() : undefined))));
}

/** Waits for `p`, but never longer than `ms`. */
export const within = (p: Promise<unknown> | null, ms: number): Promise<unknown> =>
	p ? Promise.race([p, new Promise((r) => setTimeout(r, ms))]) : Promise.resolve();

export function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
	if (ctx.measureText(text).width <= max) return text;
	let t = text;
	while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
	return `${t.trimEnd()}…`;
}

export function logo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, p: Palette) {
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

/** Text in at most `lines` lines of `max` px; whatever is left over is cut at the end of the last one. */
export function clamp(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
	const all = wrap(ctx, text, max);
	if (all.length <= lines) return all;
	return [...all.slice(0, lines - 1), fit(ctx, all.slice(lines - 1).join(" "), max)];
}

/** Words to lines of at most `max` px. */
export function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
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
