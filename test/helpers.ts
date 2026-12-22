/** Made-up Spotify entries, files and zips. */
import { deflateRawSync } from "node:zlib";

/** Local time, month 1 to 12. */
export const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

/** One entry of Spotify's extended history; `start` is when the play began. */
export const entry = (start: number, name: string | null, artist = "A", ms = 200_000, extra: object = {}) => ({
	ts: new Date(start + ms).toISOString(),
	ms_played: ms,
	master_metadata_track_name: name,
	master_metadata_album_artist_name: artist,
	master_metadata_album_album_name: "Album",
	spotify_track_uri: name
		? `spotify:track:${`${name}${"x".repeat(22)}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 22)}`
		: null,
	conn_country: "DE",
	ip_addr: "192.0.2.7",
	platform: "ios",
	...extra,
});

export function file(name: string, body: unknown) {
	const bytes =
		body instanceof Uint8Array
			? body
			: new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
	return { name, size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer as ArrayBuffer };
}

/** A small zip; method 8 is deflate, 0 is stored. */
export function zip(files: [name: string, text: string][], method: 0 | 8 = 8): Uint8Array {
	const parts: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const [name, text] of files) {
		const raw = Buffer.from(text);
		const data = method === 8 ? deflateRawSync(raw) : raw;
		const label = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(method, 8);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(label.length, 26);
		const head = Buffer.alloc(46);
		head.writeUInt32LE(0x02014b50, 0);
		head.writeUInt16LE(method, 10);
		head.writeUInt32LE(data.length, 20);
		head.writeUInt32LE(raw.length, 24);
		head.writeUInt16LE(label.length, 28);
		head.writeUInt32LE(offset, 42);
		parts.push(local, label, data);
		central.push(head, label);
		offset += 30 + label.length + data.length;
	}
	const directory = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return new Uint8Array(Buffer.concat([...parts, directory, end]));
}
