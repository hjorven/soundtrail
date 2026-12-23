import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { oldestScrobble } from "../src/shared/providers/lastfm/client";
import { lastFmProvider } from "../src/shared/providers/lastfm/lastfm-provider";
import { dateKey, periodWindow } from "../src/shared/providers/periods";
import type { DayCount } from "../src/shared/providers/types";
import { countedFrom, firstMonth, leadsAlone, yearDays, yearHour } from "../src/web/ui/year-core";
import { at } from "./helpers";

/** 2026 from 1 January to 22 December; `plays` a day, undefined where the day couldn't be loaded. */
const year = (plays: (date: string) => number | undefined): DayCount[] =>
	Array.from({ length: 356 }, (_, i) => {
		const date = dateKey(at(2026, 1, 1 + i));
		const count = plays(date);
		return { date, count: count ?? 0, durationMs: 0, ...(count === undefined && { unknown: true }) };
	});

test("your hours: roughly known hours have no share", () => {
	const counts = Array(24).fill(10);
	counts[21] = 60;
	// 60 of 290 plays: 20.7 %.
	assert.deepEqual(yearHour({ counts, durationMs: [] }), { peak: 21, percent: 21 });
	assert.deepEqual(yearHour({ counts, durationMs: [], approx: true }), { peak: 21 });
	assert.deepEqual(yearHour({ counts: Array(24).fill(10), durationMs: [] }), { peak: -1 });
});

test("your trail: the oldest loaded day is not where the data begins", () => {
	// Account made on 1 October, older plays added, and only the days from 15 September on loaded.
	const loaded = year((d) => (d < "2026-09-15" ? undefined : 30));
	const got = yearDays(loaded, 2026, undefined, at(2026, 10, 1));
	assert.equal(got.from, undefined);
	assert.equal(got.complete, false);
	// Everything loaded: the same plays do say when they begin.
	const all = year((d) => (d < "2026-09-15" ? 0 : 30));
	assert.equal(yearDays(all, 2026, undefined, at(2026, 10, 1)).from, "2026-09-15");
	// Known from the source itself, although the days around it weren't loaded.
	assert.equal(yearDays(loaded, 2026, undefined, at(2026, 7, 5)).from, "2026-07-05");
});

test("your trail: no beginning is named that the months contradict", () => {
	const months = [930, 840, 930, 900, 930, 900, 930, 930, 900, 930, 900, 670];
	assert.equal(countedFrom(months, "2026-09-15"), undefined);
	assert.equal(countedFrom([0, 0, 0, 0, 0, 0, 0, 0, 480, 930, 900, 670], "2026-09-15"), "2026-09-15");
	assert.equal(countedFrom(months, undefined), undefined);
});

test("your trail: without a known beginning, months before the first play stay open", () => {
	const months = [0, 0, 0, 0, 0, 0, 216, 248, 240, 248, 240, 176];
	assert.equal(firstMonth(months, undefined, false), 6);
	assert.equal(firstMonth(months, undefined), 0);
	// Not loaded is not the same as not in the data.
	assert.equal(firstMonth([0, undefined, 5], undefined, false), 1);
	assert.equal(firstMonth(Array(12).fill(0), undefined, false), 0);
});

test("your year: the first of a list is marked only when it stands alone", () => {
	assert.equal(leadsAlone([24, 24, 3]), false);
	assert.equal(leadsAlone([25, 24, 24]), true);
	assert.equal(leadsAlone([1]), true);
	// Ranks without numbers.
	assert.equal(leadsAlone([undefined, undefined]), true);
});

/* ---------------- Last.fm: where an account's plays begin ---------------- */

const NOW = at(2026, 12, 22, 12);
const REGISTERED = at(2026, 10, 1) / 1000;
const realFetch = globalThis.fetch;
let accounts = 0;
let asked: URLSearchParams[] = [];
/** Scrobbles in seconds, newest first, as Last.fm pages them. */
function account(list: number[], fails = false): void {
	localStorage.setItem(
		"listening-stats:lastfm-provider",
		JSON.stringify({ username: `first${++accounts}`, apiKey: "b".repeat(32) }),
	);
	asked = [];
	globalThis.fetch = (async (url: string) => {
		const q = new URL(url).searchParams;
		const n = (k: string) => Number(q.get(k));
		if (q.get("method") === "user.getinfo")
			return Response.json({ user: { artist_count: "3", registered: { unixtime: `${REGISTERED}` } } });
		asked.push(q);
		if (fails && n("page") > 0) return Response.json({ error: 6 });
		const hit = list.filter((s) => s >= n("from") && s <= n("to"));
		const page = n("page") || 1;
		return Response.json({
			recenttracks: {
				track: hit
					.slice((page - 1) * n("limit"), page * n("limit"))
					.map((s) => ({ name: "S", artist: {}, date: { uts: `${s}` } })),
				"@attr": { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / n("limit"))}` },
			},
		});
	}) as typeof fetch;
}
beforeEach(() => mock.timers.enable({ apis: ["Date"], now: NOW }));
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});
const allTime = () => lastFmProvider.summary?.({ window: periodWindow("all-time"), rank: "streams", limit: 5 });

test("Last.fm: the data begins with the oldest scrobble, not with the account", async () => {
	const first = at(2024, 2, 10, 8) / 1000;
	// 1,001 plays: the last of the six pages holds only the oldest one.
	const list = Array.from({ length: 1001 }, (_, i) => first + (1000 - i) * 80_000);
	account(list);
	assert.equal((await allTime())?.firstPlayAt, first * 1000);
	const before = asked.length;
	await allTime();
	// The refresh every few minutes asks for the total only.
	assert.ok(asked.length - before <= 1);

	// A broken date from 1970 is no first year.
	account([...list, 0, 1]);
	assert.equal((await allTime())?.firstPlayAt, first * 1000);
});

test("Last.fm: without the oldest scrobble the day the account was made stands in", async () => {
	account([], false);
	assert.equal((await allTime())?.firstPlayAt, REGISTERED * 1000);
	account([NOW / 1000 - 60], true);
	const s = await allTime();
	assert.equal(s?.firstPlayAt, REGISTERED * 1000);
	assert.equal(s?.plays, 1);
});

test("Last.fm: a broken date or a song that is playing now is not the oldest scrobble", async () => {
	const first = at(2024, 2, 10, 8) / 1000;
	// Sent although only plays from 2002 on were asked for.
	const track = [{ "@attr": { nowplaying: "true" } }, { date: { uts: `${first}` } }, { date: { uts: "60" } }];
	globalThis.fetch = (async () =>
		Response.json({ recenttracks: { track, "@attr": { total: "2" } } })) as unknown as typeof fetch;
	assert.equal(await oldestScrobble({ username: `first${++accounts}`, apiKey: "b".repeat(32) }), first * 1000);
});

test("Last.fm: when asking for the oldest scrobble fails, the next page asks again", async () => {
	const first = at(2024, 2, 10, 8) / 1000;
	account([NOW / 1000 - 60, first]);
	const cfg = { username: `first${accounts}`, apiKey: "b".repeat(32) };
	const works = globalThis.fetch;
	globalThis.fetch = (async () => new Response("", { status: 502 })) as typeof fetch;
	await assert.rejects(oldestScrobble(cfg));
	globalThis.fetch = works;
	assert.equal(await oldestScrobble(cfg), first * 1000);
});
