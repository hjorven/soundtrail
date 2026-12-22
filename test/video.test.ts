import assert from "node:assert/strict";
import { test } from "node:test";
import { toI420 } from "../src/web/ui/mp4";
import { countdownStarts } from "../src/web/ui/video";

test("video countdown: first place comes last, after a pause, and all fits the five seconds", () => {
	for (let n = 1; n <= 10; n++) {
		const starts = countdownStarts(n);
		assert.equal(starts.length, n);
		assert.deepEqual(
			starts,
			[...starts].sort((a, b) => b - a),
			`${n} places: last place first`,
		);
		if (n > 1) assert.ok(starts[0] - starts[1] >= 900, "second place has landed before first place starts");
		assert.ok(starts[0] + 520 <= 3600);
	}
	assert.deepEqual(countdownStarts(5).map(Math.round), [2600, 1680, 1337, 993, 650]);
});

/** Brightness, blue and red difference by BT.709 in the range video uses, straight from the formula. */
function bt709(r: number, g: number, b: number) {
	const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return [16 + (y * 219) / 255, 128 + ((b - y) / 1.8556) * (224 / 255), 128 + ((r - y) / 1.5748) * (224 / 255)];
}

test("video colours: the card's colours as BT.709, a square of four pixels shares one", () => {
	const colours = [
		[44, 229, 160],
		[232, 97, 60],
		[11, 13, 12],
		[0, 0, 0],
		[255, 255, 255],
		[0, 0, 255],
		[255, 0, 0],
	];
	for (const [r, g, b] of colours) {
		const planes = toI420(new Uint8ClampedArray(Array(8).fill([r, g, b, 255]).flat()), 4, 2);
		assert.equal(planes.length, 12);
		const [y, u, v] = bt709(r, g, b);
		planes.forEach((x, i) => {
			const wanted = i < 8 ? y : i < 10 ? u : v;
			assert.ok(Math.abs(x - wanted) <= 1, `${[r, g, b]} at ${i}: ${x} instead of ${wanted.toFixed(1)}`);
		});
	}
	// Left half white, right half black: two squares, each with its own brightness.
	const row = [255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255];
	assert.deepEqual(
		[...toI420(new Uint8ClampedArray([...row, ...row]), 4, 2).slice(0, 8)],
		[235, 235, 16, 16, 235, 235, 16, 16],
	);
});
