/** Last.fm and ListenBrainz against made-up accounts; expected numbers are counted from the made-up plays. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { HttpError } from "../src/shared/net/http";
import { lastFmProvider } from "../src/shared/providers/lastfm/lastfm-provider";
import { listenBrainzProvider } from "../src/shared/providers/listenbrainz/listenbrainz-provider";
import { type PeriodId, periodWindow, yearWindow } from "../src/shared/providers/periods";
import { at } from "./helpers";

const NOW = at(2026, 12, 22, 13);
const ARTISTS = ["Nova", "Kite", "Low", "Ode", "Mira"];
const artistOf = (s: number) => ARTISTS[Math.floor(s / 60) % 5];
/** Seconds of the plays, newest first: one every `everyMin` minutes back to `from`. */
const plays = (everyMin: number, from: number, to = NOW - 60_000) => {
	const out: number[] = [];
	for (let ms = to; ms >= from; ms -= everyMin * 60_000) out.push(Math.floor(ms / 1000));
	return out;
};
const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (s: number) => {
	const d = new Date(s * 1000);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const tallyOf = (list: number[], key: (s: number) => string) => {
	const by: Record<string, number> = {};
	for (const s of list) by[key(s)] = (by[key(s)] ?? 0) + 1;
	return by;
};

let urls: URL[] = [];
let answer: (u: URL) => { status?: number; body?: unknown };
const json = (body: unknown, status = 200) => ({ body, status });
const realFetch = globalThis.fetch;
beforeEach(() => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	urls = [];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		urls.push(u);
		await new Promise((r) => setImmediate(r));
		const { status = 200, body } = answer(u);
		return new Response(status === 204 ? null : JSON.stringify(body), { status });
	}) as typeof fetch;
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
});
const noRepeats = () => {
	const all = urls.map(String);
	assert.equal(new Set(all).size, all.length, "a page was loaded twice");
};
const args = (id: PeriodId, limit = 5) => ({ window: periodWindow(id, NOW), rank: "streams" as const, limit });

/** Every test gets its own account, so nothing is left in memory from the one before. */
let accounts = 0;
const lastFm = (list: number[]) => {
	const username = `user${++accounts}`;
	localStorage.setItem("listening-stats:lastfm-provider", JSON.stringify({ username, apiKey: "a".repeat(32) }));
	answer = (u) => {
		const q = (k: string) => Number(u.searchParams.get(k));
		const hit = list.filter((s) => s >= q("from") && s < q("to"));
		const page = q("page") || 1;
		return json({
			recenttracks: {
				track: hit
					.slice((page - 1) * q("limit"), page * q("limit"))
					.map((s) => ({ name: "S", artist: {}, date: { uts: `${s}` } })),
				"@attr": { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / q("limit"))}` },
			},
		});
	};
};
/** Statistics are not computed (204) unless `stats` answers. */
const listenBrainz = (list: number[]) => {
	const username = `user${++accounts}`;
	localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username }));
	answer = (u) => {
		if (u.pathname.includes("/stats/")) return { status: 204 };
		if (u.pathname.endsWith("/listen-count")) return json({ payload: { count: list.length } });
		const max = Number(u.searchParams.get("max_ts") ?? Number.POSITIVE_INFINITY);
		const hit = list.filter((s) => s < max).slice(0, Number(u.searchParams.get("count")));
		const listens = hit.map((s) => ({
			listened_at: s,
			track_metadata: { track_name: `T${s % 3}`, artist_name: artistOf(s), release_name: "A" },
		}));
		return json({ payload: { count: hit.length, listens, oldest_listen_ts: list.at(-1) ?? 0 } });
	};
};

test("Last.fm: 60,000 plays a year give right months, and days are right or unknown", async () => {
	const list = plays(8.5, at(2026, 1, 1));
	assert.ok(list.length > 59_000);
	lastFm(list);
	const [months, days, hourly] = await Promise.all([
		lastFmProvider.monthly?.({ window: periodWindow("this-year", NOW) }),
		lastFmProvider.daily?.({ days: 182 }),
		lastFmProvider.hourly?.(args("this-year")),
	]);
	const byMonth = tallyOf(list, (s) => dayOf(s).slice(0, 7));
	assert.deepEqual(Object.fromEntries((months ?? []).map((m) => [m.month, m.count])), byMonth);
	const byDay = tallyOf(list, dayOf);
	const known = (days ?? []).filter((d) => !d.unknown);
	assert.ok(known.length > 10 && known.length < 182);
	for (const d of known) assert.equal(d.count, byDay[d.date] ?? 0, d.date);
	assert.equal(days?.at(-1)?.date, "2026-12-22");
	assert.equal(hourly?.partial, true);
	assert.equal(hourly?.coverage?.plays, 3000);
	assert.equal(hourly?.coverage?.total, list.length);
	noRepeats();
});

test("Last.fm: a small account is complete, every day, for a past year too", async () => {
	const list = plays(400, at(2025, 1, 1));
	lastFm(list);
	const year = yearWindow(2025, NOW);
	const [days, hourly, recent] = await Promise.all([
		lastFmProvider.daily?.({ days: 365, end: year.end }),
		lastFmProvider.hourly?.({ ...args("this-year"), window: year }),
		lastFmProvider.daily?.({ days: 30 }),
	]);
	const byDay = tallyOf(list, dayOf);
	assert.equal(days?.[0].date, "2025-01-01");
	assert.equal(days?.at(-1)?.date, "2025-12-31");
	for (const d of [...(days ?? []), ...(recent ?? [])]) assert.equal(d.unknown ? -1 : d.count, byDay[d.date] ?? 0);
	assert.equal(
		hourly?.counts.reduce((a, b) => a + b, 0),
		list.filter((s) => dayOf(s).startsWith("2025")).length,
	);
	noRepeats();
});

test("Last.fm: private, broken and missing answers are errors with the right words", async () => {
	const fails = async (status: number, body: unknown) => {
		lastFm([]);
		answer = () => ({ status, body });
		const err = await lastFmProvider.monthly?.({ window: periodWindow("today", NOW) }).catch((e) => e);
		assert.ok(err instanceof HttpError);
		return err;
	};
	const secret = { error: 17, message: "Login: User required to be logged in" };
	assert.equal((await fails(403, secret)).kind, "private");
	assert.equal((await fails(200, secret)).kind, "private");
	assert.equal((await fails(403, { error: 10 })).kind, "auth");
	assert.equal((await fails(403, { error: 33 })).kind, "auth");
	assert.equal((await fails(404, { error: 6 })).kind, "not-found");
	for (const e of [await fails(200, { error: 11 }), await fails(500, "oops")]) {
		assert.equal(e.kind, "server");
		assert.doesNotMatch(e.message, /\d|audioscrobbler/);
	}
	// The breaker opens after three outages in a row; a good answer closes it again.
	lastFm([]);
	mock.timers.setTime(NOW + 120_000);
	await lastFmProvider.monthly?.({ window: periodWindow("today", NOW) });
	assert.equal((await fails(200, { recenttracks: {} })).kind, "bad-response");
});

test("ListenBrainz: not counted yet and too many plays is said, never a partial number", async () => {
	const list = plays(20, at(2026, 1, 5));
	assert.ok(list.length > 25_000);
	listenBrainz(list);
	for (const id of ["all-time", "this-year"] as const) {
		await assert.rejects(async () => listenBrainzProvider.topArtists?.(args(id)));
		await assert.rejects(async () => listenBrainzProvider.topTracks?.(args(id)));
		await assert.rejects(async () => listenBrainzProvider.topAlbums?.(args(id)));
	}
	await assert.rejects(async () => listenBrainzProvider.summary?.(args("this-year")));
	const all = await listenBrainzProvider.summary?.(args("all-time"));
	assert.equal(all?.plays, list.length);
	assert.equal(all?.uniqueArtists, undefined);
	assert.equal(all?.activeDays, undefined);
	const hourly = await listenBrainzProvider.hourly?.(args("all-time"));
	assert.deepEqual([hourly?.partial, hourly?.coverage?.plays, hourly?.coverage?.total], [true, 10_000, list.length]);
	assert.ok(urls.filter((u) => u.searchParams.has("max_ts")).length <= 10);
	const months = await listenBrainzProvider.monthly?.({ window: periodWindow("this-year", NOW) });
	const byMonth = tallyOf(list, (s) => dayOf(s).slice(0, 7));
	for (const m of months ?? []) if (!m.unknown) assert.equal(m.count, byMonth[m.month]);
	assert.deepEqual([months?.[0].unknown, months?.at(-1)?.unknown], [true, undefined]);
});

test("ListenBrainz: up to 10,000 plays are counted right, all widgets sharing one walk", async () => {
	const list = plays(61, at(2026, 1, 5));
	listenBrainz(list);
	const [sum, top, days] = await Promise.all([
		listenBrainzProvider.summary?.(args("this-year")),
		listenBrainzProvider.topArtists?.(args("this-year")),
		listenBrainzProvider.daily?.({ days: 182 }),
		listenBrainzProvider.hourly?.(args("this-year")),
		listenBrainzProvider.topTracks?.(args("last-month")),
	]);
	assert.equal(sum?.plays, list.length);
	assert.equal(sum?.activeDays, Object.keys(tallyOf(list, dayOf)).length);
	const byArtist = tallyOf(list, artistOf);
	assert.deepEqual(Object.fromEntries((top ?? []).map((a) => [a.name, a.count])), byArtist);
	const byDay = tallyOf(list, dayOf);
	for (const d of days ?? []) assert.equal(d.unknown ? -1 : d.count, byDay[d.date] ?? 0);
	noRepeats();
});

test("ListenBrainz: one past day is one small request, and a refresh asks for nothing old", async () => {
	const list = plays(30, at(2024, 1, 1));
	listenBrainz(list);
	const day = { id: "today" as const, start: at(2025, 12, 22), end: at(2025, 12, 23) };
	const ask = async () => {
		const top = await listenBrainzProvider.topTracks?.({ ...args("today"), window: day });
		return (top ?? []).reduce((n, x) => n + (x.count ?? 0), 0);
	};
	assert.equal(await ask(), list.filter((s) => dayOf(s) === "2025-12-22").length);
	assert.deepEqual(
		urls.map((u) => u.searchParams.get("count")),
		["100"],
	);
	mock.timers.setTime(NOW + 300_000);
	await ask();
	assert.equal(urls.length, 1);
});

test("ListenBrainz: a refresh adds the new plays without loading the old ones again", async () => {
	const list = plays(60, at(2026, 6, 1));
	listenBrainz(list);
	await listenBrainzProvider.daily?.({ days: 100 });
	const before = urls.length;
	const later = NOW + 300_000;
	mock.timers.setTime(later);
	list.unshift(Math.floor(later / 1000) - 100);
	const days = await listenBrainzProvider.daily?.({ days: 100 });
	assert.equal(days?.at(-1)?.count, tallyOf(list, dayOf)["2026-12-22"]);
	assert.equal(days?.[50].count, 24);
	assert.equal(urls.length, before + 1);
	assert.equal(urls.at(-1)?.searchParams.get("count"), "100");
});
