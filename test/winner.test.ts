import assert from "node:assert/strict";
import { test } from "node:test";
import { soleWinner } from "../src/web/ui/winner";

test("a chart names a winner only when there is exactly one, from enough plays", () => {
	assert.equal(soleWinner([1, 7, 3]), 1);
	assert.equal(soleWinner([0, 0, 5]), 2);
	// A tie, also between the first and the last.
	assert.equal(soleWinner([9, 2, 9]), -1);
	assert.equal(soleWinner([1, 1, 1, 1, 1]), -1);
	// One play, or four in the same hour.
	assert.equal(soleWinner([0, 1, 0]), -1);
	assert.equal(soleWinner([0, 4, 0]), -1);
	assert.equal(soleWinner([0, 0]), -1);
	assert.equal(soleWinner([]), -1);
});
