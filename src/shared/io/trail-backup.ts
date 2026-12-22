/**
 * The data trail inside a backup file: the kept entries as plain lists. Addresses are in it only as
 * they are stored, cut and with a code in place of the rest; the key behind the codes can't leave
 * the browser. A backup comes from anywhere, so reading one checks every value, and an entry with
 * an impossible one costs only itself.
 */
import type { TrailLedger } from "./data-trail";
import { MAX_ENTRIES } from "./formats";
import { possiblePlay } from "./validate";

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

/** The readable entries of a backup, or null when there are none or its columns don't fit together. */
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
	// What a value may be at most; in country, address, start and end, 0 is "not there".
	const most = {
		item: lists.items.length - 1,
		platform: lists.platforms.length - 1,
		country: lists.countries.length,
		address: lists.addresses.length,
		start: lists.reasons.length,
		end: lists.reasons.length,
		shape: lists.shapes.length - 1,
		flags: 255,
	};
	const [ts, ms] = [list(o.ts), list(o.ms)];
	const columns = COLUMNS.map((name) => ({ from: list(o[name]), most: most[name] }));
	// A column of another length: nobody can say which value belongs to which entry.
	if (ms.length !== n || columns.some((c) => c.from.length !== n)) return null;
	const now = Date.now();
	const good: number[] = [];
	for (let i = 0; i < n; i++) {
		const [at, played] = [ts[i], ms[i]];
		if (typeof at !== "number" || typeof played !== "number" || !possiblePlay(at - played, played, now)) continue;
		if (
			columns.every((c) => Number.isInteger(c.from[i]) && (c.from[i] as number) >= 0 && (c.from[i] as number) <= c.most)
		)
			good.push(i);
	}
	if (good.length === 0) return null;
	const column = (name: (typeof COLUMNS)[number]) => Uint32Array.from(good, (i) => list(o[name])[i] as number);
	return {
		v: 1,
		ts: Float64Array.from(good, (i) => ts[i] as number),
		ms: Float64Array.from(good, (i) => ms[i] as number),
		...lists,
		item: column("item"),
		platform: column("platform"),
		country: column("country"),
		// An address that is none counts as not there.
		address: column("address").map((a) => (a && lists.addresses[a - 1].prefix ? a : 0)),
		start: column("start"),
		end: column("end"),
		shape: column("shape"),
		flags: column("flags"),
	};
}
