/**
 * Reads text files out of a zip (Spotify's data export) with the browser's
 * own DecompressionStream: no zip library. Bounded on purpose: a crafted
 * file must not be able to inflate to gigabytes inside Spotify.
 */

import { t } from "../i18n/i18n";

/**
 * Files are unpacked one at a time and handed to the caller, so memory holds
 * one file, not the whole archive. Each file may unpack to at most
 * maxEntryBytes; the archive as a whole to at most maxTotalBytes. maxEntries counts the files
 * that are read, maxListed everything in the table of contents.
 */
export const ZIP_LIMITS = {
	maxEntries: 200,
	maxListed: 20_000,
	maxEntryBytes: 200 * 1024 * 1024,
	maxTotalBytes: 2 * 1024 * 1024 * 1024,
};

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** Zip64, for large archives. Some packers write it for small ones as well. */
const EOCD64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
/** In the old fields: the number is too large for them, or stands in the Zip64 record. */
const FULL16 = 0xffff;
const FULL32 = 0xffffffff;

export class ZipError extends Error {}
/** The archive as a whole is too much to read, not just one file in it. */
export class ZipLimitError extends ZipError {}

export const needsPassword = () => t("The zip has a password. Unpack it and pick the files inside.");

export interface ZipEntry {
	name: string;
	method: number;
	compressedSize: number;
	size: number;
	offset: number;
	/** Needs a password. */
	encrypted: boolean;
}

/** By content, not by name: a zip saved as .json still is one. */
export function isZip(buf: ArrayBuffer): boolean {
	if (buf.byteLength < 4) return false;
	const head = new DataView(buf).getUint32(0, true);
	return head === LOCAL || head === EOCD;
}

/** How many files the archive has and where its table of contents starts. */
function directory(v: DataView, eocd: number): { count: number; start: number } {
	const count = v.getUint16(eocd + 10, true);
	const start = v.getUint32(eocd + 16, true);
	if (count !== FULL16 && start !== FULL32) return { count, start };
	const locator = eocd - 20;
	if (locator < 0 || v.getUint32(locator, true) !== LOCATOR64) return { count, start };
	const at = Number(v.getBigUint64(locator + 8, true));
	if (at + 56 > v.byteLength || v.getUint32(at, true) !== EOCD64) throw new ZipError(t("The zip file is damaged."));
	return { count: Number(v.getBigUint64(at + 32, true)), start: Number(v.getBigUint64(at + 48, true)) };
}

/** Fills in what stands in the entry's Zip64 field: only the numbers the old fields had no room for, in this order. */
function widen(e: ZipEntry, v: DataView, from: number, to: number): void {
	for (let p = from; p + 4 <= to; p += 4 + v.getUint16(p + 2, true)) {
		if (v.getUint16(p, true) !== 1) continue;
		const end = Math.min(to, p + 4 + v.getUint16(p + 2, true));
		let at = p + 4;
		for (const k of ["size", "compressedSize", "offset"] as const) {
			if (e[k] !== FULL32 || at + 8 > end) continue;
			e[k] = Number(v.getBigUint64(at, true));
			at += 8;
		}
		return;
	}
}

/** The archive's table of contents. */
export function zipEntries(buf: ArrayBuffer): ZipEntry[] {
	const v = new DataView(buf);
	let eocd = -1;
	for (let p = buf.byteLength - 22; p >= Math.max(0, buf.byteLength - 22 - 0xffff); p--) {
		if (v.getUint32(p, true) === EOCD) {
			eocd = p;
			break;
		}
	}
	// The table of contents comes last, so a download that broke off has the start of a zip but not its end.
	if (eocd < 0)
		throw new ZipError(isZip(buf) ? t("The zip file is incomplete. Download it again.") : t("This isn't a zip file."));
	const { count, start } = directory(v, eocd);
	if (count > ZIP_LIMITS.maxListed)
		throw new ZipLimitError(
			t("The zip has {n} files; at most {max} are read.", { n: count, max: ZIP_LIMITS.maxListed }),
		);
	let p = start;
	const out: ZipEntry[] = [];
	const dec = new TextDecoder();
	for (let i = 0; i < count; i++) {
		if (p + 46 > buf.byteLength || v.getUint32(p, true) !== CENTRAL) throw new ZipError(t("The zip file is damaged."));
		const nameLen = v.getUint16(p + 28, true);
		const e: ZipEntry = {
			method: v.getUint16(p + 10, true),
			compressedSize: v.getUint32(p + 20, true),
			size: v.getUint32(p + 24, true),
			offset: v.getUint32(p + 42, true),
			// Old Windows packers write folders with a backslash.
			name: dec.decode(new Uint8Array(buf, p + 46, Math.min(nameLen, buf.byteLength - p - 46))).replaceAll("\\", "/"),
			encrypted: (v.getUint16(p + 8, true) & 1) === 1,
		};
		const extra = p + 46 + nameLen;
		widen(e, v, extra, Math.min(buf.byteLength, extra + v.getUint16(p + 30, true)));
		if (e.offset + 30 > buf.byteLength || e.offset + e.compressedSize > buf.byteLength) {
			throw new ZipError(t("The zip file is damaged."));
		}
		out.push(e);
		p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
	}
	return out;
}

async function inflate(data: Uint8Array, budget: { left: number; entryLeft: number }): Promise<Uint8Array> {
	const stream = (new Response(data as BodyInit).body as ReadableStream<Uint8Array>).pipeThrough(
		new DecompressionStream("deflate-raw") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
	);
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		budget.left -= value.byteLength;
		budget.entryLeft -= value.byteLength;
		if (budget.left < 0 || budget.entryLeft < 0) {
			await reader.cancel();
			const text = t("A file in the zip unpacks to more data than this app will read.");
			throw budget.left < 0 ? new ZipLimitError(text) : new ZipError(text);
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let o = 0;
	for (const c of chunks) {
		out.set(c, o);
		o += c.byteLength;
	}
	return out;
}

/**
 * Unpacks files one at a time. A ZipError means that file can't be read and the next one may be;
 * a ZipLimitError means stop.
 */
export function zipReader(buf: ArrayBuffer): (e: ZipEntry) => Promise<string> {
	const v = new DataView(buf);
	const budget = { left: ZIP_LIMITS.maxTotalBytes, entryLeft: 0 };
	return async (e) => {
		if (e.encrypted) throw new ZipError(needsPassword());
		if (v.getUint32(e.offset, true) !== LOCAL) throw new ZipError(t("The file is damaged."));
		const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
		if (start + e.compressedSize > buf.byteLength) throw new ZipError(t("The file is damaged."));
		const raw = new Uint8Array(buf, start, e.compressedSize);
		budget.entryLeft = ZIP_LIMITS.maxEntryBytes;
		let bytes: Uint8Array;
		if (e.method === 0) {
			if (raw.byteLength > ZIP_LIMITS.maxEntryBytes) throw new ZipError(t("A file in the zip is too large to read."));
			bytes = raw;
		} else if (e.method === 8) {
			try {
				bytes = await inflate(raw, budget);
			} catch (err) {
				throw err instanceof ZipError ? err : new ZipError(t("The file is damaged."));
			}
		} else throw new ZipError(t("Unsupported compression in {file}.", { file: e.name }));
		return new TextDecoder().decode(bytes);
	};
}
