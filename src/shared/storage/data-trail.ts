/**
 * Where the data trail lives, in v3's `meta` store: the totals the page shows,
 * the entries behind them (the ledger, so files can be imported one after
 * another), and the key for the address codes. A backup file takes the entries
 * along, never the key. "Reset" removes all of it with the database.
 */
import {
	type DataTrail,
	DataTrailCollector,
	hasDeviceTotals,
	isDataTrail,
	isTrailLedger,
	type TrailLedger,
} from "../io/data-trail";
import { pacer } from "../io/pause";
import { CODE } from "../io/trail-backup";
import { possiblePlay } from "../io/validate";
import { withLock } from "./idb";
import { v3Delete, v3Get, v3Put } from "./v3-db";

const KEY = "data-trail";
const LEDGER = "data-trail-entries";
const CODE_KEY = "data-trail-key";

export async function loadDataTrail(): Promise<DataTrail | null> {
	const v = await v3Get<unknown>("meta", KEY).catch(() => undefined);
	return isDataTrail(v) ? v : null;
}

/** This browser's key for the address codes. The browser uses it but never hands it out, not even to this app. */
async function codeKey(): Promise<CryptoKey> {
	const had = await v3Get<unknown>("meta", CODE_KEY);
	if (had instanceof CryptoKey) return had;
	const key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	await v3Put("meta", key, CODE_KEY);
	return key;
}

const text = new TextEncoder();
async function codeOf(key: CryptoKey, value: string): Promise<string> {
	const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, text.encode(value)));
	return btoa(String.fromCharCode(...mac.subarray(0, 12)));
}

/**
 * Puts a code in place of every whole address: the same address gives the
 * same code, so the next file's addresses can be compared with this one's.
 * Where the browser can't do that, each import gets codes of its own. Whole
 * addresses are never kept. `own` names the key: a code too, which says nothing
 * about the key itself. Codes from a backup keep the name of theirs; the
 * collector finds out which of them mean an address of this browser.
 */
async function withCodes(ledger: TrailLedger): Promise<{ added: TrailLedger; own: string }> {
	const key = await codeKey().catch(() => null);
	const once = `${Date.now()}-${Math.random()}`;
	const own = key ? await codeOf(key, "name of this key") : once;
	const code = async (id: string, i: number) => {
		// From a backup: a code already.
		if (id.startsWith(CODE)) return id.slice(CODE.length);
		return key ? codeOf(key, id) : `${once}-${i}`;
	};
	const addresses: TrailLedger["addresses"] = [];
	for (let i = 0; i < ledger.addresses.length; i += 500) {
		const part = ledger.addresses.slice(i, i + 500);
		addresses.push(
			...(await Promise.all(part.map(async (a, n) => ({ ...a, id: await code(a.id, i + n), key: a.key ?? own })))),
		);
	}
	return { added: { ...ledger, addresses }, own };
}

/** Days with plays, by country, in UTC: how trails saved before the ledger counted them. */
function utcDays(l: TrailLedger): Map<string, number> {
	const days = new Set<string>();
	for (let i = 0; i < l.ts.length; i++)
		if (l.country[i]) days.add(`${l.countries[l.country[i] - 1]}|${Math.floor(l.ts[i] / 86_400_000)}`);
	const out = new Map<string, number>();
	for (const d of days) out.set(d.slice(0, 2), (out.get(d.slice(0, 2)) ?? 0) + 1);
	return out;
}

/**
 * Whether the entries reach as far as a trail saved before they were kept.
 * Its number of entries says nothing, because a file picked twice was counted
 * twice; its dates, its addresses and its days per country are right either way.
 */
function covers(l: TrailLedger, fresh: DataTrail, old: DataTrail): boolean {
	// It counted an entry from an impossible date: no import can reach that far.
	if (!possiblePlay(old.first, 0) || !possiblePlay(old.last, 0)) return true;
	if (fresh.first > old.first || fresh.last < old.last || fresh.ips.distinct < old.ips.distinct) return false;
	const days = utcDays(l);
	return old.countries.every((c) => (days.get(c.code) ?? 0) >= c.days);
}

/**
 * Adds an import to what is there, each entry once, and saves the new totals.
 * A trail from before entries were kept can't be added to: it stays on the
 * page until the imports since then cover what it covers.
 */
export function saveDataTrail(entries: TrailLedger): Promise<boolean> {
	return withLock("soundtrail-data-trail", () => merge(entries));
}

async function merge(entries: TrailLedger): Promise<boolean> {
	const old = await loadDataTrail();
	const { added, own } = await withCodes(entries);
	const kept = await v3Get<unknown>("meta", LEDGER).catch(() => undefined);
	const { all, totals } = await countAll(isTrailLedger(kept) ? [kept, added] : [added], own);
	const ledger = all.entries();
	if (!totals || !ledger) return false;
	// Without room for the entries the totals are still worth keeping.
	await v3Put("meta", ledger, LEDGER).catch(() => {});
	// Impossible entries counted in the old totals are gone from the new ones.
	const reaches = !old || (old.rules ? totals.entries + all.dropped >= old.entries : covers(ledger, totals, old));
	if (!reaches) return true;
	await v3Put("meta", totals, KEY);
	return true;
}

/** Counts entries with pauses, so the page stays usable. */
async function countAll(parts: TrailLedger[], own: string) {
	const all = new DataTrailCollector(own);
	const pause = pacer();
	for (const part of parts)
		for (let i = 0; i < part.ts.length; i += 1000) {
			all.addLedger(part, i, i + 1000);
			if (pause.due()) await pause.now();
		}
	const steps = all.steps();
	let step = steps.next();
	while (!step.done) {
		if (pause.due()) await pause.now();
		step = steps.next();
	}
	return { all, totals: step.value };
}

/**
 * The trail with the months of each device and how many name a model. One saved before those were counted
 * is counted again from its entries, once; where those aren't all there it
 * stays as it is, and only a new import can tell the months.
 */
export async function loadTrailWithMonths(): Promise<DataTrail | null> {
	const saved = await loadDataTrail();
	if (!saved || hasDeviceTotals(saved)) return saved;
	return withLock("soundtrail-data-trail", async () => {
		const { entries, trail } = await trailEntries();
		if (!entries || trail !== "whole") return loadDataTrail();
		const { own } = await withCodes({ ...entries, addresses: [] });
		const { totals } = await countAll([entries], own);
		// Deleted in the meantime, maybe in another tab: it must not come back.
		if (!totals || !(await loadDataTrail())) return null;
		await v3Put("meta", totals, KEY).catch(() => {});
		return totals;
	}).catch(() => saved);
}

/** "part": the page shows more than the entries hold, because it comes from an import before they were kept. */
export type TrailInBackup = "none" | "part" | "whole";

/** The entries for a backup, and whether they are all there is. */
export async function trailEntries(): Promise<{ entries: TrailLedger | null; trail: TrailInBackup }> {
	const [kept, totals] = await Promise.all([v3Get<unknown>("meta", LEDGER).catch(() => undefined), loadDataTrail()]);
	const entries = isTrailLedger(kept) ? kept : null;
	if (!totals) return { entries, trail: entries ? "whole" : "none" };
	const whole = !!totals.rules && !!entries && entries.ts.length >= totals.entries;
	return { entries, trail: whole ? "whole" : "part" };
}

export async function clearDataTrail(): Promise<void> {
	await v3Delete("meta", LEDGER);
	await v3Delete("meta", CODE_KEY);
	await v3Delete("meta", KEY);
}
