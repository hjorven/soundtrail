/** Every listen of an account, page by page, for a copy in this browser (local/listens.ts). */
import type { Listen, ListenedSong } from "../local/listen-match";
import { caaImage, type LbListen, type LbListensPayload, lbGet, spotifyUri, userPath } from "./client";

/** ListenBrainz's maximum per request. */
const PAGE = 1000;

function songOf({ track_metadata: m }: LbListen): ListenedSong {
	const { additional_info: info = {}, mbid_mapping: map = {} } = m;
	// Only as a list is it sure where one name ends: "Tyler, The Creator, Kali Uchis" are two.
	const sent = info.artist_names?.filter(Boolean) ?? [];
	const credits = sent.length ? sent : map.artists?.map((a) => a.artist_credit_name).filter(Boolean);
	return {
		uri: spotifyUri("track", info.spotify_id),
		name: m.track_name,
		artist: m.artist_name,
		credits: credits?.length ? credits : undefined,
		album: m.release_name || undefined,
		art: caaImage(map.caa_release_mbid, map.caa_id),
		durationMs: info.duration_ms && info.duration_ms > 0 ? info.duration_ms : undefined,
		sentBy: info.submission_client || undefined,
	};
}

/** The listens since `from` (ms), oldest first. `onPage` hears how many there are so far. */
export async function readListens(
	username: string,
	from: number,
	onPage?: (n: number) => void,
	signal?: AbortSignal,
): Promise<Listen[]> {
	const found = new Map<string, Listen>();
	let before: number | undefined;
	for (;;) {
		const r = await lbGet<LbListensPayload>(`${userPath(username)}/listens`, { count: PAGE, max_ts: before }, signal);
		const page = r?.payload.listens ?? [];
		for (const l of page) {
			if (!l.track_metadata?.track_name || !l.track_metadata.artist_name) continue;
			const { artist_name, track_name } = l.track_metadata;
			found.set(`${l.listened_at}|${artist_name}|${track_name}`, { at: l.listened_at * 1000, song: songOf(l) });
		}
		onPage?.(found.size);
		const oldest = page.at(-1)?.listened_at;
		const first = r?.payload.oldest_listen_ts;
		if (oldest === undefined || oldest * 1000 < from || (first ? oldest <= first : page.length < PAGE)) break;
		// max_ts leaves out its own second, in which there can be more; a page of nothing else would never end.
		before = oldest + 1 < (before ?? Number.POSITIVE_INFINITY) ? oldest + 1 : oldest;
	}
	return [...found.values()].filter((l) => l.at >= from).sort((a, b) => a.at - b.at);
}
