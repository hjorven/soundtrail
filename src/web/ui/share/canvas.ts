/** Drawing helpers and colours every share card uses. */
import { type PhotoCredit, photoCredit } from "../../../shared/enrichment/art";
import type { Tone } from "../../brand";
import { initial } from "../components/initial";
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

/** Who took the photos that have arrived. A photo is never drawn before this is known. */
const credits = new Map<string, PhotoCredit>();

/** Who to name for a picture on a card; nothing while it isn't here, or when it needs no name. */
export const creditOf = (url: string | undefined): PhotoCredit | undefined =>
	url && arrived.has(url) ? credits.get(url) : undefined;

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
			.then((b) => Promise.all([createImageBitmap(b), photoCredit(url).catch(() => null)]))
			.then(([b, credit]) => {
				if (credit) credits.set(url, credit);
				keep(b);
			})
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

/** What a reader sees as one character: an emoji or an accented letter is never cut in half. */
export function characters(text: string): string[] {
	if (typeof Intl.Segmenter !== "function") return Array.from(text);
	return Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);
}

/** How many of the characters fit into `max` px together with `end`. */
function howMany(ctx: CanvasRenderingContext2D, chars: string[], max: number, end: string): number {
	let n = chars.length;
	while (n > 1 && ctx.measureText(chars.slice(0, n).join("") + end).width > max) n--;
	return n;
}

export function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
	if (ctx.measureText(text).width <= max) return text;
	const chars = characters(text);
	return `${chars
		.slice(0, howMany(ctx, chars, max, "…"))
		.join("")
		.trimEnd()}…`;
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

/** Scripts written without spaces: their lines may break after any character. */
const NO_SPACES = /[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff]/;
const HYPHENS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{P}]+$/u;

/** The pieces a line may end after. A dash stays with the word before it: no line starts with "- Remastered". */
const wordsOf = (text: string) =>
	text
		.replace(/ ([-–—]) /g, "\u00a0$1 ")
		.split(" ")
		.filter(Boolean);

/** Ends a line inside a word: with a hyphen, unless the word has one there itself ("Wu-Tang"). */
export const endLine = (part: string, hyphen: string) => (/[-‐–—]$/.test(part) ? part : part + hyphen);

/** Where to divide a word of which `most` characters fit: between "AnnenMay" and "Kantereit" if it can, and never just before its end. */
function divide(chars: string[], most: number): number {
	if (most >= chars.length) return chars.length;
	for (let i = most; i > most * 0.4; i--) if (/\p{Ll}/u.test(chars[i - 1]) && /\p{Lu}/u.test(chars[i])) return i;
	return Math.max(Math.ceil(most / 2), Math.min(most, chars.length - 4));
}

/**
 * Words to lines of at most `max` px. A word wider than that is divided, never drawn past the edge.
 * With `limit`, whatever is left over is cut at the end of the last line.
 */
export function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, limit = Infinity): string[] {
	const width = (x: string) => ctx.measureText(x).width;
	const lines: string[] = [];
	let words = wordsOf(text);
	while (words.length) {
		if (lines.length === limit - 1) return [...lines, fit(ctx, words.join(" "), max)];
		let n = 0;
		while (n < words.length && width(words.slice(0, n + 1).join(" ")) <= max) n++;
		if (n) {
			lines.push(words.slice(0, n).join(" "));
			words = words.slice(n);
			continue;
		}
		const hyphen = HYPHENS.test(words[0]) ? "-" : "";
		const chars = characters(words[0]);
		const most = howMany(ctx, chars, max, hyphen);
		let cut = hyphen ? divide(chars, most) : most;
		// After a hyphen of its own is the best place, unless the last line then can't hold the rest.
		const own = chars.lastIndexOf("-", most - 1) + 1;
		const rest = [chars.slice(own).join(""), ...words.slice(1)].join(" ");
		if (own > most * 0.4 && own < chars.length && (lines.length < limit - 2 || width(rest) <= max)) cut = own;
		const part = chars.slice(0, cut).join("");
		lines.push(cut < chars.length ? endLine(part, hyphen) : part);
		words = [chars.slice(cut).join(""), ...words.slice(1)].filter(Boolean);
	}
	return lines;
}

/** Text in at most `lines` lines of `max` px; whatever is left over is cut at the end of the last one. */
export const clamp = (ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] =>
	wrap(ctx, text, max, lines);

/** Whether the text stands in `lines` lines of `max` px with nothing cut and no word divided. */
export function whole(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): boolean {
	if (wordsOf(text).some((w) => !NO_SPACES.test(w) && ctx.measureText(w).width > max)) return false;
	return wrap(ctx, text, max).length <= lines;
}

/** The largest size from `most` down to `least` at which every text stands whole in `lines` lines of `max` px. */
export function sizeFor(
	ctx: CanvasRenderingContext2D,
	texts: string[],
	weight: number,
	max: number,
	lines: number,
	most: number,
	least: number,
): number {
	for (let size = most; size > least; size -= 2) {
		ctx.font = font(weight, size);
		if (texts.every((x) => whole(ctx, x, max, lines))) return size;
	}
	return least;
}

/** A picture filling a box; until it is here, the first letter on `back`. The caller clips. */
export function drawPicture(
	ctx: CanvasRenderingContext2D,
	bmp: ImageBitmap | null | undefined,
	name: string,
	[x, y, w, h]: [number, number, number, number],
	back: string,
	ink: string,
) {
	if (bmp) {
		const s = Math.max(w / bmp.width, h / bmp.height);
		ctx.drawImage(bmp, x + (w - bmp.width * s) / 2, y + (h - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
		return;
	}
	ctx.save();
	ctx.fillStyle = back;
	ctx.fillRect(x, y, w, h);
	ctx.fillStyle = ink;
	ctx.font = font(900, Math.min(w, h) * 0.46);
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillText(initial(name), x + w / 2, y + h / 2 + Math.min(w, h) * 0.03);
	ctx.restore();
}
