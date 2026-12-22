/**
 * A five-second video of a share card, for stories: the header and title
 * stand from the first frame, the content arrives one band at a time (a bar,
 * a receipt line; ranked lists count down to number one), then the finished
 * card holds. Made in the browser; nothing leaves the device.
 *
 * The frames are computed one by one and encoded as MP4 (mp4.ts), so a slow
 * device needs longer but the video never stutters. Browsers without that
 * encoder film the canvas in real time with MediaRecorder instead.
 *
 * Motion follows the brand book: one direction (up), eased out, nothing
 * loops, and the last frames are the still card exactly.
 */
import { loadPictures, within } from "./share/canvas";
import {
	type Band,
	type Card,
	type CardBox,
	type Countdown,
	draw,
	type Format,
	pictureUrls,
	SIZES,
	type Theme,
} from "./share/card";
import type { Print } from "./share/card-receipt";

const VIDEO_MS = 5000;
const FPS = 30;
const BITRATE = 8_000_000;
const CONTENT_START = 650;
const CONTENT_SPAN = 2400;
const PIECE_MS = 520;
/** The countdown: the last place starts at CONTENT_START, second place by this time, then a pause before first place. */
const SECOND_START = 1680;
const PAUSE_MS = 400;
/** How long the trail stays once first place has landed, and how long it takes to fade. */
const TRAIL_STAYS = 700;
const TRAIL_FADES = 300;

/** MP4 where the browser can write it (Safari, recent Chrome), WebM otherwise. */
const TYPES = [
	"video/mp4;codecs=avc1.42E01E",
	"video/mp4",
	"video/webm;codecs=vp9",
	"video/webm;codecs=vp8",
	"video/webm",
];

function recorderType(): string | undefined {
	if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function")
		return undefined;
	return TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

/**
 * H.264 at 1080p. Constrained Baseline first: every phone plays it, and Safari's encoder stalls on the High
 * profile (https://github.com/WebKit/WebKit/pull/74602). High for encoders that offer nothing else.
 */
const H264 = ["avc1.424028", "avc1.640028"];

/** The H.264 profile this browser can encode a card in, if any. */
async function encoderCodec([width, height]: [number, number]): Promise<string | undefined> {
	if (typeof VideoEncoder === "undefined") return undefined;
	for (const codec of H264) {
		const config = { codec, width, height, bitrate: BITRATE, framerate: FPS };
		const able = await VideoEncoder.isConfigSupported(config).catch(() => undefined);
		if (able?.supported) return codec;
	}
	return undefined;
}

/** Whether this browser can make a video at all, one way or the other. */
export const canMakeVideo = async () => recorderType() !== undefined || (await encoderCodec(SIZES.story)) !== undefined;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
/** Ends a little past its goal and settles. */
const overshoot = (x: number) => 1 + 2.4 * (clamp01(x) - 1) ** 3 + 1.4 * (clamp01(x) - 1) ** 2;

/** The receipt's time: printing, then the tug that tears it off, then the slot goes. */
const PRINTED = 0.86;
const TORN = 0.93;

/**
 * The receipt, printing: the slip feeds up out of a flat slot at its bottom edge, one line at a time,
 * a quick feed and a short stop per line like a till printer. A tug of a few pixels tears it off and
 * the slot closes. `progress` runs 0..1; at 1 it is the still card.
 */
export function printFrame(ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, pr: Print, progress: number): void {
	const n = pr.lines.length;
	const printed = clamp01(progress / PRINTED);
	const k = printed * n;
	const idx = Math.min(n - 1, Math.floor(k));
	const prev = idx === 0 ? pr.top : pr.lines[idx - 1];
	const cut = printed >= 1 ? pr.bottom : prev + (pr.lines[idx] - prev) * easeOut((k - idx) * 2.5);
	const shown = cut - pr.top;
	// Until the tug the slip sits a little low, its end inside the slot.
	const low = 10 * pr.u * (1 - easeOut((progress - PRINTED) / (TORN - PRINTED)));
	if (shown > 0) {
		const y = pr.bottom - shown + low;
		ctx.drawImage(full, pr.x - 2, pr.top, pr.w + 4, shown, pr.x - 2, y, pr.w + 4, shown);
	}
	const open = 1 - easeOut((progress - TORN) / (1 - TORN));
	if (open <= 0) return;
	const h = 16 * pr.u * open;
	const side = 16 * pr.u;
	ctx.fillStyle = pr.slot;
	ctx.beginPath();
	ctx.roundRect(pr.x - side, pr.bottom + 12 * pr.u - h / 2, pr.w + 2 * side, h, h / 2);
	ctx.fill();
}

/** When each place starts to arrive (ms), first place first. */
export function countdownStarts(places: number): number[] {
	if (places < 2) return [CONTENT_START];
	const step = places > 2 ? Math.min(PIECE_MS, (SECOND_START - CONTENT_START) / (places - 2)) : 0;
	const second = CONTENT_START + step * (places - 2);
	return [second + PIECE_MS + PAUSE_MS, ...Array.from({ length: places - 1 }, (_, i) => second - step * i)];
}

/**
 * A ranked list, last place first. A trail of dots climbs along the numbers with it and opens into
 * a ring at first place, which comes last, after a pause and with a small overshoot. Then the trail fades.
 */
function countdownFrame(ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, c: Countdown, ms: number) {
	const { places, u } = c;
	const starts = countdownStarts(places.length);
	places.forEach((p, i) => {
		const x = (ms - starts[i]) / PIECE_MS;
		if (x <= 0) return;
		const way = Math.min(36 * u, p.h * 0.2) * (1 - (i ? easeOut(x) : overshoot(x)));
		ctx.save();
		ctx.beginPath();
		ctx.rect(p.x, p.y, p.w, p.h);
		ctx.clip();
		ctx.globalAlpha = easeOut(x);
		ctx.drawImage(full, p.x, p.y, p.w, p.h, p.x, p.y + way, p.w, p.h);
		ctx.restore();
	});

	const last = places.length - 1;
	const landed = starts[0] + PIECE_MS;
	const alpha = 1 - clamp01((ms - landed - TRAIL_STAYS) / TRAIL_FADES);
	if (!last || ms < starts[last] || alpha <= 0) return;
	// The place it is on its way to, and how far it has come from the one below.
	const to = Math.max(
		0,
		starts.findIndex((s) => ms >= s),
	);
	const from = Math.min(last, to + 1);
	// Second to first place it already sets off in the pause.
	const early = to === 1 ? clamp01((ms - starts[1] - PIECE_MS) / (PAUSE_MS + PIECE_MS * 0.4)) : 0;
	const lead = to === 0 ? clamp01((ms - starts[0] + PAUSE_MS) / (PAUSE_MS + PIECE_MS * 0.4)) : early;
	const left = (i: number) => places[i].x - (places[i].x > places[0].x ? 20 : 36) * u;
	const between = (a: number, b: number, k: number) =>
		// Into the other column it steps; a line across would run through the names.
		left(a) === left(b) ? places[a].at + (places[b].at - places[a].at) * k : places[b].at;
	const head =
		to === 0 || early > 0
			? { x: left(0), y: between(Math.min(1, last), 0, easeOut(lead)) }
			: { x: left(to), y: between(from, to, easeOut((ms - starts[to]) / PIECE_MS)) };
	ctx.save();
	ctx.globalAlpha = alpha;
	ctx.fillStyle = c.dot;
	const dots = (x: number, bottom: number, top: number) => {
		for (let y = bottom; y > top + 14 * u; y -= 24 * u) {
			ctx.beginPath();
			ctx.arc(x, y, 4 * u, 0, Math.PI * 2);
			ctx.fill();
		}
	};
	// One line per column: up to the head where it is, up to its top place where it has passed.
	for (const x of new Set(places.map((_, i) => left(i)))) {
		const own = places.filter((_, i) => left(i) === x && starts[i] <= ms).map((p) => p.at);
		if (own.length) dots(x, Math.max(...own), x === head.x ? head.y : Math.min(...own) - 14 * u);
	}
	const open = easeOut((ms - starts[0]) / PIECE_MS);
	ctx.beginPath();
	ctx.arc(head.x, head.y, (8 + 3 * open) * u, 0, Math.PI * 2);
	if (open > 0) ctx.arc(head.x, head.y, 6 * open * u, 0, Math.PI * 2, true);
	ctx.fillStyle = c.ring;
	ctx.fill();
	ctx.restore();
}

/**
 * The content, band by band, each clipped to its own strip so pieces never overlap. They arrive in
 * the order of `box.bands` (the lineup's from the bottom up). A figure builds itself up beside them. `progress` runs 0..1.
 */
export function bandFrame(ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, box: CardBox, progress: number) {
	box.figure?.(ctx, progress);
	const u = Math.min(full.width, full.height) / 1080;
	const rise = 36 * u;
	// The content may reach a little outside its box: the highest and lowest band reach past it too.
	const top = box.y - 24 * u;
	const bottom = Math.min(full.height, box.y + box.h + 24 * u);
	const n = Math.max(1, Math.min(box.bands?.length ?? box.pieces, 16));
	const strips: Band[] =
		box.bands?.slice(0, n) ??
		Array.from({ length: n }, (_, i) => [box.y + (box.h / n) * i, box.y + (box.h / n) * (i + 1)]);
	const highest = Math.min(...strips.map((s) => s[0]));
	const lowest = Math.max(...strips.map((s) => s[1]));
	// Bands stay in the content's own column: in the wide format the title sits beside it on the same rows.
	const edges = [Math.max(0, box.x - 24 * u), Math.min(full.width, box.x + box.w + 24 * u)];
	const piece = PIECE_MS / CONTENT_SPAN;
	strips.forEach((s, i) => {
		const e = easeOut((progress - (n === 1 ? 0 : ((1 - piece) * i) / (n - 1))) / piece);
		if (e <= 0) return;
		const y0 = s[0] === highest ? Math.min(top, s[0]) : s[0];
		const y1 = s[1] === lowest ? Math.max(bottom, s[1]) : s[1];
		const left = s[2] ?? edges[0];
		const cw = (s[3] ?? edges[1]) - left;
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

interface Watch {
	signal: AbortSignal;
	onFrame?: (frame: HTMLCanvasElement, progress: number) => void;
}

/**
 * Makes the video of a card. Aborting `signal` stops at once and throws its reason. `onFrame` gets
 * every frame as it is made and how far the video is (0..1), for the preview and the progress bar.
 */
export async function makeCardVideo(
	card: Card,
	format: Format,
	theme: Theme,
	pictures: boolean,
	{ signal, onFrame }: Watch,
): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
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
	const progressAt = (ms: number) => (ms - CONTENT_START) / CONTENT_SPAN;
	const { countdown } = box;
	const end = countdown
		? countdownStarts(countdown.places.length)[0] +
			PIECE_MS +
			(countdown.places.length > 1 ? TRAIL_STAYS + TRAIL_FADES : 0)
		: CONTENT_START + CONTENT_SPAN;
	const frame = (ms: number) => {
		// The finished card exactly, for the rest of the video.
		if (ms >= end) ctx.drawImage(full, 0, 0);
		else {
			// Header, title and footer.
			ctx.drawImage(base, 0, 0);
			if (box.print) printFrame(ctx, full, box.print, progressAt(ms));
			else if (countdown) countdownFrame(ctx, full, countdown, ms);
			else bandFrame(ctx, full, box, progressAt(ms));
		}
		onFrame?.(out, Math.min(1, ms / VIDEO_MS));
	};

	const codec = await encoderCodec([W, H]);
	signal.throwIfAborted();
	if (codec) {
		try {
			// Fetched for the first video only, and not stored for offline use (build.mjs): nobody else needs it.
			const { encodeMp4 } = await import("./mp4");
			signal.throwIfAborted();
			const blob = await encodeMp4(out, {
				codec,
				bitrate: BITRATE,
				fps: FPS,
				frames: (VIDEO_MS / 1000) * FPS,
				paint: (i) => frame((i * 1000) / FPS),
				signal,
			});
			return { blob, ext: "mp4" };
		} catch (err) {
			// No network for the encoder, or it gave up: film it instead.
			if (signal.aborted) throw signal.reason;
			console.warn("[soundtrail] video encoder:", err);
		}
	}
	return record(out, frame, signal);
}

/** Films `out` in real time while `frame` draws on it. */
async function record(
	out: HTMLCanvasElement,
	frame: (ms: number) => void,
	signal: AbortSignal,
): Promise<{ blob: Blob; ext: "mp4" | "webm" }> {
	const type = recorderType();
	if (!type) throw new VideoError("failed");
	frame(0);
	const stream = out.captureStream(FPS);
	let rec: MediaRecorder | undefined;
	try {
		rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: BITRATE });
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
				if (ms >= VIDEO_MS) return resolve();
				timer = window.setTimeout(tick, 1000 / FPS);
			};
			tick();
		});
		// Whichever comes first: the end of the clip, or `done` failing (aborted, recorder error).
		await Promise.race([played, done]).finally(() => clearTimeout(timer));
		// The finished card stays a moment longer, then stop.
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
