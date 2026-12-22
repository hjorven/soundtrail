import assert from "node:assert/strict";
import { test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { itemKey } from "../src/web/ui/data";
import { type MoveFilter, moveFilters, moveOf, passes, type Ranks } from "../src/web/ui/views/shared";
import { entry, file } from "./helpers";

const DAY = 86_400_000;

test("New and Moved up leave the right songs, each with the rank it has in the whole list", async () => {
	await clearPlayEvents();
	const start = new Date(2024, 4, 10).getTime();
	const plays = (from: number, counts: Record<string, number>) =>
		Object.entries(counts).flatMap(([song, n], s) =>
			Array.from({ length: n }, (_, i) => entry(from + s * 3 * 3_600_000 + i * 300_000, song, "Edda")),
		);
	await importFile(
		file("a.json", [
			// Before: Ast 1, Birke 2, Dorn 3, Esche 4.
			...plays(start - 5 * DAY, { Ast: 20, Birke: 15, Dorn: 10, Esche: 5 }),
			// Now: Celle 1 (new), Dorn 2 (up from 3), Ast 3 (down), Esche 4 (same), Farn 5 (new).
			...plays(start + DAY, { Celle: 18, Dorn: 14, Ast: 9, Esche: 6, Farn: 2 }),
		]),
	);
	assert.ok(localProvider.topTracks);
	const list = (from: number, to: number) =>
		localProvider.topTracks?.({
			window: { id: "custom", start: from, end: to } as never,
			rank: "streams",
			limit: 50,
		}) ?? Promise.resolve([]);
	const before: Ranks = new Map((await list(start - 7 * DAY, start)).map((x) => [itemKey(x), x.rank]));
	const now = await list(start, start + 7 * DAY);
	const left = (filter: MoveFilter) =>
		now.filter((x) => passes(filter, moveOf(before, itemKey(x), x.rank))).map((x) => `${x.rank} ${x.name}`);
	assert.deepEqual(left("all"), ["1 Celle", "2 Dorn", "3 Ast", "4 Esche", "5 Farn"]);
	assert.deepEqual(left("new"), ["1 Celle", "5 Farn"]);
	assert.deepEqual(left("up"), ["2 Dorn"]);
});

test("only filters the comparison can answer are offered", () => {
	assert.deepEqual(moveFilters(null), [], "nothing before");
	assert.deepEqual(moveFilters(undefined), ["all", "new", "up"], "on its way");
	const ranks: Ranks = new Map([["a", 1]]);
	assert.deepEqual(moveFilters(ranks), ["all", "new", "up"]);
	// The service cut the list before: a missing song may just have ranked lower.
	ranks.full = true;
	assert.deepEqual(moveFilters(ranks), ["all", "up"]);
	assert.equal(passes("new", moveOf(ranks, "b", 1)), false);
});
