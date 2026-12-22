import assert from "node:assert/strict";
import { test } from "node:test";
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
