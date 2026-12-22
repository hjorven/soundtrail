/**
 * The data trail inside a backup file: the kept entries as plain lists. Addresses are in it only as
 * they are stored, cut and with a code in place of the rest; the key behind the codes can't leave
 * the browser. A backup comes from anywhere, so reading one checks every value.
 */
import type { TrailLedger } from "./data-trail";
import { MAX_ENTRIES } from "./formats";

/** Marks an address that is a code already, so storage doesn't make a code of the code. */
export const CODE = "code:";

/** The key of codes in a backup from before keys had names. */
const UNNAMED = "backup";

const COLUMNS = ["item", "platform", "country", "address", "start", "end", "shape", "flags"] as const;

export function writeTrail(l: TrailLedger): Record<string, unknown> {
	const out: Record<string, unknown> = { ...l, ts: Array.from(l.ts), ms: Array.from(l.ms) };
	for (const c of COLUMNS) out[c] = Array.from(l[c]);
	return out;
}

/** 2100: far enough for any clock, and nothing a date can't hold. */
const LATEST = Date.UTC(2100, 0, 1);
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f]/g;
const text = (v: unknown, max: number): string =>
	typeof v === "string" ? v.replace(CONTROL, " ").trim().slice(0, max) : "";
const KINDS = new Set(["track", "episode", "audiobook", "other"]);
const PREFIX = /^(\d{1,3}\.\d{1,3}|[0-9a-f]{1,4}(:[0-9a-f]{1,4})?)$/;

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texts = (v: unknown, max: number, ok = /^/): string[] =>
	list(v).map((x) => {
		const s = text(x, max);
		return ok.test(s) ? s : "";
	});

/** The entries of a backup, or null when there are none or they don't fit together. */
export function readTrail(v: unknown): TrailLedger | null {
	if (!v || typeof v !== "object" || (v as { v?: unknown }).v !== 1) return null;
	const o = v as Record<string, unknown>;
	const n = list(o.ts).length;
	if (n === 0 || n > MAX_ENTRIES) return null;
	const lists = {
		items: list(o.items).map((x) => {
			const i = (x ?? {}) as Record<string, unknown>;
			const kind = KINDS.has(i.kind as string) ? (i.kind as TrailLedger["items"][number]["kind"]) : "other";
			return { kind, title: text(i.title, 160), by: text(i.by, 160), uri: text(i.uri, 160) };
		}),
		platforms: texts(o.platforms, 120),
		countries: texts(o.countries, 2, /^[A-Z]{2}$/),
		addresses: list(o.addresses).map((x, i) => {
			const a = (x ?? {}) as Record<string, unknown>;
			const prefix = text(a.prefix, 9);
			return {
				id: `${CODE}${text(a.id, 64) || i}`,
				prefix: PREFIX.test(prefix) ? prefix : "",
				v6: a.v6 === true,
				// Never without a name: these codes are not this browser's own.
				key: text(a.key, 40) || UNNAMED,
			};
		}),
		reasons: texts(o.reasons, 40, /^[a-z0-9][a-z0-9_-]*$/),
		shapes: texts(o.shapes, 1700, /^([A-Za-z_][A-Za-z0-9_]{0,39}(,|$))*$/),
	};
	const numbers = (name: string, ok: (x: number) => boolean): number[] | null => {
		const l = list(o[name]);
		return l.length === n && l.every((x) => typeof x === "number" && ok(x)) ? (l as number[]) : null;
	};
	const place = (name: string, max: number) => {
		const l = numbers(name, (x) => Number.isInteger(x) && x >= 0 && x <= max);
		return l && Uint32Array.from(l);
	};
	const ts = numbers("ts", (x) => x > 0 && x < LATEST);
	const ms = numbers("ms", (x) => x >= 0 && x < LATEST);
	const item = place("item", lists.items.length - 1);
	const platform = place("platform", lists.platforms.length - 1);
	const shape = place("shape", lists.shapes.length - 1);
	// In these four, 0 is "not there".
	const country = place("country", lists.countries.length);
	const address = place("address", lists.addresses.length);
	const start = place("start", lists.reasons.length);
	const end = place("end", lists.reasons.length);
	const flags = place("flags", 255);
	if (!ts || !ms || !item || !platform || !shape || !country || !address || !start || !end || !flags) return null;
	return {
		v: 1,
		ts: Float64Array.from(ts),
		ms: Float64Array.from(ms),
		...lists,
		item,
		platform,
		country,
		address,
		start,
		end,
		shape,
		flags,
	};
}
