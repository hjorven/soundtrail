/** Outages: how often hosts are asked, when the next try is due, and what stays saved. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ensure, getEntry, health, MAX_SAVED, retryFailed, subscribe, tidySaved } from "../src/app/query/cache";
import { getJson, HttpError } from "../src/shared/net/http";
import { getV3Db, v3Get, v3Put } from "../src/shared/storage/v3-db";
import { genreTones } from "../src/web/ui/data";

/** Waits for the state itself, not for a fixed time: a busy machine takes longer. */
const until = async (ready: () => boolean | Promise<boolean>) => {
	const end = Date.now() + 10_000;
	while (!(await ready())) {
		assert.ok(Date.now() < end, "still not there after 10 s");
		await new Promise((r) => setTimeout(r, 5));
	}
};
const mine = (prefix: string) => (k: string) => k.startsWith(prefix);

/** A query on screen; returns how to take it off again. */
const show = (key: string, fetcher: () => Promise<unknown>, saveAs?: string) => {
	const off = subscribe(key, () => {});
	ensure(key, fetcher, !!saveAs, saveAs);
	return off;
};

test("seven failing blocks: one next try, at the time the host said", async () => {
	const failure = () => Promise.reject(new HttpError("rate-limited", "busy", 429, 90_000));
	let up = false;
	let calls = 0;
	const before = Date.now();
	const offs = Array.from({ length: 7 }, (_, i) =>
		show(`web:a:${i}`, () => {
			calls++;
			return up ? Promise.resolve(i) : failure();
		}),
	);
	await until(() => health(mine("web:a:")).failed.length === 7);
	const h = health(mine("web:a:"));
	assert.equal(h.failed.length, 7);
	assert.ok(h.retry && Math.abs(h.retry.at - before - 90_000) < 1000);

	// Still down: only one request goes out to find out.
	calls = 0;
	await retryFailed();
	assert.equal(calls, 1);
	// Up again: all of them.
	up = true;
	calls = 0;
	await retryFailed();
	assert.equal(calls, 7);
	assert.equal(health(mine("web:a:")).failed.length, 0);
	assert.ok(health(mine("web:a:")).recoveredAt >= before);
	for (const off of offs) off();
});

test("a private profile is not asked again by itself", async () => {
	let calls = 0;
	const off = show("web:b:1", () => {
		calls++;
		return Promise.reject(new HttpError("private", "hidden"));
	});
	await until(() => health(mine("web:b:")).failed.length === 1 && !health(mine("web:b:")).pending);
	calls = 0;
	await retryFailed();
	assert.equal(calls, 0);
	await retryFailed(true);
	assert.equal(calls, 1);
	off();
});

test("a paused host says how long, and a try by hand gets through", async () => {
	const real = globalThis.fetch;
	globalThis.fetch = async () => new Response("{}", { status: 500 });
	const ask = () => getJson("https://api.stats.fm/x").catch((e: HttpError) => e);
	try {
		for (let i = 0; i < 3; i++) assert.match(((await ask()) as HttpError).message, /^stats\.fm .*\.$/);
		const shut = (await ask()) as HttpError;
		assert.equal(shut.kind, "circuit-open");
		assert.ok((shut.pausedForMs ?? 0) > 58_000 && (shut.pausedForMs ?? 0) <= 60_000);
		globalThis.fetch = async () => new Response('{"ok":1}');
		assert.equal(((await ask()) as HttpError).kind, "circuit-open");
		await retryFailed(true);
		assert.deepEqual(await ask(), { ok: 1 });
	} finally {
		globalThis.fetch = real;
	}
});

test("without a network the last copy shows, also when the key has a new date", async () => {
	const off = show("web:c:top:monday", () => Promise.resolve(["Nova"]), "web:c:top:latest");
	await until(async () => (await v3Get("cache", "web:c:top:latest")) !== undefined);
	off();
	const later = show(
		"web:c:top:tuesday",
		() => Promise.reject(new HttpError("offline", "no network")),
		"web:c:top:latest",
	);
	await until(() => getEntry("web:c:top:tuesday").error !== undefined);
	const e = getEntry<string[]>("web:c:top:tuesday");
	assert.deepEqual(e.data, ["Nova"]);
	assert.ok(e.error instanceof HttpError);
	assert.ok((e.fetchedAt ?? 0) > 0);
	later();
});

test("saved copies are limited, and copies of the own history go", async () => {
	await v3Put("cache", { data: 1, at: 5 }, "web:local:summary:x");
	await v3Put("cache", { v: 1, at: 1 }, "resolve:x");
	for (let i = 0; i < MAX_SAVED + 20; i++) await v3Put("cache", { data: i, at: 1000 + i }, `web:d:${i}`);
	await tidySaved();
	const db = await getV3Db();
	const keys = await new Promise<string[]>((resolve) => {
		const r = db.transaction("cache").objectStore("cache").getAllKeys();
		r.onsuccess = () => resolve(r.result.map(String));
	});
	assert.equal(keys.filter((k) => k.startsWith("web:")).length, MAX_SAVED);
	assert.ok(!keys.includes("web:d:0"));
	assert.ok(keys.includes(`web:d:${MAX_SAVED + 19}`));
	assert.ok(!keys.includes("web:local:summary:x"));
	assert.ok(await v3Get("cache", "resolve:x"));
});

test("memory: 300 different queries leave at most 120", async () => {
	for (let i = 0; i < 300; i++) {
		show(`web:e:${i}`, () => Promise.resolve(i))();
		if (i % 50 === 0) await until(() => getEntry(`web:e:${i}`).status === "success");
	}
	await until(() => getEntry("web:e:299").status === "success");
	show("web:e:last", () => Promise.resolve(0))();
	const kept = Array.from({ length: 300 }, (_, i) => getEntry(`web:e:${i}`)).filter((e) => e.status === "success");
	assert.ok(kept.length <= 120, `${kept.length} kept`);
	assert.equal(getEntry("web:e:299").status, "success");
});

test("genre tiles: no colour beside or above itself in two to seven columns", () => {
	const names = Array.from({ length: 50 }, (_, i) => `genre ${i * 7}`);
	const tones = genreTones(names);
	for (let cols = 2; cols <= 7; cols++)
		for (let i = 0; i < tones.length; i++) {
			if (i % cols) assert.notEqual(tones[i], tones[i - 1]);
			if (i >= cols) assert.notEqual(tones[i], tones[i - cols]);
		}
});
