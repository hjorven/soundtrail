/** The data trail's counting. Expected numbers are written out by hand from how the entries are made. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { type DataTrail, DataTrailCollector, parsePlatform, type TrailLedger } from "../src/shared/io/data-trail";
import { readableModel } from "../src/shared/io/device-names";
import { buildJsonExport } from "../src/shared/io/export";
import { importFile, importFiles } from "../src/shared/io/import";
import { clearDataTrail, loadDataTrail } from "../src/shared/storage/data-trail";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { getV3Db, v3Get, v3Put } from "../src/shared/storage/v3-db";
import { at, entry, file, zip } from "./helpers";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

type Row = ReturnType<typeof entry>;
const count = (rows: Row[]): DataTrail => {
	const c = new DataTrailCollector();
	c.add(rows);
	const t = c.finish(1);
	assert.ok(t);
	return t;
};
const saved = async (): Promise<DataTrail> => {
	const t = await loadDataTrail();
	assert.ok(t);
	return t;
};
/** One play a day at the given hours, from one date to another (both included). */
function daily(from: [number, number, number], to: [number, number, number], hours: number[], country: string): Row[] {
	const out: Row[] = [];
	for (let i = 0; ; i++) {
		if (at(from[0], from[1], from[2] + i) > at(...to)) return out;
		for (const h of hours)
			out.push(entry(at(from[0], from[1], from[2] + i, h), `S${h}`, "A", 60_000, { conn_country: country }));
	}
}
const ymd = (ts: number) => {
	const d = new Date(ts);
	return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
};

/** Five years, 100 entries each: 20 addresses in all, 4 of them new every year, some shared by years. */
const years = [2020, 2021, 2022, 2023, 2024].map((y, n) =>
	Array.from({ length: 100 }, (_, i) =>
		entry(at(y, 1, 1 + i, 12), `Song ${i % 7}`, "A", 60_000 + i, {
			ip_addr: `192.0.${n}.${i % 4}`,
			platform: i % 2 ? "iOS 17.4 (iPhone14,5)" : "Windows 11 (10.0.22631; x64)",
			reason_end: i % 7 === 0 ? "fwdbtn" : "trackdone",
			incognito_mode: i % 10 === 0,
			conn_country: i >= 50 && i < 55 ? "FR" : "DE",
		}),
	),
);
const yearFile = (n: number, name = `Streaming_History_Audio_${2020 + n}.json`) => file(name, years[n]);

test("data trail: a file picked twice counts once, and so does a zip with a file out of it", async () => {
	await importFiles([yearFile(0), yearFile(0, "Streaming_History_Audio_2020 (1).json"), yearFile(1)]);
	assert.deepEqual([(await saved()).entries, (await saved()).ips.distinct], [200, 8]);
	const whole = zip(years.map((rows, n) => [`Streaming_History_Audio_${2020 + n}.json`, JSON.stringify(rows)]));
	await importFiles([file("my.zip", whole), yearFile(2)]);
	const t = await saved();
	assert.deepEqual([t.entries, t.ips.distinct, t.incognito.yes, t.journeyCount], [500, 20, 50, 5]);
	// 15 of 100 entries a year end with "next".
	assert.deepEqual(t.ends, [
		["trackdone", 425],
		["fwdbtn", 75],
	]);
});

test("data trail: files one after another, in any order, equal all at once", async () => {
	await importFiles([0, 1, 2, 3, 4].map((n) => yearFile(n)));
	const once = await saved();
	await clearPlayEvents();
	await clearDataTrail();
	for (const n of [4, 0, 2, 1, 3]) assert.equal((await importFile(yearFile(n))).trail, true);
	const parts = await saved();
	assert.equal(parts.entries, 500);
	assert.deepEqual({ ...parts, builtAt: 0 }, { ...once, builtAt: 0 });
});

test("data trail: titles from private sessions stay out of every open list", () => {
	const start = at(2024, 5, 1, 10);
	const secret = [0, 1, 2, 3, 4].map((i) =>
		entry(start + i * 60_000, "Secret", "Hidden", 9_000, { reason_end: "fwdbtn", incognito_mode: true }),
	);
	// Four times in the open, three of them ended with "next"; twice in private.
	const both = [0, 1, 2, 3, 4, 5].map((i) =>
		entry(start + 3_600_000 + i * 60_000, "Both", "A", 9_000, {
			reason_end: i === 3 ? "trackdone" : "fwdbtn",
			incognito_mode: i > 3,
		}),
	);
	const t = count([...secret, ...both]);
	assert.deepEqual(t.nexted, [{ title: "Both", by: "A", plays: 4, nexted: 3 }]);
	assert.ok(!t.samples.some((s) => s.title === "Secret"));
	assert.deepEqual(
		t.private.top.map((x) => [x.title, x.plays]),
		[
			["Secret", 5],
			["Both", 2],
		],
	);
});

test("data trail: a move makes the new country home", () => {
	const t = count([
		...daily([2022, 1, 1], [2024, 5, 31], [9, 10, 11, 12], "DE"),
		...daily([2024, 6, 1], [2026, 11, 30], [9, 10, 11], "AT"),
	]);
	assert.equal(t.journeyCount, 0);
	assert.deepEqual(
		t.homes?.map((h) => [h.code, ymd(h.from), ymd(h.to)]),
		[
			["DE", [2022, 1, 1], [2024, 5, 31]],
			["AT", [2024, 6, 1], [2026, 11, 30]],
		],
	);
});

test("data trail: ten weeks abroad are a journey, not a move", () => {
	const t = count([
		...daily([2023, 1, 1], [2023, 5, 31], [9, 20], "DE"),
		...daily([2023, 6, 1], [2023, 8, 9], [9, 13, 20], "PT"),
		...daily([2023, 8, 10], [2023, 12, 31], [9, 20], "DE"),
	]);
	assert.deepEqual(
		t.homes?.map((h) => h.code),
		["DE"],
	);
	assert.deepEqual(
		t.journeys.map((j) => [j.stops, ymd(j.from), ymd(j.to), j.plays]),
		[[["PT"], [2023, 6, 1], [2023, 8, 9], 210]],
	);
});

test("data trail: a play through the home country doesn't end a journey", () => {
	const hours = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
	const abroad = hours.filter((h) => h < 11 || h > 17);
	const t = count([
		...daily([2026, 5, 1], [2026, 6, 9], hours, "DE"),
		// Hotel wifi in Austria morning and evening, mobile data that shows up as Germany by day.
		...daily([2026, 6, 10], [2026, 6, 16], abroad, "AT"),
		...daily([2026, 6, 10], [2026, 6, 16], [11, 12, 13, 14, 15, 16, 17], "DE"),
		...daily([2026, 6, 17], [2026, 7, 31], hours, "DE"),
	]);
	assert.deepEqual(
		t.journeys.map((j) => [ymd(j.from), ymd(j.to), j.plays]),
		[[[2026, 6, 10], [2026, 6, 16], 56]],
	);
});

test("data trail: a connection that jumps abroad once a day is no year-long journey", () => {
	const t = count([
		...daily([2025, 1, 1], [2025, 12, 31], [8, 9, 10, 11, 12, 18, 19], "DE"),
		...daily([2025, 1, 1], [2025, 12, 31], [22], "US"),
	]);
	assert.equal(t.journeyCount, 0);
});

test("data trail: days are counted in local time", () => {
	const night = [0, 40, 80, 120].map((m) =>
		entry(at(2026, 8, 3, 21, 30 + m), "N", "A", 60_000 + m, { conn_country: "PL" }),
	);
	// 21:30, 22:10, 22:50 and 23:30 are one local day, also where UTC is already on the next.
	assert.equal(count(night).countries[0].days, 1);
	const late = [0, 60].map((m) => entry(at(2026, 8, 3, 23, 30 + m), "N", "A", 60_000, { conn_country: "PL" }));
	assert.equal(count(late).countries[0].days, 2);
});

test("data trail: model names", () => {
	const cases = [
		["Android OS 8.0.0 API 26 (motorola, moto g(6) plus)", "android", "motorola moto g(6) plus"],
		["Android OS 13 API 33 (Amazon, Echo Show)", "speaker", "Amazon Echo Show"],
		["Partner amazon_salmon Amazon;Echo_Dot;;tpapi", "speaker", "Amazon Echo Dot"],
		["Partner denon_avrs_2016 Denon;AVR-X2300W", "speaker", "Denon AVR-X2300W"],
		["iOS 17.4 (iPhone14,5)", "ios", "iPhone14,5"],
		["Android-tablet OS 9 API 28 (samsung, SM-T510)", "android", "samsung SM-T510"],
	];
	for (const [raw, family, model] of cases) {
		const p = parsePlatform(raw);
		assert.deepEqual([p.family, p.model], [family, model], raw);
	}
	assert.equal(readableModel("iPhone14,5"), "iPhone 13");
	assert.equal(readableModel("iPhone10,4"), "iPhone 8");
	assert.equal(readableModel("samsung SM-S918B"), "Samsung Galaxy S23 Ultra");
	assert.equal(readableModel("iPhone99,1"), "iPhone99,1");
	assert.equal(readableModel("samsung SM-T510"), "samsung SM-T510");
});

/** A trail as the version before saved it: no rules, no entries behind it. */
async function saveOld(rows: Row[], entries = rows.length): Promise<void> {
	const { rules, homes, ...old } = count(rows);
	await v3Put("meta", { ...old, entries }, "data-trail");
}

test("data trail: one saved earlier stays until the new imports cover it", async () => {
	await saveOld(years.flat());
	assert.equal((await saved()).entries, 500);
	// Two years and even the first and last don't cover it.
	await importFile(yearFile(4));
	await importFile(yearFile(0));
	assert.deepEqual([(await saved()).entries, (await saved()).rules], [500, undefined]);
	for (const n of [1, 2, 3]) await importFile(yearFile(n));
	assert.deepEqual([(await saved()).entries, (await saved()).rules], [500, 2]);
});

test("data trail: a clean import repairs one that had counted a file twice", async () => {
	await saveOld(years.flat(), 700);
	await importFiles([0, 1, 2, 3, 4].map((n) => yearFile(n)));
	assert.equal((await saved()).entries, 500);
});

test("data trail: the entries kept hold no whole address, and deleting removes them", async () => {
	await importFile(yearFile(3));
	const ledger = await v3Get<{ addresses: { id: string; prefix: string }[] }>("meta", "data-trail-entries");
	assert.equal(ledger?.addresses.length, 4);
	for (const a of ledger?.addresses ?? []) {
		assert.equal(a.prefix, "192.0");
		assert.match(a.id, /^[A-Za-z0-9+/]{16}$/);
	}
	await clearDataTrail();
	const db = await getV3Db();
	const keys = await new Promise<IDBValidKey[]>((resolve) => {
		const r = db.transaction("meta").objectStore("meta").getAllKeys();
		r.onsuccess = () => resolve(r.result);
	});
	assert.deepEqual(
		keys.filter((k) => String(k).startsWith("data-trail")),
		[],
	);
});

/** Backs up what is there and empties the browser: the key for the address codes is gone with it. */
async function backupAndDelete(change: (backup: { trail: { addresses: { key?: string }[] } }) => void = () => {}) {
	const backup = JSON.parse(JSON.stringify(await buildJsonExport()));
	change(backup);
	await clearPlayEvents();
	await clearDataTrail();
	return file("backup.json", backup);
}
const addresses = async () => {
	const { ips } = await saved();
	return [ips.distinct, ips.atMost ?? false, ips.networks.reduce((n, net) => n + net.addresses, 0)];
};

test("data trail: a backup and then the newer whole export count each address once", async () => {
	// 2020 and 2021 have 4 addresses each. The backup holds both, the export 2020 to 2022: 12 in all.
	const newer = zip([0, 1, 2].map((n) => [`Streaming_History_Audio_${2020 + n}.json`, JSON.stringify(years[n])]));
	const steps: [string, (backup: ReturnType<typeof file>, whole: ReturnType<typeof file>) => Promise<unknown>][] = [
		["backup first", async (b, w) => [await importFile(b), await importFile(w)]],
		["export first", async (b, w) => [await importFile(w), await importFile(b)]],
		["together, backup first", (b, w) => importFiles([b, w])],
		["together, export first", (b, w) => importFiles([w, b])],
		["backup twice", async (b, w) => [await importFile(b), await importFile(w), await importFile(b)]],
	];
	for (const [name, run] of steps)
		for (const named of [true, false]) {
			await clearPlayEvents();
			await clearDataTrail();
			await importFiles([yearFile(0), yearFile(1)]);
			const backup = await backupAndDelete((b) => {
				// Backups from before keys had names.
				if (!named) for (const a of b.trail.addresses) delete a.key;
			});
			await run(backup, file("my.zip", newer));
			assert.equal((await saved()).entries, 300);
			assert.deepEqual(await addresses(), [12, false, 12], `${name}, ${named ? "named" : "old"} backup`);
		}
});

test("data trail: a trail that already counted addresses twice is repaired by the whole export", async () => {
	const same = (n: number) => years[n].map((r, i) => ({ ...r, ip_addr: `192.0.2.${i % 4}` }));
	await importFile(file("a.json", same(0)));
	await importFile(await backupAndDelete());
	await importFile(file("b.json", same(1)));
	// As kept before codes had a key's name.
	const ledger = await v3Get<{ addresses: { key?: string }[] }>("meta", "data-trail-entries");
	for (const a of ledger?.addresses ?? []) delete a.key;
	await v3Put("meta", ledger, "data-trail-entries");
	assert.equal(ledger?.addresses.length, 8);
	await importFiles([file("a.json", same(0)), file("b.json", same(1))]);
	assert.deepEqual(await addresses(), [4, false, 4]);
});

test("data trail: without an entry in common the number of addresses is only an upper limit", async () => {
	const same = (n: number) => years[n].map((r, i) => ({ ...r, ip_addr: `192.0.2.${i % 4}` }));
	await importFile(file("a.json", same(0)));
	await importFile(await backupAndDelete());
	assert.deepEqual(await addresses(), [4, false, 4], "a backup alone is exact");
	await importFile(file("b.json", same(1)));
	assert.deepEqual(await addresses(), [8, true, 8]);
	// The next backup says so too.
	await importFile(await backupAndDelete());
	assert.deepEqual(await addresses(), [8, true, 8]);
	// The file the backup was made from settles it.
	await importFiles([file("a.json", same(0)), file("b.json", same(1))]);
	assert.deepEqual(await addresses(), [4, false, 4]);
});

test("data trail: one odd entry doesn't join two addresses, and none can make it loop", () => {
	const row = (i: number, ip: string) => entry(at(2024, 1, 1 + i), `S${i}`, "A", 60_000, { ip_addr: ip });
	const ledger = (rows: Row[], key: string, id: (id: string) => string = (s) => `${key}-${s}`) => {
		const c = new DataTrailCollector();
		c.add(rows);
		const l = c.entries();
		assert.ok(l);
		return { ...l, addresses: l.addresses.map((a) => ({ ...a, id: id(a.id), key })) };
	};
	const [a, b] = ["192.0.2.1", "192.0.2.2"];
	const kept = [a, a, a, b, b, b].map((ip, i) => row(i, ip));
	const c = new DataTrailCollector("own");
	c.addLedger(ledger(kept, "other"));
	// The last entry carries the wrong address.
	c.addLedger(ledger([...kept.slice(0, 5), row(5, a)], "own"));
	assert.deepEqual([c.finish(1)?.ips.distinct, c.finish(1)?.ips.atMost], [2, undefined]);

	const swap = new DataTrailCollector("own");
	swap.addLedger(ledger([row(0, a)], "x", () => "1"));
	swap.addLedger(ledger([row(1, a)], "own", () => "2"));
	swap.addLedger(ledger([row(0, a)], "own", () => "2"));
	swap.addLedger(ledger([row(1, a)], "x", () => "1"));
	assert.equal(swap.finish(1)?.ips.distinct, 1);
});

/** What a broken or forged file can hold: each breaks one limit of the plays. */
const impossible = (): Row[] => {
	const good = (extra: object) => entry(at(2023, 6, 1, 12), "Odd", "A", 60_000, extra);
	return [
		good({ ts: "9999-01-01T00:00:00Z" }),
		good({ ts: "2100-06-01T00:00:00Z" }),
		good({ ts: "1999-06-01T00:00:00Z" }),
		good({ ts: new Date(Date.now() + 3 * 86_400_000).toISOString() }),
		good({ ms_played: 1e300 }),
		good({ ms_played: -5 }),
		good({ ms_played: 25 * 3_600_000 }),
	];
};
const eighty = Array.from({ length: 80 }, (_, i) => entry(at(2023, 1, 1 + i, 12), `S${i % 9}`, "A", 60_000));
const backupText = async () => JSON.stringify(await buildJsonExport());

test("data trail: an impossible date or length costs only its own entry, and a backup keeps the rest", async () => {
	const r = await importFile(file("Streaming_History_Audio_2023.json", [...eighty, ...impossible()]));
	assert.equal(r.imported, 80);
	const t = await saved();
	assert.deepEqual([t.entries, t.ms], [80, 80 * 60_000]);
	assert.deepEqual(
		[ymd(t.first), ymd(t.last)],
		[
			[2023, 1, 1],
			[2023, 3, 21],
		],
	);

	const backup = await backupText();
	await clearPlayEvents();
	await clearDataTrail();
	const back = await importFile(file("backup.json", backup));
	assert.deepEqual([back.trail, back.trailUnread], [true, undefined]);
	assert.deepEqual({ ...(await saved()), builtAt: 0 }, { ...t, builtAt: 0 });
});

test("data trail: a backup with a bad entry in it loses that one and says so", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", eighty));
	const backup = JSON.parse(await backupText());
	const restore = async (change: (trail: Record<string, unknown[]>) => unknown) => {
		const copy = structuredClone(backup);
		change(copy.trail);
		await clearPlayEvents();
		await clearDataTrail();
		const r = await importFile(file("backup.json", copy));
		return [r.trailUnread, (await loadDataTrail())?.entries];
	};
	const year9999 = Date.UTC(9999, 0, 1);
	assert.deepEqual(await restore((x) => x.ts.splice(3, 1, year9999)), [1, 79]);
	assert.deepEqual(await restore((x) => [x.ms.splice(0, 2, 1e300, -1), x.country.splice(2, 1, 99)]), [3, 77]);
	assert.deepEqual(await restore((x) => x.ms.pop()), ["all", undefined]);
	// An address that is none is "not recorded", not an empty network.
	assert.deepEqual(await restore((x) => x.addresses.splice(0, 1, { id: "a", prefix: "evil" })), [undefined, 80]);
	assert.equal((await saved()).ips.distinct, 0);
});

test("data trail: one saved with an impossible entry is put right by the next import", async () => {
	await importFile(file("Streaming_History_Audio_2023.json", eighty));
	const [ledger, totals] = [await v3Get<TrailLedger>("meta", "data-trail-entries"), await saved()];
	assert.ok(ledger);
	// As an earlier version kept it: the last entry in the year 9999, counted in the totals.
	const far = Date.UTC(9999, 0, 1);
	ledger.ts[79] = far;
	await v3Put("meta", ledger, "data-trail-entries");
	await v3Put("meta", { ...totals, last: far }, "data-trail");
	await importFile(file("Streaming_History_Audio_2023.json", eighty.slice(0, 5)));
	const t = await saved();
	assert.deepEqual([t.entries, ymd(t.last)], [79, [2023, 3, 20]]);

	// The same from before entries were kept.
	const { rules: _, ...old } = { ...totals, last: far, entries: 200 };
	await clearDataTrail();
	await v3Put("meta", old, "data-trail");
	await importFile(file("Streaming_History_Audio_2023.json", eighty));
	assert.equal((await saved()).entries, 80);
});
