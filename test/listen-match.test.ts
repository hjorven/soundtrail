/** Export and ListenBrainz as one history: every play once, whatever the two call it and whenever they say it was. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ExportIndex, firstArtist, type Listen, type ListenedSong } from "../src/shared/providers/local/listen-match";
import type { PlayEvent } from "../src/shared/types/play-event";

const MIN = 60_000;
const T = Date.UTC(2026, 9, 10, 12);
const row = (start: number, trackName: string, artistName: string, more: Partial<PlayEvent> = {}): PlayEvent => ({
	trackUri: `spotify:track:${trackName}`,
	trackName,
	artistName,
	artistUri: `listening-stats:artist:${artistName}`,
	albumName: "Album",
	albumUri: "listening-stats:album:x",
	durationMs: 0,
	playedMs: 3 * MIN,
	startedAt: start,
	endedAt: start + 3 * MIN,
	type: "play",
	...more,
});
const listen = (at: number, name: string, artist: string, more: Partial<ListenedSong> = {}): Listen => ({
	at,
	song: { name, artist, ...more },
});
/** The titles that are added, with their minute. */
function added(rows: PlayEvent[], listens: Listen[]): string[] {
	const index = new ExportIndex();
	index.add([...rows].sort((a, b) => a.startedAt - b.startedAt));
	return index.missing(listens).map((l) => `${l.song.name} ${(l.at - T) / MIN}`);
}

test("the same play counts once, also with other clocks, a pause, an edition note or a guest", () => {
	const rows = [
		row(T, "One", "Ann"),
		row(T + 10 * MIN, "Two - Remastered 2011", "Bob"),
		row(T + 20 * MIN, "Three", "Cy"),
	];
	assert.deepEqual(
		added(rows, [
			// Noted at the end of the play instead of its start.
			listen(T + 3 * MIN + 40_000, "one", "Ann"),
			listen(T + 10 * MIN, "Two", "Bob feat. Dee"),
			// Paused for an hour, which the export's times leave out.
			listen(T - 40 * MIN, "Three", "Cy, Eve"),
		]),
		[],
	);
});

test("what only ListenBrainz has is added", () => {
	const rows = [row(T, "One", "Ann")];
	assert.deepEqual(
		added(rows, [
			listen(T, "One", "Ann"),
			listen(T + 5 * MIN, "One", "Ann"),
			listen(T + 9 * MIN, "One", "Someone else"),
			listen(T + 24 * 60 * MIN, "One", "Ann"),
		]),
		["One 5", "One 9", "One 1440"],
	);
});

test("a song on repeat has one partner for every play", () => {
	const rows = [0, 3, 6, 9].map((m) => row(T + m * MIN, "Loop", "Ann"));
	assert.deepEqual(
		added(
			rows,
			[0, 3, 6, 9].map((m) => listen(T + m * MIN, "Loop", "Ann")),
		),
		[],
	);
	assert.deepEqual(
		added(
			rows.slice(0, 3),
			[0, 3, 6, 9].map((m) => listen(T + m * MIN, "Loop", "Ann")),
		),
		["Loop 9"],
	);
});

test("another name at the very moment of a play is that play, but not after a skip", () => {
	const jp = listen(T + 5000, "Yoru ni Kakeru", "YOASOBI");
	assert.deepEqual(added([row(T, "夜に駆ける", "YOASOBI")], [jp]), []);
	assert.deepEqual(added([row(T, "夜に駆ける", "YOASOBI", { type: "skip" })], [jp]), [`Yoru ni Kakeru ${5 / 60}`]);
	// The entry belongs to its own listen; the other one ran beside it.
	assert.deepEqual(added([row(T, "One", "Ann")], [listen(T, "One", "Ann"), listen(T + MIN, "Two", "Bob")]), ["Two 1"]);
});

test("a skip in the export stays a skip", () => {
	assert.deepEqual(added([row(T, "One", "Ann", { type: "skip", endedAt: T + 9000 })], [listen(T, "One", "Ann")]), []);
});

test("two apps that send the same play count once", () => {
	assert.deepEqual(
		added([], [listen(T, "One", "Ann"), listen(T + 12_000, "One", "Ann"), listen(T + 4 * MIN, "One", "Ann")]),
		["One 0", "One 4"],
	);
});

/** What Spotify, connected to ListenBrainz, sends: when a play ended, with the song's length. */
const SPOTIFY = { sentBy: "listenbrainz", durationMs: 3 * MIN };
const LASTFM = { sentBy: "lastfm" };

test("one app that sends the beginning and one that sends the end count a play once", () => {
	const twice = (m: number, name = "One") => [
		listen(T + m * MIN, name, "Ann", LASTFM),
		listen(T + (m + 3) * MIN, name, "Ann", SPOTIFY),
	];
	const inOrder = (l: Listen[]) => l.sort((a, b) => a.at - b.at);
	assert.deepEqual(added([row(T, "One", "Ann")], twice(0)), []);
	assert.deepEqual(added([], twice(0)), ["One 0"]);
	// On repeat, in either order at the seam.
	const loop = inOrder([0, 3, 6].flatMap((m) => twice(m)));
	assert.deepEqual(added([], loop), ["One 0", "One 3", "One 6"]);
	const beginFirst = [...loop].sort((x, y) => x.at - y.at || (x.song.sentBy === "lastfm" ? -1 : 1));
	assert.deepEqual(added([], beginFirst), ["One 0", "One 3", "One 6"]);
	// The other app missed the second play.
	assert.deepEqual(added([], [...twice(0), twice(3)[1]]), ["One 0", "One 6"]);
	assert.deepEqual(
		added(
			[0, 3, 6].map((m) => row(T + m * MIN, "One", "Ann")),
			loop,
		),
		[],
	);
	// One app alone: every one is a play. So is the same song an hour later in the other app.
	assert.equal(
		added(
			[],
			[0, 3, 6].map((m) => listen(T + m * MIN, "One", "Ann", SPOTIFY)),
		).length,
		3,
	);
	assert.equal(added([], [listen(T, "One", "Ann", LASTFM), listen(T + 60 * MIN, "One", "Ann", SPOTIFY)]).length, 2);
});

test("a long pause between beginning and end doesn't make two plays of an entry", () => {
	const paused = row(T + 40 * MIN, "One", "Ann");
	const [begin, end] = [listen(T, "One", "Ann", LASTFM), listen(T + 43 * MIN, "One", "Ann", SPOTIFY)];
	assert.deepEqual(added([paused], [begin, end]), []);
	// The same app again at that time is a play of its own.
	const again = listen(T + 42 * MIN, "One", "Ann", LASTFM);
	assert.deepEqual(added([paused], [begin, again]), ["One 42"]);
});

test("another name at the end of a play is that play when Spotify sent it", () => {
	const rows = [row(T, "夜に駆ける", "YOASOBI"), row(T + 3 * MIN, "アイドル", "YOASOBI")];
	const ends = [
		listen(T + 3 * MIN, "Yoru ni Kakeru", "YOASOBI", SPOTIFY),
		listen(T + 6 * MIN, "Idol", "YOASOBI", SPOTIFY),
	];
	assert.deepEqual(added(rows, ends), []);
	// Any other app says when a play began, and by then this one was over.
	assert.deepEqual(added(rows.slice(0, 1), [listen(T + 3 * MIN, "Idol", "YOASOBI", LASTFM)]), ["Idol 3"]);
});

test("live is another recording", () => {
	const id = { uri: "spotify:track:live" };
	assert.deepEqual(added([row(T, "One", "Ann")], [listen(T + 30 * MIN, "One - Live", "Ann", id)]), ["One - Live 30"]);
});

test("songs and artists get the export's names, so each is one line in a list", () => {
	const index = new ExportIndex();
	index.add([row(T, "Song - 2011 Remaster", "Tyler, The Creator"), row(T, "Duo", "Ann")]);
	assert.equal(index.find({ name: "Song", artist: "Tyler, The Creator" })?.names.trackName, "Song - 2011 Remaster");
	assert.equal(index.find({ name: "Whatever", artist: "?", uri: "spotify:track:Duo" })?.names.trackName, "Duo");
	assert.equal(index.artistOf({ name: "New", artist: "Tyler, The Creator" })?.name, "Tyler, The Creator");
	assert.equal(index.artistOf({ name: "New", artist: "Ann, Bob" })?.name, "Ann");
	assert.equal(index.artistOf({ name: "New", artist: "x", credits: ["Ann", "Bob"] })?.name, "Ann");
	assert.equal(index.artistOf({ name: "New", artist: "Tyler, The Creator, Kali Uchis" })?.name, "Tyler, The Creator");
	assert.equal(index.artistOf({ name: "New", artist: "Nobody" }), undefined);
	assert.equal(firstArtist({ name: "New", artist: "Drake, 21 Savage", credits: ["Drake", "21 Savage"] }), "Drake");
	assert.equal(firstArtist({ name: "New", artist: "Earth, Wind & Fire" }), "Earth, Wind & Fire");
});
