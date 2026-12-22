/**
 * Stand-in uris for imported rows without Spotify ids. Same scheme as v2
 * (listening-stats:{type}:{first 12 hex of sha256(lowercased identity)}) so
 * rows imported by either version group together.
 */
async function hash12(input: string): Promise<string> {
	const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.toLowerCase()));
	return [...new Uint8Array(buf)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
		.slice(0, 12);
}

/**
 * Makes stand-in uris and remembers them: a history names the same artists and albums thousands
 * of times. One per import, so the memory goes with it.
 */
export function uriMaker() {
	const known = new Map<string, string>();
	const make = async (type: "track" | "artist" | "album", identity: string): Promise<string> => {
		const key = `${type}:${identity}`;
		let uri = known.get(key);
		if (!uri) {
			uri = `listening-stats:${type}:${await hash12(identity)}`;
			known.set(key, uri);
		}
		return uri;
	};
	return {
		track: (track: string, artist: string, album: string) => make("track", track + artist + album),
		artist: (artist: string) => make("artist", artist),
		album: (artist: string, album: string) => make("album", artist + album),
	};
}
export type UriMaker = ReturnType<typeof uriMaker>;
