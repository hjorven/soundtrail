/** "Genres and pictures are deleted" holds for the copies of every source, and their numbers stay. Choices that can't be saved hold for the visit. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ensure, forgetPictures, getEntry, invalidate, subscribe } from "../src/app/query/cache";
import { ART_DB_NAME, artKey, knownArt, resetArtMemory } from "../src/shared/enrichment/art";
import { getSetting, onSettingChange, setSetting, settingsChangedElsewhere } from "../src/shared/settings/registry";
import { readChoiceAt, writeChoiceAt } from "../src/shared/storage/choice";
import { req } from "../src/shared/storage/idb";
import { v3Get, v3Put } from "../src/shared/storage/v3-db";
import { deleteLookups } from "../src/web/ui/sources/upkeep";

const PHOTO = "https://upload.wikimedia.org/a.jpg";
const until = async (ready: () => boolean | Promise<boolean>) => {
	const end = Date.now() + 10_000;
	while (!(await ready())) {
		assert.ok(Date.now() < end, "still not there after 10 s");
		await new Promise((r) => setTimeout(r, 5));
	}
};

/** Every value in every database. */
async function everything(): Promise<string> {
	const out: unknown[] = [];
	for (const { name } of await indexedDB.databases()) {
		const db = await req(indexedDB.open(name as string));
		for (const s of db.objectStoreNames) out.push(await req(db.transaction(s).objectStore(s).getAll()));
		db.close();
	}
	return JSON.stringify(out);
}

test("deleting what was looked up takes the pictures out of every source's copies and keeps the numbers", async () => {
	const at = 1_766_000_000_000;
	const span = { start: 1, end: 2 };
	const lists = {
		"web:lastfm@someone:topArtists:x": [
			{ name: "Nova", count: 41, image: PHOTO },
			{ name: "Rio", count: 7 },
		],
		"web:listenbrainz@someone:memories:x": { years: [{ year: 2024, top: { name: "Song", count: 3, image: PHOTO } }] },
	};
	for (const [key, data] of Object.entries(lists)) await v3Put("cache", { data, at, span }, key);
	const want = { kind: "artist" as const, name: "Nova" };
	resetArtMemory();
	await knownArt([]);
	const db = await req(indexedDB.open(ART_DB_NAME));
	await req(
		db
			.transaction("art", "readwrite")
			.objectStore("art")
			.put({ key: artKey(want), url: PHOTO, at }),
	);
	db.close();

	await deleteLookups();
	assert.ok(!(await everything()).includes("https://"));
	assert.deepEqual(await v3Get("cache", "web:lastfm@someone:topArtists:x"), {
		data: [
			{ name: "Nova", count: 41 },
			{ name: "Rio", count: 7 },
		],
		at,
		span,
	});
	assert.deepEqual(await v3Get("cache", "web:listenbrainz@someone:memories:x"), {
		data: { years: [{ year: 2024, top: { name: "Song", count: 3 } }] },
		at,
		span,
	});
});

test("a list on its way while the pictures are deleted doesn't bring them back", async () => {
	const key = "web:lastfm@late:topArtists";
	const off = subscribe(key, () => {});
	let answer: (v: unknown) => void = () => {};
	ensure(key, () => new Promise((ok) => (answer = ok)), true);
	await forgetPictures();
	answer([{ name: "Nova", count: 1, image: PHOTO }]);
	await until(async () => !!(await v3Get("cache", key)));
	assert.deepEqual(getEntry(key).data, [{ name: "Nova", count: 1 }]);
	assert.ok(!JSON.stringify(await v3Get("cache", key)).includes(PHOTO));
	// Asked again later, the source's own pictures are welcome.
	invalidate((k) => k === key);
	answer([{ name: "Nova", count: 2, image: PHOTO }]);
	await until(() => (getEntry(key).data as { count: number }[])[0].count === 2);
	assert.ok(JSON.stringify(getEntry(key).data).includes(PHOTO));
	off();
});

test("a setting written by another tab is told here, what a tab looks at is not", () => {
	const heard: unknown[] = [];
	const offs = [
		onSettingChange("coverLookup", (v) => heard.push(["coverLookup", v])),
		onSettingChange("countPrivate", (v) => heard.push(["countPrivate", v])),
		onSettingChange("activeProvider", (v) => heard.push(["activeProvider", v])),
		onSettingChange("rankMode", (v) => heard.push(["rankMode", v])),
	];
	localStorage.setItem("listening-stats:v3:cover-lookup", "false");
	settingsChangedElsewhere("listening-stats:v3:cover-lookup");
	localStorage.setItem("listening-stats:active-provider", "lastfm");
	settingsChangedElsewhere("listening-stats:active-provider");
	settingsChangedElsewhere("something else");
	assert.deepEqual(heard, [["coverLookup", false]]);
	localStorage.removeItem("listening-stats:v3:cover-lookup");
	localStorage.removeItem("listening-stats:active-provider");
	settingsChangedElsewhere(null);
	assert.deepEqual(heard.slice(1).sort(), [
		["countPrivate", true],
		["coverLookup", true],
	]);
	for (const off of offs) off();
});

test("a choice that can't be saved holds for this visit, until something newer is saved", () => {
	const set = localStorage.setItem;
	const refuse = () => {
		throw new DOMException("full", "QuotaExceededError");
	};
	writeChoiceAt("soundtrail:sound", "off");
	localStorage.setItem = refuse;
	setSetting("coverLookup", false);
	writeChoiceAt("soundtrail:sound", "on");
	assert.equal(getSetting("coverLookup"), false);
	assert.equal(readChoiceAt("soundtrail:sound"), "on");
	localStorage.setItem = set;
	setSetting("coverLookup", true);
	assert.equal(getSetting("coverLookup"), true);
	assert.equal(readChoiceAt("soundtrail:sound"), "on");
	// Written by another tab.
	localStorage.setItem("soundtrail:sound", "never seen");
	assert.equal(readChoiceAt("soundtrail:sound"), "never seen");
	localStorage.clear();
});
