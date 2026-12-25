/** A list as text, for a message or a note. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { listText } from "../src/web/ui/copy-core";

test("one line per entry with its own rank, what it is above and the source below", () => {
	const text = listText(
		["Tracks", undefined, "All time"],
		[
			{ rank: 2, name: "A  Song\n", artist: "Band", value: "1\u00a0234 plays" },
			{ rank: 7, name: "Alone", artist: " ", value: null },
		],
		["Source: X", undefined],
	);
	assert.equal(text, "Tracks · All time\n\n2. A Song – Band (1 234 plays)\n7. Alone\n\nSource: X");
});
