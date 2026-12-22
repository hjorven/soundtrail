import assert from "node:assert/strict";
import { test } from "node:test";
import { importFile } from "../src/shared/io/import";
import { demoArt, distinctDemoArt } from "../src/shared/providers/demo/demo-art";
import { localProvider } from "../src/shared/providers/local/local-provider";
import { periodWindow } from "../src/shared/providers/periods";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { halfLine } from "../src/web/ui/components/half-line";
import { initial } from "../src/web/ui/components/initial";
import { softName, softTitle } from "../src/web/ui/components/soft-name";
import { itemKey } from "../src/web/ui/data";
import { moveOf } from "../src/web/ui/views/shared";
import { entry, file } from "./helpers";

const DAY = 86_400_000;
const single = { spotify_track_uri: `spotify:track:${"s".repeat(22)}`, master_metadata_album_album_name: "Glas" };
const album = { spotify_track_uri: `spotify:track:${"a".repeat(22)}`, master_metadata_album_album_name: "Nordwind" };

test("a song played as a single and from the album is one song, in the list and on the artist page", async () => {
	await clearPlayEvents();
	const now = Date.now();
	// 45 plays of the single, 55 from the album, 60 of another song, 3 of the live version.
	const rows = [
		...Array.from({ length: 45 }, (_, i) => entry(now - 2 * DAY - i * 300_000, "Glas", "Edda", 100_000, single)),
		...Array.from({ length: 55 }, (_, i) => entry(now - 4 * DAY - i * 300_000, "GLAS", "Edda", 200_000, album)),
		...Array.from({ length: 60 }, (_, i) => entry(now - 6 * DAY - i * 300_000, "Rauch", "Edda")),
		...Array.from({ length: 3 }, (_, i) => entry(now - 8 * DAY - i * 300_000, "Glas - Live", "Edda")),
	];
	await importFile(file("a.json", rows));
	const { topTracks, artistDetail, summary } = localProvider;
	assert.ok(topTracks && artistDetail && summary);
	const args = { window: periodWindow("all-time", now), rank: "streams" as const, limit: 50 };
	const list = await topTracks(args);
	assert.deepEqual(
		list.map((x) => [x.name, x.count, x.albumName]),
		[
			["GLAS", 100, "Nordwind"],
			["Rauch", 60, "Album"],
			["Glas - Live", 3, "Album"],
		],
	);
	assert.equal(list[0].durationMs, 45 * 100_000 + 55 * 200_000);
	assert.equal(list[0].uri, album.spotify_track_uri);
	assert.equal((await artistDetail({ name: "Edda" }))?.tracks[0].count, 100);
	assert.equal((await summary(args)).uniqueTracks, 3);

	// Another period can have another release in front; it is still the same song.
	const recent = await topTracks({ ...args, window: { ...args.window, start: now - 3 * DAY } });
	assert.equal(recent[0].uri, single.spotify_track_uri);
	assert.equal(itemKey(recent[0]), itemKey(list[0]));
});

test("placeholder initial: a letter or digit, else one whole character", () => {
	const cases = {
		"🔥 Band": "B",
		"𝕏 Club": "𝕏",
		"(I Can't Get No)": "I",
		'"Heroes"': "H",
		"e\u0301tude": "É",
		ßeta: "ß",
		"100% Pop?": "1",
		"!!!": "!",
		"👨‍👩‍👧": "👨‍👩‍👧",
		فيروز: "ف",
		" ": "",
	};
	for (const [name, want] of Object.entries(cases)) assert.equal(initial(name), want, name);
});

test("half of all plays: after which song, or how far the list gets", () => {
	const ten = [30, 20, 10, 5, 5, 5, 5, 5, 5, 5];
	assert.deepEqual(halfLine(ten, 100), { after: 2 });
	assert.deepEqual(halfLine(ten, 101), { after: 3 });
	assert.deepEqual(halfLine(ten, 250), { share: 0.38 });
	assert.equal(halfLine(ten, 90), null);
	assert.equal(halfLine(ten.slice(0, 9), 100), null);
	assert.equal(halfLine(ten, undefined), null);
	assert.equal(halfLine([...ten.slice(1), undefined], 200), null);
});

test("sample covers next to each other never share a colour", () => {
	const covers = Array.from({ length: 60 }, (_, i) => demoArt(`Album ${i}`, false));
	const colour = (url: string | undefined) => /%23[0-9a-f]{6}/.exec(url ?? "")?.[0];
	const out = distinctDemoArt(covers).map(colour);
	for (let i = 1; i < out.length; i++) assert.ok(out[i] !== out[i - 1] && out[i] !== out[i - 2], `${i}`);
	assert.deepEqual(distinctDemoArt(["https://x/a.jpg", undefined]), ["https://x/a.jpg", undefined]);
});

test("a list to compare with goes past the first 200, so new songs and long climbs are known", async () => {
	await clearPlayEvents();
	const now = Date.now();
	// Before: song 0 has 1 play, song 1 has 2, ... song 299 has 300, so song n stood at 300 - n.
	const before = Array.from({ length: 300 }, (_, n) =>
		Array.from({ length: n + 1 }, (_, i) =>
			entry(now - 40 * DAY - (n * 300 + i) * 31_000, `Lied ${n}`, "Edda", 30_000),
		),
	).flat();
	await importFile(file("a.json", before));
	const { topTracks } = localProvider;
	assert.ok(topTracks);
	const window = { ...periodWindow("all-time", now), start: now - 200 * DAY, end: now - 30 * DAY };
	const list = await topTracks({ window, rank: "streams", limit: Number.POSITIVE_INFINITY });
	assert.equal(list.length, 300);
	const prev = new Map(list.map((x) => [itemKey(x), x.rank]));
	const key = (name: string) => itemKey({ key: `song:${name.toLowerCase()}|edda`, name });
	assert.equal(moveOf(prev, key("Lied 5"), 2), 293);
	assert.equal(moveOf(prev, key("Brandneu"), 1), "new");
	// Only a list that was cut off can't tell.
	assert.equal(moveOf(Object.assign(new Map(prev), { full: true }), key("Brandneu"), 1), undefined);
});

test("album titles get places to break only in words wider than a card", () => {
	for (const title of ["Remastered Version", "Live at the Royal Albert Hall", "Greatest Hits", "Masterpieces"])
		assert.ok(!softTitle(title).includes("\u00ad"), title);
	const long = softTitle("Donaudampfschifffahrtsgesellschaft");
	assert.ok(long.includes("\u00ad"));
	assert.equal(long.replaceAll("\u00ad", ""), "Donaudampfschifffahrtsgesellschaft");
	assert.ok(softName("AnnenMayKantereit").startsWith("Annen\u00adMay"));
});
