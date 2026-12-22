/**
 * Writes an MP4 (H.264) from single frames with the browser's own encoder (WebCodecs).
 * A file of its own (build.mjs): it is only fetched for the first video.
 * The container is written by Mediabunny (MPL-2.0, https://github.com/Vanilagy/mediabunny).
 */
import { BufferTarget, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource } from "mediabunny";

/** An encoder that takes longer than this for one step has stopped working. */
const STALLED_MS = 15_000;

function inTime<T>(work: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const stalled = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error("encoder stalled")), STALLED_MS);
	});
	return Promise.race([work, stalled]).finally(() => clearTimeout(timer));
}

const BT709 = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;

/**
 * RGBA pixels as the brightness and colour planes a video is made of (I420), by the BT.709 formula the file
 * names. Width and height are even.
 */
export function toI420(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
	const size = width * height;
	const out = new Uint8Array(size * 1.5);
	let u = size;
	let v = size * 1.25;
	// Whole numbers, 65536 = 1: two million pixels a frame.
	for (let y = 0, i = 0, at = 0; y < height; y++) {
		for (let x = 0; x < width; x++, i++, at += 4)
			out[i] = (1_081_344 + 11_966 * rgba[at] + 40_254 * rgba[at + 1] + 4_064 * rgba[at + 2]) >> 16;
		if (y % 2) continue;
		// One colour for each square of four pixels.
		const row = at - width * 4;
		for (let x = 0; x < width; x += 2) {
			const a = row + x * 4;
			const b = a + width * 4;
			const red = rgba[a] + rgba[a + 4] + rgba[b] + rgba[b + 4];
			const green = rgba[a + 1] + rgba[a + 5] + rgba[b + 1] + rgba[b + 5];
			const blue = rgba[a + 2] + rgba[a + 6] + rgba[b + 2] + rgba[b + 6];
			out[u++] = (33_685_504 - 6_596 * red - 22_189 * green + 28_784 * blue) >> 18;
			out[v++] = (33_685_504 + 28_784 * red - 26_145 * green - 2_639 * blue) >> 18;
		}
	}
	return out;
}

/** Mint, the colour a wrong formula shows on most. */
const PROBE = [44, 229, 160];

/**
 * Whether this browser's encoder changes the colours: Firefox computes them by BT.601 and labels the file
 * BT.709, which turns mint dark. One plain picture goes through the encoder and back to find out.
 */
async function shiftsColours(config: VideoEncoderConfig): Promise<boolean> {
	if (typeof VideoDecoder === "undefined") return false;
	const canvas = document.createElement("canvas");
	canvas.width = config.width;
	canvas.height = config.height;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return false;
	const off = () => {
		const seen = ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
		return PROBE.some((c, i) => Math.abs(seen[i] - c) > 6);
	};
	ctx.fillStyle = `rgb(${PROBE.join()})`;
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	// Some privacy settings hand out made-up pixels: then nothing can be told, or computed, from them.
	if (off()) return false;
	let failed = false;
	const error = () => {
		failed = true;
	};
	const decoder = new VideoDecoder({
		output: (frame) => {
			ctx.drawImage(frame, 0, 0);
			frame.close();
		},
		error,
	});
	const encoder = new VideoEncoder({
		output: (chunk, meta) => {
			if (meta?.decoderConfig) decoder.configure(meta.decoderConfig);
			decoder.decode(chunk);
		},
		error,
	});
	try {
		encoder.configure(config);
		const frame = new VideoFrame(canvas, { timestamp: 0 });
		encoder.encode(frame, { keyFrame: true });
		frame.close();
		await inTime(encoder.flush());
		await inTime(decoder.flush());
		return !failed && off();
	} catch {
		return false;
	} finally {
		for (const coder of [encoder, decoder]) if (coder.state !== "closed") coder.close();
	}
}

interface Job {
	/** A full H.264 codec string this browser can encode. */
	codec: string;
	bitrate: number;
	fps: number;
	frames: number;
	/** Draws one frame on the canvas. */
	paint: (i: number) => void;
	/** Aborting throws its reason. */
	signal: AbortSignal;
}

export async function encodeMp4(canvas: HTMLCanvasElement, job: Job): Promise<Blob> {
	const { fps, frames, paint, signal } = job;
	const quality = new Quality({ bitrate: job.bitrate });
	const target = new BufferTarget();
	// The index at the start of the file, so it plays while it is still being loaded.
	const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
	const source = new VideoSampleSource({ codec: "avc", fullCodecString: job.codec, quality });
	const { width, height } = canvas;
	const own = (await shiftsColours({ codec: job.codec, width, height, bitrate: job.bitrate, framerate: fps }))
		? canvas.getContext("2d")
		: null;
	signal.throwIfAborted();
	const sample = (i: number) => {
		const time = { timestamp: i / fps, duration: 1 / fps };
		if (!own) return new VideoSample(canvas, time);
		const planes = toI420(own.getImageData(0, 0, width, height).data, width, height);
		return new VideoSample(planes, {
			...time,
			format: "I420",
			codedWidth: width,
			codedHeight: height,
			colorSpace: BT709,
		});
	};
	output.addVideoTrack(source, { frameRate: fps });
	try {
		await output.start();
		let rested = performance.now();
		for (let i = 0; i < frames; i++) {
			paint(i);
			const next = sample(i);
			await inTime(source.add(next)).finally(() => next.close());
			// Let the page answer clicks (Cancel) in between. A tab in the background has nobody to answer.
			if (performance.now() - rested > 40 && document.visibilityState !== "hidden") {
				await new Promise((next) => setTimeout(next));
				rested = performance.now();
			}
			signal.throwIfAborted();
		}
		await inTime(output.finalize());
		signal.throwIfAborted();
		if (!target.buffer?.byteLength) throw new Error("empty video");
		return new Blob([target.buffer], { type: "video/mp4" });
	} catch (err) {
		void output.cancel().catch(() => {});
		throw err;
	}
}
