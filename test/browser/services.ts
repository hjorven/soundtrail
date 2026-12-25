/** Made-up answers of the outside services, so no test ever leaves this computer. */
import type { Route } from "@playwright/test";

const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#1a4fd0"/></svg>`;
/** `field:"value"` in a MusicBrainz search. */
const quoted = (query: string, field: string) => new RegExp(`${field}:"(.*?)"`).exec(query)?.[1] ?? "";

function musicBrainz(url: URL): unknown {
	const query = url.searchParams.get("query") ?? "";
	const artist = quoted(query, "artist");
	const credit = [{ name: artist, artist: { name: artist } }];
	if (url.pathname.endsWith("/artist")) return { artists: [{ id: "artist-id", name: artist, score: 100 }] };
	if (url.pathname.includes("/artist/"))
		return {
			relations: [{ type: "image", url: { resource: "https://commons.wikimedia.org/wiki/File:Someone.jpg" } }],
		};
	if (url.pathname.endsWith("/release-group"))
		return {
			"release-groups": [{ id: "album-id", title: quoted(query, "releasegroup"), score: 100, "artist-credit": credit }],
		};
	return {
		recordings: [
			{
				title: quoted(query, "recording"),
				score: 100,
				"artist-credit": credit,
				releases: [{ "release-group": { id: "album-id", "primary-type": "Album" } }],
			},
		],
	};
}

/** World charts of stats.fm: the first three are in the made-up export (history.ts), the third by its remaster. */
function chart(kind: string) {
	const ids = (n: number) => ({ spotify: [`chart${n}`.padEnd(22, "x")] });
	const image = "https://i.scdn.co/image/chart";
	const items = Array.from({ length: 60 }, (_, i) => {
		const artist = i < 3 ? `Artist ${i}` : `Star ${i}`;
		const name = i < 3 ? `Song ${i} of ${i + 5}${i === 2 ? " - 2011 Remaster" : ""}` : `Hit ${i}`;
		const artists = [{ id: i, name: artist, image }];
		const streams = 12_345_678 - i * 100_000;
		if (kind === "artists")
			return { position: i + 1, streams, artist: { id: i, name: artist, image, externalIds: ids(i) } };
		if (kind === "albums")
			return { position: i + 1, streams, album: { id: i, name, image, artists, externalIds: ids(i) } };
		return {
			position: i + 1,
			streams,
			track: { id: i, name, artists, albums: [{ id: i, name: "Album", image }], externalIds: ids(i) },
		};
	});
	return { items };
}

/** As Commons answers since autumn 2026: scaled pictures have a server of their own. */
const PHOTO = {
	thumburl:
		"https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Someone.jpg/500px-Someone.jpg?utm_source=commons.wikimedia.org",
	extmetadata: { Artist: { value: "<a>Jane Doe</a>" }, LicenseShortName: { value: "CC BY-SA 4.0" } },
};

const ANSWERS: Record<string, (url: URL) => unknown> = {
	"musicbrainz.org": musicBrainz,
	"open.spotify.com": (url) => ({
		thumbnail_url: `https://i.scdn.co/image/${url.searchParams.get("url")?.split(/[/:]/).pop()}`,
	}),
	"coverartarchive.org": () => ({
		images: [{ front: true, thumbnails: { 250: "https://ia801609.us.archive.org/1/items/a.jpg" } }],
	}),
	"commons.wikimedia.org": () => ({
		query: { pages: { 1: { imageinfo: [PHOTO] } } },
	}),
	"api.stats.fm": (url) =>
		url.pathname.includes("/charts/top/")
			? chart(url.pathname.split("/").pop() ?? "")
			: {
					items: {
						artists: [{ name: url.searchParams.get("query"), genres: ["pop"], image: "https://i.scdn.co/image/photo" }],
					},
				},
	"api.listenbrainz.org": (url) => {
		if (url.pathname.endsWith("/listen-count")) return { payload: { count: 300 } };
		if (url.pathname.includes("/search/users")) return { users: [{ user_name: url.searchParams.get("search_term") }] };
		if (!url.pathname.endsWith("/listens")) return undefined;
		const now = Math.floor(Date.now() / 1000);
		const from = Number(url.searchParams.get("min_ts") ?? 0);
		const to = Number(url.searchParams.get("max_ts") ?? now);
		const all = Array.from({ length: 300 }, (_, i) => ({
			listened_at: now - 60 - i * 9000,
			track_metadata: {
				track_name: `Song ${i % 30}`,
				artist_name: `Artist ${i % 11}`,
				release_name: `Album ${i % 7}`,
			},
		})).filter((l) => l.listened_at > from && l.listened_at < to);
		return {
			payload: {
				count: all.length,
				listens: all.slice(0, Number(url.searchParams.get("count") ?? 25)),
				oldest_listen_ts: now - 60 - 299 * 9000,
			},
		};
	},
};
const PICTURES = ["i.scdn.co", "ia801609.us.archive.org", "upload.wikimedia.org", "thumb.wikimedia.org"];

/** Answers a request to a known service; anything else gets no connection. */
export async function answer(route: Route): Promise<void> {
	const url = new URL(route.request().url());
	const headers = { "access-control-allow-origin": "*", "access-control-expose-headers": "*" };
	if (PICTURES.includes(url.hostname))
		return route.fulfill({ status: 200, headers, contentType: "image/svg+xml", body: picture });
	const make = ANSWERS[url.hostname];
	if (!make) return route.abort();
	const body = make(url);
	// ListenBrainz says 204 for numbers it has not computed.
	if (body === undefined) return route.fulfill({ status: 204, headers });
	return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(body) });
}
