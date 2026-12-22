/**
 * Writes an MP4 (H.264) from single frames with the browser's own encoder (WebCodecs).
 * A file of its own (build.mjs): it is only fetched for the first video.
 * The container is written by Mediabunny (MPL-2.0, https://github.com/Vanilagy/mediabunny).
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality } from "mediabunny";

/** An encoder that takes longer than this for one step has stopped working. */
const STALLED_MS = 15_000;

function inTime<T>(work: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const stalled = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error("encoder stalled")), STALLED_MS);
	});
	return Promise.race([work, stalled]).finally(() => clearTimeout(timer));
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
	const source = new CanvasSource(canvas, { codec: "avc", fullCodecString: job.codec, quality });
	output.addVideoTrack(source, { frameRate: fps });
	try {
		await output.start();
		let rested = performance.now();
		for (let i = 0; i < frames; i++) {
			paint(i);
			await inTime(source.add(i / fps, 1 / fps));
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
