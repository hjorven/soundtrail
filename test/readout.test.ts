import assert from "node:assert/strict";
import { test } from "node:test";
import { cutsBetween, slotAt, stepTo } from "../src/web/ui/components/readout-core";
import { freshStrike, pitch, pluckedString } from "../src/web/ui/sound";

test("every point on a chart belongs to the nearest mark", () => {
	// Three bars of 10 px with gaps of 4 px.
	const cuts = cutsBetween([
		[0, 10],
		[14, 24],
		[28, 38],
	]);
	assert.deepEqual(cuts, [12, 26]);
	assert.deepEqual(
		[-5, 0, 11, 13, 25, 27, 99].map((x) => slotAt(x, cuts, null)),
		[0, 0, 0, 1, 1, 2, 2],
	);
	assert.equal(slotAt(50, [], null), 0);
});

test("a hand trembling on a border stays with the mark it was on", () => {
	const cuts = [12, 26];
	assert.deepEqual(
		[11, 13, 11, 14, 10].map((x) => slotAt(x, cuts, 0)),
		[0, 0, 0, 0, 0],
	);
	assert.deepEqual(
		[13, 11, 10].map((x) => slotAt(x, cuts, 1)),
		[1, 1, 1],
	);
	// Clearly past it, or further away than the neighbour: the new mark.
	assert.equal(slotAt(15, cuts, 0), 1);
	assert.equal(slotAt(9, cuts, 1), 0);
	assert.equal(slotAt(27, cuts, 0), 2);
});

test("arrow keys walk the marks and stop at both ends", () => {
	assert.equal(stepTo("ArrowRight", 3, 24), 4);
	assert.equal(stepTo("ArrowDown", 3, 24), 4);
	assert.equal(stepTo("ArrowLeft", 0, 24), 0);
	assert.equal(stepTo("ArrowRight", 23, 24), 23);
	assert.equal(stepTo("Home", 9, 24), 0);
	assert.equal(stepTo("End", 9, 24), 23);
	assert.equal(stepTo("Enter", 9, 24), null);
	// Calendar: a week sideways, a day up and down.
	assert.equal(stepTo("ArrowRight", 10, 182, 7), 17);
	assert.equal(stepTo("ArrowLeft", 3, 182, 7), 3);
	assert.equal(stepTo("ArrowUp", 10, 182, 7), 9);
});

/** Pitch by autocorrelation around the expected period, to a fraction of a sample. */
function measure(samples: Float32Array, rate: number, near: number): number {
	const from = Math.floor(rate * 0.05);
	const length = Math.floor(rate * 0.3);
	const match = (lag: number) => {
		let sum = 0;
		for (let i = from; i < from + length; i++) sum += samples[i] * samples[i + lag];
		return sum;
	};
	// Many periods at once make the reading finer.
	const rounds = 20;
	const mid = Math.round((rate / near) * rounds);
	let best = mid;
	const reach = Math.floor(rate / near / 2);
	for (let lag = mid - reach; lag <= mid + reach; lag++) if (match(lag) > match(best)) best = lag;
	const [a, b, c] = [match(best - 1), match(best), match(best + 1)];
	return (rate * rounds) / (best + (a - c) / (2 * (a - 2 * b + c)));
}

test("notes are on pitch within 5 cents, equally loud, and end in silence", () => {
	// A3 to A5 in equal temperament, from a table of note frequencies.
	const table = [220, 246.94, 277.18, 329.63, 369.99, 440, 493.88, 554.37, 659.26, 739.99, 880];
	for (const rate of [44100, 48000]) {
		table.forEach((want, i) => {
			const freq = pitch(i / 10);
			const { samples, speed } = pluckedString(rate, freq);
			const cents = 1200 * Math.log2((measure(samples, rate, freq / speed) * speed) / want);
			assert.ok(Math.abs(cents) < 5, `${want} Hz at ${rate}: ${cents.toFixed(1)} cents off`);
			const head = samples.slice(0, rate * 0.2);
			const level = Math.sqrt(head.reduce((a, v) => a + v * v, 0) / head.length);
			assert.ok(Math.abs(level - 0.17) < 0.002, `${want} Hz: level ${level}`);
			assert.ok(
				samples.every((v) => Math.abs(v) <= 1.5),
				`${want} Hz: too loud a peak`,
			);
			assert.equal(Math.abs(samples[samples.length - 1]), 0);
		});
	}
});

test("a bar rests before it sounds again, other bars don't wait for it", () => {
	assert.ok(freshStrike("a", 0));
	assert.ok(freshStrike("b", 10));
	assert.ok(!freshStrike("a", 100));
	// Still coming back: the rest starts over.
	assert.ok(!freshStrike("a", 200));
	assert.ok(freshStrike("a", 330));
});
