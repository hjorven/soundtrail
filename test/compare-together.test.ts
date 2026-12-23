/** The days a comparison names are those that were counted. All expected dates are worked out by hand. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { periodWindow } from "../src/shared/providers/periods";
import type { Summary } from "../src/shared/providers/types";
import { countedUntil, spanOf } from "../src/web/ui/compare-core";
import { at } from "./helpers";

const NOW = at(2026, 12, 23, 10);

test("the last day is that of the data or of the last count, whichever is earlier", () => {
	const service = { countedAt: Date.UTC(2026, 11, 21, 2) };
	const until = (s: Pick<Summary, "dataUntil" | "service">) =>
		spanOf(periodWindow("all-time", NOW), countedUntil(s)).to;
	assert.equal(until({}), "2026-12-23");
	assert.equal(until({ service }), "2026-12-21");
	assert.equal(until({ dataUntil: at(2026, 12, 20, 12) }), "2026-12-20");
	assert.equal(until({ service, dataUntil: at(2026, 12, 20, 12) }), "2026-12-20");
	assert.equal(until({ service, dataUntil: at(2026, 12, 22, 12) }), "2026-12-21");
	// Counted at midnight UTC: nothing of the new day is in it, wherever you are.
	assert.equal(until({ service: { countedAt: Date.UTC(2026, 11, 21) } }), "2026-12-20");
	assert.equal(until({ service: { countedAt: Date.UTC(2026, 11, 21, 23, 59) } }), "2026-12-21");
	// Counted after the period was over: the period ends when it ends.
	assert.equal(spanOf(periodWindow("last-month", NOW), countedUntil({ service })).to, "2026-11-30");
});

test("ListenBrainz above 10,000 plays: this year and all time end with its statistics", async (t) => {
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: "tester" }));
	t.after(() => localStorage.removeItem("listening-stats:listenbrainz"));
	t.mock.timers.enable({ apis: ["Date"], now: NOW });
	t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		const year = url.searchParams.get("range") === "this_year";
		const base = {
			from_ts: Date.UTC(year ? 2026 : 2002, 0, 1) / 1000,
			to_ts: Date.UTC(2027, 0, 1) / 1000,
			last_updated: Date.UTC(2026, 11, 21, 2) / 1000,
		};
		const answers: Record<string, object> = {
			"listen-count": { count: 12_000 },
			artists: { ...base, artists: [{ artist_name: "Band", listen_count: 12_000 }], total_artist_count: 1 },
			recordings: { ...base, recordings: [], total_recording_count: 1 },
			"listening-activity": {
				...base,
				listening_activity: Array.from({ length: 12 }, (_, m) => ({
					from_ts: Date.UTC(2026, m, 1) / 1000,
					listen_count: 1000,
				})),
			},
			listens: { count: 0, listens: [], oldest_listen_ts: Date.UTC(2020, 0, 1) / 1000 },
		};
		return new Response(JSON.stringify({ payload: answers[url.pathname.split("/").pop() ?? ""] }));
	});
	const spans = [];
	for (const id of ["this-year", "all-time"] as const) {
		const window = periodWindow(id, NOW);
		const summary = await listenBrainzProvider.summary?.({ window, rank: "streams", limit: 10 });
		assert.ok(summary);
		spans.push(spanOf(window, countedUntil(summary)));
	}
	assert.deepEqual(spans, [
		{ period: "this-year", from: "2026-01-01", to: "2026-12-21" },
		{ period: "all-time", to: "2026-12-21" },
	]);
});
