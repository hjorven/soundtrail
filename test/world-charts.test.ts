/** World charts: which entries are yours, however the two sources write them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartRow } from "../src/shared/providers/statsfm/charts";
import { knownOf, type Own } from "../src/web/ui/charts-core";

const row = (name: string, artists?: string[], uri = ""): ChartRow => ({
	rank: 1,
	uri,
	name,
	subtitle: artists?.join(", ") ?? "",
	artists,
	streams: 1,
});
const own = (rank: number, name: string, artistName?: string, count?: number, uri = ""): Own => ({
	rank,
	uri,
	name,
	artistName,
	count,
});
const track = (chart: ChartRow, ...mine: Own[]) => knownOf("tracks", [chart], mine)[0];

test("a song is known by its title and one shared artist", () => {
	const chart = row("Love is Blind (Feat. Jung Kook of BTS)", ["CODE KUNST", "Jung Kook"]);
	assert.equal(track(chart, own(3, "Love Is Blind", "Code Kunst", 7))?.count, 7);
	assert.equal(track(chart, own(3, "Love is Blind", "CODE KUNST feat. Jung Kook", 7))?.own.rank, 3);
	assert.equal(track(chart, own(3, "Love is Blind", "Jung Kook, Someone", 7))?.own.rank, 3);
	assert.equal(track(chart, own(3, "Love is Blind", "Somebody Else", 7)), undefined);
	assert.equal(track(chart, own(3, "Another Song", "CODE KUNST", 7)), undefined);
});

test("a name with a comma stays one artist", () => {
	assert.ok(track(row("See You Again", ["Tyler, The Creator"]), own(1, "See You Again", "Tyler, The Creator")));
});

test("releases of one song count together, live and new recordings on their own", () => {
	const chart = row("Song", ["Band"]);
	const found = track(chart, own(2, "Song - 2011 Remaster", "Band", 5), own(9, "Song", "Band", 3));
	assert.deepEqual([found?.own.rank, found?.count], [2, 8]);
	assert.equal(track(chart, own(2, "Song (Live)", "Band", 5)), undefined);
	assert.equal(track(chart, own(2, "Song (Taylor's Version)", "Band", 5)), undefined);
	assert.ok(track(row("Song - Live", ["Band"]), own(2, "Song (Live)", "Band", 5)));
});

test("the same Spotify id is the same song, whatever it is called", () => {
	const uri = "spotify:track:0000000000000000000001";
	assert.equal(track(row("봄날", ["방탄소년단"], uri), own(4, "Spring Day", "BTS", 2, uri))?.count, 2);
	// Nothing in common but a missing id.
	assert.equal(track(row("One", ["A"]), own(4, "Two", "B", 2)), undefined);
});

test("artists go by their name alone, albums by title and artist", () => {
	const artists = knownOf("artists", [row("Beyoncé"), row("Drake")], [own(1, "BEYONCE", undefined, 4)]);
	assert.deepEqual(
		artists.map((k) => k?.count),
		[4, undefined],
	);
	const albums = [own(1, "Blonde", "Frank Ocean", 30), own(2, "Greatest Hits", "Queen", 20)];
	const charts = [row("Blonde (Deluxe)", ["Frank Ocean"]), row("Greatest Hits", ["ABBA"])];
	assert.deepEqual(
		knownOf("albums", charts, albums).map((k) => k?.own.rank),
		[1, undefined],
	);
});

test("without counts only the place is known", () => {
	const found = track(row("Song", ["Band"]), own(12, "Song", "Band"));
	assert.deepEqual([found?.own.rank, found?.count], [12, undefined]);
});
