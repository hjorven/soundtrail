/**
 * A five-second video of a share card, for stories: the header and title
 * rise in, then the content arrives one band at a time (a row, a bar, a
 * receipt line), then the finished card holds. Recorded in the browser from
 * a canvas with MediaRecorder; nothing leaves the device.
 *
 * Motion follows the brand book: one direction (up), eased out, nothing
 * loops, and the last frames are the still card exactly.
 */
import { loadPictures, within } from "./share/canvas";
import { type Card, type CardBox, draw, type Format, pictureUrls, SIZES, type Theme } from "./share/card";
import type { Print } from "./share/card-receipt";

export const VIDEO_MS = 5000;
const FPS = 30;
const HEAD_MS = 600;
const CONTENT_START = 650;
const CONTENT_SPAN = 2400;
const PIECE_MS = 520;

/** MP4 where the browser can write it (Safari, recent Chrome), WebM otherwise. */
const TYPES = [
	"video/mp4;codecs=avc1.42E01E",
	"video/mp4",
	"video/webm;codecs=vp9",
	"video/webm;codecs=vp8",
	"video/webm",
];

export function videoType(): string | undefined {
	if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function")
		return undefined;
	return TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/**
 * The receipt, printing: the slip feeds up out of a slot at its bottom edge, one line at a time,
 * a quick feed and a short stop per line like a till printer. `progress` runs 0..1.
 */
export function printFrame(ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, pr: Print, progress: number): void {
	const n = pr.lines.length;
	const k = Math.min(1, Math.max(0, progress)) * n;
	const idx = Math.min(n - 1, Math.floor(k));
	const prev = idx === 0 ? pr.top : pr.lines[idx - 1];
	const cut = progress >= 1 ? pr.bottom : prev + (pr.lines[idx] - prev) * easeOut((k - idx) * 2.5);
	const shown = cut - pr.top;
	if (shown <= 0) return;
	ctx.save();
	ctx.beginPath();
	ctx.rect(pr.x - 2, pr.bottom - shown, pr.w + 4, shown);
	ctx.clip();
	ctx.drawImage(full, pr.x - 2, pr.top, pr.w + 4, shown, pr.x - 2, pr.bottom - shown, pr.w + 4, shown);
	ctx.restore();
}

/**
 * The content, band by band, each clipped to its own strip so pieces never overlap. They arrive in
 * the order of `box.bands` (the lineup's from the bottom up). `progress` runs 0..1.
 */
export function bandFrame(ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, box: CardBox, progress: number) {
	const u = Math.min(full.width, full.height) / 1080;
	const rise = 36 * u;
	// The content may reach a little outside its box: the highest and lowest band reach past it too.
	const top = box.y - 24 * u;
	const bottom = Math.min(full.height, box.y + box.h + 24 * u);
	const n = Math.max(1, Math.min(box.bands?.length ?? box.pieces, 16));
	const strips: [number, number][] =
		box.bands?.slice(0, n) ??
		Array.from({ length: n }, (_, i) => [box.y + (box.h / n) * i, box.y + (box.h / n) * (i + 1)]);
	const highest = Math.min(...strips.map((s) => s[0]));
	const lowest = Math.max(...strips.map((s) => s[1]));
	// Bands stay in the content's own column: in the wide format the title sits beside it on the same rows.
	const left = Math.max(0, box.x - 24 * u);
	const cw = Math.min(full.width, box.x + box.w + 24 * u) - left;
	const piece = PIECE_MS / CONTENT_SPAN;
	strips.forEach((s, i) => {
		const e = easeOut((progress - (n === 1 ? 0 : ((1 - piece) * i) / (n - 1))) / piece);
		if (e <= 0) return;
		const y0 = s[0] === highest ? Math.min(top, s[0]) : s[0];
		const y1 = s[1] === lowest ? Math.max(bottom, s[1]) : s[1];
		const way = box.lift === undefined ? rise : Math.min(rise, (s[1] - s[0]) * box.lift);
		ctx.save();
		ctx.beginPath();
		ctx.rect(left, y0, cw, y1 - y0);
		ctx.clip();
		ctx.globalAlpha = e;
		ctx.drawImage(full, left, y0, cw, y1 - y0, left, y0 + (1 - e) * way, cw, y1 - y0);
		ctx.restore();
	});
}

/** Why there is no video: the tab was left, or the browser's recorder gave up. */
export class VideoError extends Error {
	constructor(readonly why: "hidden" | "failed") {
		super(why);
	}
}

/**
 * Records the card. Aborting `signal` stops at once and throws its reason. `onFrame` gets every
 * frame as it is recorded and how far the recording is (0..1), for the preview and the progress bar.
 */
export async function recordCardVideo(
	card: Card,
	format: Format,
	theme: Theme,
	pictures: boolean,
	{ signal, onFrame }: { signal: AbortSignal; onFrame?: (frame: HTMLCanvasElement, progress: number) => void },
): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
	const type = videoType();
	if (!type) throw new Error("no video recording");
	const [W, H] = SIZES[format];
	const full = document.createElement("canvas");
	const base = document.createElement("canvas");
	// A cover host that hangs costs three seconds once; the card then has its letter tile, as in the preview.
	if (pictures) await within(loadPictures(pictureUrls(card)), 3000);
	const box = await draw(full, card, format, theme, pictures, true);
	await draw(base, card, format, theme, pictures, false);
	signal.throwIfAborted();
	if (!box) throw new Error("no canvas");

	const out = document.createElement("canvas");
	out.width = W;
	out.height = H;
	const ctx = out.getContext("2d");
	if (!ctx) throw new Error("no canvas");
	const u = Math.min(W, H) / 1080;
	const rise = 36 * u;
	const frame = (ms: number) => {
		ctx.globalAlpha = 1;
		ctx.fillStyle = box.bg;
		ctx.fillRect(0, 0, W, H);
		// Header, title and footer.
		const h = easeOut(ms / HEAD_MS);
		ctx.globalAlpha = h;
		ctx.drawImage(base, 0, (1 - h) * rise);
		ctx.globalAlpha = 1;
		const progress = (ms - CONTENT_START) / CONTENT_SPAN;
		if (box.print) printFrame(ctx, full, box.print, progress);
		else bandFrame(ctx, full, box, progress);
	};

	frame(0);
	const stream = out.captureStream(FPS);
	let rec: MediaRecorder | undefined;
	try {
		rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
		const chunks: Blob[] = [];
		rec.ondataavailable = (e) => {
			if (e.data.size) chunks.push(e.data);
		};
		const r = rec;
		let stopping = false;
		const done = new Promise<void>((resolve, reject) => {
			// A recorder that stops by itself has only part of the video.
			r.onstop = () => (stopping ? resolve() : reject(new VideoError("failed")));
			r.onerror = () => reject(new VideoError("failed"));
			signal.addEventListener("abort", () => reject(signal.reason), { once: true });
		});
		rec.start(250);
		// Timers, not animation frames: a tab in the background gets no frames, and the clip must still end at 5 s.
		// Leaving the tab stops the recording instead of stretching it.
		const t0 = performance.now();
		let timer = 0;
		const played = new Promise<void>((resolve, reject) => {
			const tick = () => {
				if (document.visibilityState === "hidden") return reject(new VideoError("hidden"));
				const ms = performance.now() - t0;
				frame(ms);
				onFrame?.(out, Math.min(1, ms / VIDEO_MS));
				if (ms >= VIDEO_MS) return resolve();
				timer = window.setTimeout(tick, 1000 / FPS);
			};
			tick();
		});
		// Whichever comes first: the end of the clip, or `done` failing (aborted, recorder error).
		await Promise.race([played, done]).finally(() => clearTimeout(timer));
		// The finished card exactly, then stop.
		ctx.globalAlpha = 1;
		ctx.drawImage(full, 0, 0);
		await Promise.race([new Promise((res) => setTimeout(res, 150)), done]);
		stopping = true;
		rec.stop();
		await done;
		if (!chunks.length) throw new VideoError("failed");
		const mime = type.split(";")[0];
		return { blob: new Blob(chunks, { type: mime }), ext: mime === "video/mp4" ? "mp4" : "webm" };
	} finally {
		if (rec && rec.state !== "inactive") rec.stop();
		for (const track of stream.getTracks()) track.stop();
	}
}
