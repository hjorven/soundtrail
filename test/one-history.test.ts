/** The Spotify export with the plays from ListenBrainz, from the copy of the account to what the pages get. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { writeListenBrainzConfig } from "../src/shared/providers/listenbrainz/client";
import { forgetListens, isJoined, joinListens, refreshListens } from "../src/shared/providers/local/listens";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { newestPlayAt } from "../src/shared/providers/local/newest-play";
import { joined, oneHistory } from "../src/shared/providers/local/one-history";
import { historySpan } from "../src/shared/providers/local/stored-span";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { v3Delete, v3Get, v3Put } from "../src/shared/storage/v3-db";
import { clearImported } from "../src/shared/storage/wipe";
import { at, entry, file } from "./helpers";

const MIN = 60_000;
/** A Tuesday; the export ends ten days before. */
const NOW = at(2026, 12, 22, 12, 30);
const EXPORT = [
	entry(at(2026, 12, 10, 9), "One", "Ann"),
	entry(at(2026, 12, 12, 20), "Two", "Bob"),
	entry(at(2026, 12, 12, 20, 10), "One", "Ann"),
	entry(at(2026, 12, 12, 20, 20), "Three", "Ann", 9000),
];

interface Play {
	at: number;
	song: string;
	artist: string;
	names?: string[];
}
let account: Play[];
let asked: URL[];
let down: boolean;
/** Runs while ListenBrainz is being asked. */
let meanwhile: (() => unknown) | undefined;
const realFetch = globalThis.fetch;
beforeEach(async () => {
	mock.timers.enable({ apis: ["Date"], now: NOW });
	await clearImported();
	writeListenBrainzConfig({ username: "tester" });
	asked = [];
	down = false;
	meanwhile = undefined;
	account = [
		{ at: at(2026, 12, 12, 20, 10), song: "One", artist: "Ann" },
		{ at: at(2026, 12, 15, 8), song: "One", artist: "Ann feat. Cy" },
		{ at: at(2026, 12, 19, 8), song: "New", artist: "Dee" },
	];
	globalThis.fetch = (async (url: string) => {
		const u = new URL(url);
		asked.push(u);
		await meanwhile?.();
		if (down) return new Response("{}", { status: 503 });
		const q = u.searchParams;
		const below = Number(q.get("max_ts") ?? Number.POSITIVE_INFINITY);
		const all = [...account].sort((a, b) => b.at - a.at);
		const listens = all
			.filter((p) => p.at / 1000 < below)
			.slice(0, Number(q.get("count")))
			.map((p) => ({
				listened_at: p.at / 1000,
				track_metadata: { track_name: p.song, artist_name: p.artist, additional_info: { artist_names: p.names } },
			}));
		return Response.json({ payload: { listens, oldest_listen_ts: (all.at(-1)?.at ?? 0) / 1000 } });
	}) as typeof fetch;
	await importFile(file("Streaming_History_Audio_2026_0.json", EXPORT) as unknown as File);
});
afterEach(() => {
	mock.timers.reset();
	globalThis.fetch = realFetch;
	writeListenBrainzConfig(null);
});
const join = () => joinListens(() => {}, new AbortController().signal);
const ask = (id: PeriodId, rank: "streams" | "minutes" = "streams") => ({
	window: periodWindow(id, Date.now()),
	rank,
	limit: 50,
});
const summary = (id: PeriodId) =>
	localProvider.summary?.(ask(id)) as Promise<import("../src/shared/providers/types").Summary>;

test("both together count every play once and only in plays", async () => {
	const before = await summary("all-time");
	assert.deepEqual([before.plays, before.durationMs, localProvider.rankByMinutes()], [3, 600_000, true]);
	await join();
	const s = await summary("all-time");
	assert.deepEqual([s.plays, s.uniqueTracks, s.uniqueArtists, s.activeDays], [5, 3, 3, 4]);
	assert.deepEqual([s.durationMs, s.skipRate, localProvider.rankByMinutes()], [undefined, undefined, false]);
	const tracks = await localProvider.topTracks?.(ask("all-time"));
	assert.deepEqual(
		tracks?.map((x) => [x.name, x.artistName, x.count, x.durationMs]),
		[
			["One", "Ann", 3, undefined],
			["New", "Dee", 1, undefined],
			["Two", "Bob", 1, undefined],
		],
	);
	const all = await joined();
	assert.deepEqual([all?.added.length, all?.both, all?.listens], [2, 1, 3]);
	const artist = await localProvider.artistDetail?.({ name: "Ann" });
	assert.deepEqual([artist?.plays, artist?.durationMs, artist?.timeShare], [3, 0, undefined]);
	const recent = await localProvider.recent?.({ limit: 3 });
	assert.deepEqual(
		recent?.map((r) => r.name),
		["New", "One", "One"],
	);

	await forgetListens();
	const after = await summary("all-time");
	assert.deepEqual([after.plays, after.durationMs], [3, 600_000]);
});

test("the rows of both come in order of time, for any span", async () => {
	account.push({ at: at(2026, 12, 11, 8), song: "Between", artist: "Dee" });
	await join();
	const read = async (from: number, to: number) => {
		const out: number[] = [];
		await oneHistory.forEachPlayEventChunk(from, to, (rows) => void out.push(...rows.map((e) => e.startedAt)));
		return out;
	};
	const all = await read(0, Number.MAX_SAFE_INTEGER);
	assert.equal(all.length, 7);
	assert.deepEqual(
		all,
		[...all].sort((a, b) => a - b),
	);
	assert.deepEqual(await read(at(2026, 12, 15), at(2026, 12, 19)), [at(2026, 12, 15, 8)]);
	assert.deepEqual(await read(at(2026, 12, 13), at(2026, 12, 15)), []);
});

test("up to the last look at ListenBrainz a day without a play had no music", async () => {
	assert.equal((await summary("this-month")).dataUntil, EXPORT[3] && at(2026, 12, 12, 20, 20));
	await join();
	const s = await summary("this-month");
	assert.deepEqual([s.dataUntil, s.windowDays, s.lastEntryAt], [undefined, 22, NOW]);
	assert.equal((await localProvider.artistDetail?.({ name: "Bob" }))?.dataUntil, undefined);
	assert.deepEqual(await historySpan(), { first: at(2026, 12, 10, 9), last: NOW, counts: at(2026, 12, 10, 9) });
	assert.equal(await newestPlayAt(), at(2026, 12, 19, 8));
});

test("new plays come in every five minutes, late ones as well; a deleted one goes", async () => {
	await join();
	asked = [];
	account.push({ at: NOW + MIN, song: "Two", artist: "Bob" }, { at: at(2026, 12, 21, 9), song: "Late", artist: "Dee" });
	mock.timers.tick(2 * MIN);
	assert.equal(await refreshListens(), false);
	assert.equal(asked.length, 0);
	mock.timers.tick(4 * MIN);
	assert.equal(await refreshListens(), true);
	assert.equal((await summary("all-time")).plays, 7);
	mock.timers.tick(6 * MIN);
	assert.equal(await refreshListens(), false);
	account = account.filter((p) => p.song !== "Late");
	mock.timers.tick(6 * MIN);
	assert.equal(await refreshListens(), true);
	assert.equal((await summary("all-time")).plays, 6);
	// The next day without a play: the day before is over now.
	mock.timers.tick(24 * 60 * MIN);
	assert.equal(await refreshListens(), true);
});

test("without an answer everything stays as it was, and the first copy is whole or none", async () => {
	down = true;
	await assert.rejects(join());
	assert.equal(isJoined(), false);
	down = false;
	await join();
	down = true;
	mock.timers.tick(48 * 60 * MIN);
	await assert.rejects(refreshListens());
	const s = await summary("this-month");
	assert.deepEqual([s.plays, s.dataUntil], [5, NOW]);
});

test("a song by several artists counts for the first one, also when that name has a comma", async () => {
	account = [
		{ at: at(2026, 12, 15, 8), song: "X", artist: "Drake, 21 Savage", names: ["Drake", "21 Savage"] },
		{ at: at(2026, 12, 15, 9), song: "Y", artist: "Tyler, The Creator, Dee", names: ["Tyler, The Creator", "Dee"] },
	];
	await join();
	const top = await localProvider.topArtists?.(ask("all-time"));
	assert.deepEqual(top?.map((a) => a.name).sort(), ["Ann", "Bob", "Drake", "Tyler, The Creator"]);
});

test("deleted or switched off while the plays are loading, it stays off", async () => {
	meanwhile = clearImported;
	assert.equal(await join(), false);
	assert.deepEqual([isJoined(), await v3Get("meta", "listens")], [false, undefined]);
	// In another tab: here nothing but the empty export tells.
	meanwhile = clearPlayEvents;
	await importFile(file("Streaming_History_Audio_2026_0.json", EXPORT) as unknown as File);
	assert.equal(await join(), false);
	assert.deepEqual([isJoined(), await v3Get("meta", "listens")], [false, undefined]);

	meanwhile = undefined;
	await importFile(file("Streaming_History_Audio_2026_0.json", EXPORT) as unknown as File);
	assert.equal(await join(), true);
	account.push({ at: NOW + MIN, song: "Two", artist: "Bob" });
	mock.timers.tick(6 * MIN);
	meanwhile = forgetListens;
	assert.equal(await refreshListens(), false);
	assert.deepEqual([isJoined(), await v3Get("meta", "listens")], [false, undefined]);
});

test("a copy from before the apps were kept is loaded anew as a whole", async () => {
	await join();
	const old = await v3Get<{ version: number }>("meta", "listens");
	await v3Put("meta", { ...old, version: 1 }, "listens");
	assert.equal((await summary("all-time")).plays, 5);
	account.push({ at: at(2026, 12, 11, 8), song: "Old", artist: "Dee" });
	mock.timers.tick(6 * MIN);
	assert.equal(await refreshListens(), true);
	assert.equal((await v3Get<{ version: number }>("meta", "listens"))?.version, 2);
	assert.equal((await summary("all-time")).plays, 6);
});

test("a long account comes page by page, also with many plays in one second", async () => {
	const t = at(2026, 11, 1);
	account = Array.from({ length: 2500 }, (_, i) => ({ at: t + Math.floor(i / 5) * MIN, song: `S${i}`, artist: "Ed" }));
	const seen: number[] = [];
	await joinListens((n) => seen.push(n), new AbortController().signal);
	assert.equal((await joined())?.listens, 2500);
	assert.equal(seen.at(-1), 2500);
});

test("it ends with the account, with another one, with the import and with a lost copy", async () => {
	await join();
	writeListenBrainzConfig({ username: "someone-else" });
	assert.equal(isJoined(), false);
	assert.equal((await summary("all-time")).plays, 3);
	writeListenBrainzConfig({ username: "tester" });
	assert.equal(isJoined(), true);
	await clearImported();
	assert.equal(isJoined(), false);

	await importFile(file("Streaming_History_Audio_2026_0.json", EXPORT) as unknown as File);
	await join();
	await v3Delete("meta", "listens");
	mock.timers.tick(MIN);
	await importFile(
		file("Streaming_History_Audio_2026_1.json", [entry(at(2026, 12, 13), "Four", "Ann")]) as unknown as File,
	);
	assert.equal((await summary("all-time")).plays, 4);
	assert.equal(isJoined(), false);
});
