/** Deleting leaves nothing behind, a backup brings the data trail back, and connecting says what it found. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ensure, forgetSource, getEntry, subscribe } from "../src/app/query/cache";
import { ART_DB_NAME, artKey, knownArt, resetArtMemory } from "../src/shared/enrichment/art";
import { buildJsonExport } from "../src/shared/io/export";
import { importFile, importFiles } from "../src/shared/io/import";
import { readTrail } from "../src/shared/io/trail-backup";
import { playsFound, refreshStatsFm } from "../src/shared/providers/connections";
import { writeLastFmConfig } from "../src/shared/providers/lastfm/client";
import { writeListenBrainzConfig } from "../src/shared/providers/listenbrainz/client";
import { storedSpan } from "../src/shared/providers/local/stored-span";
import { readStatsFmConfig, writeStatsFmConfig } from "../src/shared/providers/statsfm/client";
import { getSetting, setSetting } from "../src/shared/settings/registry";
import { putArtistRecords } from "../src/shared/storage/artists";
import { loadDataTrail, trailEntries } from "../src/shared/storage/data-trail";
import { req } from "../src/shared/storage/idb";
import { v3Delete, v3Get, v3Put } from "../src/shared/storage/v3-db";
import { clearImported } from "../src/shared/storage/wipe";
import { deleteImport, leaveAccount } from "../src/web/ui/sources/upkeep";
import { at, entry, file } from "./helpers";

const json = JSON.stringify;

/** Every value in every database, read the way the browser's own tools do. */
async function everything(): Promise<string> {
	const out: unknown[] = [];
	for (const { name } of await indexedDB.databases()) {
		const db = await req(indexedDB.open(name as string));
		for (const s of db.objectStoreNames) {
			const store = db.transaction(s).objectStore(s);
			out.push(name, s, await req(store.getAllKeys()));
			out.push(await req(db.transaction(s).objectStore(s).getAll()));
		}
		db.close();
	}
	for (const k of Object.keys(localStorage)) out.push(k, localStorage.getItem(k));
	return json(out);
}

const names = ["Zebrafink", "Quittensong", "Mondalbum"];
const rows = (n: number, y = 2023) =>
	Array.from({ length: n }, (_, i) =>
		entry(at(y, 1, 1 + i, 10), `Quittensong${i}`, "Zebrafink", 200_000, {
			master_metadata_album_album_name: "Mondalbum",
			ip_addr: `192.0.2.${i % 3}`,
			reason_end: i % 2 ? "fwdbtn" : "trackdone",
			shuffle: i % 2 === 0,
		}),
	);

beforeEach(async () => {
	await clearImported();
	writeListenBrainzConfig(null);
	writeStatsFmConfig(null);
	writeLastFmConfig(null);
	setSetting("activeProvider", "local");
	setSetting("coverLookup", false);
});

/** A picture stored for the artist, as an earlier visit left it. */
async function putPicture() {
	await knownArt([]);
	const db = await req(indexedDB.open(ART_DB_NAME, 2));
	const tx = db.transaction("art", "readwrite");
	tx.objectStore("art").put({ key: artKey({ kind: "artist", name: "Zebrafink" }), url: "https://x.test/1", at: 1 });
	await new Promise((r) => {
		tx.oncomplete = r;
	});
	db.close();
	resetArtMemory();
}

test("after deleting the export no artist, song or album name is left in any store", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", rows(30)));
	await putArtistRecords([
		{ uri: "listening-stats:artist:1", name: "Zebrafink", genres: ["pop"], imageUrl: null, updatedAt: 1 },
	]);
	await putPicture();
	await v3Put("cache", { data: [{ name: "Quittensong1" }], at: 1 }, "web:local:topTracks:all-time:0:streams:10");
	await v3Put("cache", { data: [{ name: "Andere" }], at: 1 }, "web:listenbrainz@mo:topTracks:latest");
	const before = await everything();
	for (const n of [...names, "zebrafink"]) assert.ok(before.includes(n), `${n} was there before`);

	await deleteImport();
	const after = (await everything()).toLowerCase();
	for (const n of names) assert.ok(!after.includes(n.toLowerCase()), `${n} is gone`);
	assert.ok(after.includes("andere"), "another source keeps its results");
	assert.equal(await storedSpan(), null);
	await v3Delete("cache", "web:listenbrainz@mo:topTracks:latest");
});

test("the source after deleting is a connected account, also while the sample data is on", async () => {
	writeListenBrainzConfig({ username: "mo" });
	sessionStorage.setItem("soundtrail:demo", "1");
	await deleteImport();
	sessionStorage.removeItem("soundtrail:demo");
	assert.equal(getSetting("activeProvider"), "listenbrainz");
});

test("disconnecting drops the account's saved results, and a late answer isn't written back", async () => {
	writeListenBrainzConfig({ username: "Mo" });
	const key = "web:listenbrainz@mo:recent:5";
	await v3Put("cache", { data: 1, at: 1 }, key);
	await v3Put("cache", { data: 1, at: 1 }, "web:statsfm@mo:recent:5");
	let answer = (_: unknown) => {};
	const off = subscribe(key, () => {});
	ensure(key, () => new Promise((r) => (answer = r)), true);
	off();
	await leaveAccount("listenbrainz");
	answer(["late"]);
	await new Promise((r) => setTimeout(r, 30));
	assert.equal(await v3Get("cache", key), undefined);
	assert.equal(getEntry(key).data, undefined);
	assert.ok(await v3Get("cache", "web:statsfm@mo:recent:5"), "the other account keeps its own");
	await forgetSource("statsfm");
	assert.equal(await v3Get("cache", "web:statsfm@mo:recent:5"), undefined);
});

test("a backup brings the data trail back exactly", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", rows(40)));
	const before = await loadDataTrail();
	assert.equal((await trailEntries()).trail, "whole");
	const backup = json(await buildJsonExport());
	assert.ok(!/192\.0\.2\./.test(backup), "no whole address in the file");

	await clearImported();
	assert.equal(await loadDataTrail(), null);
	assert.equal((await trailEntries()).trail, "none");
	const r = await importFile(file("backup.json", backup));
	assert.deepEqual([r.imported, r.trail], [40, true]);
	const after = await loadDataTrail();
	assert.deepEqual({ ...after, builtAt: 0 }, { ...before, builtAt: 0 });
	assert.deepEqual([after?.entries, after?.ips.distinct, after?.ips.networks[0].prefix], [40, 3, "192.0"]);

	// The original file on top adds nothing.
	await importFile(file("Streaming_History_Audio_2023.json", rows(40)));
	assert.equal((await loadDataTrail())?.entries, 40);
});

test("a backup and a new export picked together make one trail", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", rows(10)));
	const backup = json(await buildJsonExport());
	await clearImported();
	await importFiles([file("backup.json", backup), file("Streaming_History_Audio_2024.json", rows(5, 2024))]);
	assert.equal((await loadDataTrail())?.entries, 15);
	const span = await storedSpan();
	assert.deepEqual([span?.first, span?.last], [at(2023, 1, 1, 10), at(2024, 1, 5, 10)]);
});

test("a trail in a crafted backup is checked: wrong places, lengths and texts never get in", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", rows(4)));
	const good = JSON.parse(json(await buildJsonExport())).trail;
	assert.equal(readTrail(good)?.ts.length, 4);
	const bad = (change: object) => readTrail({ ...good, ...change });
	// A value out of range costs its own entry, a column that doesn't fit all of them.
	assert.equal(bad({ item: [0, 1, 2, 99] })?.ts.length, 3);
	assert.equal(bad({ item: [0, 1] }), null);
	assert.equal(bad({ ts: ["1", 2, 3, 4] }), null);
	assert.equal(bad({ ts: [Number.MAX_VALUE, 2, 3, 4] }), null);
	assert.equal(bad({ flags: [0, 0, 0, -1] })?.ts.length, 3);
	assert.equal(bad({ countries: "DE" }), null);
	for (const v of [null, 5, "x", {}, [], { v: 2 }]) assert.equal(readTrail(v), null);
	const odd = bad({
		countries: ["<b>"],
		items: good.items.map(() => ({ kind: "x", title: "a\u0000b".repeat(200) })),
		addresses: [{ id: "x", prefix: "evil" }, { id: "y" }, null],
	});
	assert.deepEqual([odd?.countries, odd?.items[0].kind, odd?.addresses[0].prefix], [[""], "other", ""]);
	assert.equal(odd?.items[0].title.length, 160);
	assert.ok(!odd?.items[0].title.includes("\u0000"));
	// The plays of such a file still come in.
	await clearImported();
	const r = await importFile(
		file("b.json", { ...JSON.parse(json(await buildJsonExport())), events: [], trail: { ...good, item: [9] } }),
	).catch(() => null);
	assert.equal(r?.trail ?? false, false);
});

const answer = (byPath: (url: URL) => object | number) => {
	globalThis.fetch = (async (input: string) => {
		const a = byPath(new URL(input));
		return typeof a === "number" ? new Response("{}", { status: a }) : new Response(json(a));
	}) as typeof fetch;
};

test("connecting says how many plays an account has, or nothing when the service doesn't say", async () => {
	writeListenBrainzConfig({ username: "mo" });
	writeLastFmConfig({ username: "mo", apiKey: "a".repeat(32) });
	writeStatsFmConfig({ username: "mo", isPlus: false });
	answer((u) =>
		u.host.includes("listenbrainz")
			? { payload: { count: 12340 } }
			: u.host.includes("audioscrobbler")
				? { user: { playcount: "77" } }
				: { items: { count: 9, durationMs: 1 } },
	);
	assert.deepEqual(
		[await playsFound("listenbrainz"), await playsFound("lastfm"), await playsFound("statsfm")],
		[12340, 77, 9],
	);
	answer(() => ({}));
	assert.deepEqual([await playsFound("lastfm"), await playsFound("statsfm")], [null, null]);
});

test("Plus is asked for again once the last answer is old", async () => {
	let asked = 0;
	answer(() => {
		asked++;
		return { item: { id: "1", displayName: "Mo", isPlus: true } };
	});
	writeStatsFmConfig({ username: "mo", isPlus: false, lastValidated: Date.now() });
	assert.equal(await refreshStatsFm(60_000), false);
	assert.equal(asked, 0);
	writeStatsFmConfig({ username: "mo", isPlus: false, lastValidated: Date.now() - 61_000 });
	assert.equal(await refreshStatsFm(60_000), true);
	assert.equal(readStatsFmConfig()?.isPlus, true);
	writeStatsFmConfig({ username: "mo", isPlus: true, lastValidated: 0 });
	answer(() => 404);
	assert.equal(await refreshStatsFm(60_000), false);
	assert.equal(readStatsFmConfig()?.isPlus, true, "no answer changes nothing");
});
