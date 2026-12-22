/**
 * Wraps a provider so items without a picture get one from enrichment/art:
 * what's already known is filled in right away, the rest is looked up in the
 * background and the UI re-asks on ART_FOUND. Pictures the source brought
 * itself are never replaced.
 */
import type { Provider, RecentPlay, TopAlbum, TopArtist, TopTrack } from "../providers/types";
import { isUnknownArtist } from "../util/unknown-artist";
import { type ArtWant, artKey, knownArt } from "./art";

/** Only the first ones are looked up: they're the ones on screen. */
const LOOKUP_LIMIT = 50;

async function fill<T extends { image?: string }>(items: T[], want: (item: T, i: number) => ArtWant): Promise<T[]> {
	const missing = items
		.slice(0, LOOKUP_LIMIT)
		.flatMap((it, i) => (it.image ? [] : [{ it, w: want(it, i) }]))
		.filter(({ w }) => !isUnknownArtist(w.kind === "artist" ? w.name : (w.artist ?? "")) || !!w.trackUri);
	if (!missing.length) return items;
	const found = await knownArt(missing.map((m) => m.w)).catch(() => new Map<string, string>());
	if (!found.size) return items;
	const byItem = new Map(missing.map((m) => [m.it, found.get(artKey(m.w))]));
	return items.map((it) => {
		const url = byItem.get(it);
		return url ? { ...it, image: url } : it;
	});
}

const spotifyTrack = (uri: string | undefined) => (uri?.startsWith("spotify:track:") ? uri : undefined);

const trackWant = (
	t: { name: string; artistName: string; albumName?: string; uri?: string },
	rank: number,
): ArtWant => ({
	kind: "track",
	name: t.name,
	artist: t.artistName,
	album: t.albumName,
	trackUri: spotifyTrack(t.uri),
	rank,
});

/** Album names of this artist's songs, most played first; only sources that keep the plays can tell. */
async function albumsHeard(p: Provider, name: string): Promise<string[]> {
	const d = await p.artistDetail?.({ name });
	return [...new Set((d?.tracks ?? []).flatMap((x) => x.albumName || []))];
}

export function withArt(p: Provider): Provider {
	const out: Provider = Object.create(p);
	if (p.topTracks) {
		const f = p.topTracks;
		out.topTracks = async (a) => fill<TopTrack>(await f.call(p, a), trackWant);
	}
	if (p.topArtists) {
		const f = p.topArtists;
		out.topArtists = async (a) =>
			fill<TopArtist>(await f.call(p, a), (x, i) => ({
				kind: "artist",
				name: x.name,
				rank: i,
				albumsHeard: p.artistDetail && (() => albumsHeard(p, x.name)),
			}));
	}
	if (p.topAlbums) {
		const f = p.topAlbums;
		out.topAlbums = async (a) =>
			fill<TopAlbum>(await f.call(p, a), (x, i) => ({
				kind: "album",
				name: x.name,
				artist: x.artistName,
				trackUri: spotifyTrack(x.trackUri),
				rank: i,
			}));
	}
	if (p.recent) {
		const f = p.recent;
		out.recent = async (a) => fill<RecentPlay>(await f.call(p, a), (x, i) => trackWant(x, i + 5));
	}
	if (p.artistDetail) {
		const f = p.artistDetail;
		out.artistDetail = async (a) => {
			const d = await f.call(p, a);
			if (!d) return d;
			const [[artist], tracks, albums] = await Promise.all([
				fill([{ image: d.image }], () => ({
					kind: "artist",
					name: a.name,
					rank: 0,
					albumsHeard: () => albumsHeard(p, a.name),
				})),
				fill(d.tracks, (x, i) =>
					trackWant({ name: x.name, artistName: a.name, albumName: x.albumName, uri: x.uri }, i),
				),
				d.albums &&
					fill(d.albums, (x, i) => ({
						kind: "album",
						name: x.name,
						artist: a.name,
						trackUri: spotifyTrack(x.trackUri),
						rank: i,
					})),
			]);
			return { ...d, image: artist.image, tracks, albums };
		};
	}
	if (p.trackDetail) {
		const f = p.trackDetail;
		out.trackDetail = async (a) => {
			const d = await f.call(p, a);
			return d && (await fill([d], trackWant))[0];
		};
	}
	if (p.albumDetail) {
		const f = p.albumDetail;
		out.albumDetail = async (a) => {
			const d = await f.call(p, a);
			return (
				d &&
				(
					await fill([d], (x) => ({
						kind: "album",
						name: x.name,
						artist: x.artistName,
						trackUri: spotifyTrack(x.trackUri),
						rank: 0,
					}))
				)[0]
			);
		};
	}
	return out;
}
