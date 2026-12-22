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

const images = new Map<string, Promise<ImageBitmap | null>>();

/** Covers are fetched as data (the image hosts allow it), so the canvas can still be exported. */
export function loadImage(url: string | undefined): Promise<ImageBitmap | null> {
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
