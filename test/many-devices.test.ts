/**
 * The devices of the data trail: more than the list holds, months after a change of time zone, and the
 * years over the lanes. Expected numbers are written out by hand from how the entries are made.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { type DataTrail, DataTrailCollector } from "../src/shared/io/data-trail";
import { importFile } from "../src/shared/io/import";
import { clearDataTrail, loadDataTrail, loadTrailWithMonths } from "../src/shared/storage/data-trail";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { v3Delete, v3Put } from "../src/shared/storage/v3-db";
import { axisOf, cutTo, monthStart, namedDevices, spanOf, yearTicks } from "../src/web/ui/device-lanes-core";
import { at, entry, file } from "./helpers";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

type Row = ReturnType<typeof entry>;
let minute = 0;
const on = (platform: string, plays: number): Row[] =>
	Array.from({ length: plays }, () =>
		entry(at(2024, 3, 1) + minute++ * 60_000, `S${minute}`, "A", 30_000, { platform }),
	);
const count = (rows: Row[]): DataTrail => {
	const c = new DataTrailCollector();
	c.add(rows);
	const t = c.finish(1);
	assert.ok(t);
	return t;
};
const model = (i: number) => `Android OS 13 API 33 (Maker, Phone ${i})`;
const SYSTEMS = ["windows", "osx", "linux", "playstation", "xbox"];
/** 47 devices: 42 phones with a model (2 plays each), 5 that only name the system (9 each), and 1 play without either. */
const many = () => [
	...Array.from({ length: 42 }, (_, i) => on(model(i), 2)).flat(),
	...SYSTEMS.flatMap((s) => on(s, 9)),
	...on("", 1),
];

test("devices: the models are counted over all of them, not over the forty that are listed", () => {
	const t = count(many());
	assert.deepEqual([t.deviceCount, t.namedCount, namedDevices(t), cutTo(t)], [47, 42, 42, 40]);
	// Forty devices, and the lane for entries without one, which is the smallest of all.
	assert.equal(t.devices.length, 41);
	assert.deepEqual(
		t.devices.slice(0, 5).map((d) => d.plays),
		[9, 9, 9, 9, 9],
	);
	assert.equal(t.devices[40].family, "unknown");
	const few = count([...on(model(1), 3), ...on("ios", 2)]);
	assert.deepEqual([few.deviceCount, few.namedCount, cutTo(few)], [2, 1, null]);
	const exact = count(Array.from({ length: 40 }, (_, i) => on(model(i), 1)).flat());
	assert.deepEqual([exact.namedCount, cutTo(exact)], [40, null]);
});

/** Makes the saved trail one from before all models were counted: forty lanes, and no total. */
async function forgetTotal(): Promise<void> {
	const t = await loadDataTrail();
	assert.ok(t);
	const { namedCount, ...old } = t;
	await v3Put("meta", { ...old, devices: t.devices.slice(0, 40) }, "data-trail");
}

test("devices: a trail saved earlier is counted again from its entries, or names no number", async () => {
	await importFile(file("Streaming_History_Audio_2024.json", many()));
	await forgetTotal();
	const t = await loadTrailWithMonths();
	assert.deepEqual([t && namedDevices(t), t?.deviceCount, t?.devices.length], [42, 47, 41]);
	assert.deepEqual(await loadDataTrail(), t);

	await forgetTotal();
	await v3Delete("meta", "data-trail-entries");
	const alone = await loadTrailWithMonths();
	assert.ok(alone);
	assert.deepEqual([namedDevices(alone), alone.deviceCount, cutTo(alone)], [null, 47, 40]);
});

test("devices: a trail saved earlier with few devices still names how many have a model", () => {
	const { namedCount, ...old } = count([...on(model(1), 3), ...on(model(2), 3), ...on("ios", 2), ...on("", 1)]);
	assert.deepEqual([namedDevices(old), cutTo(old)], [2, null]);
});

test("devices: the words name the months of the lane, also when it was counted in another time zone", () => {
	const t = count(on("ios", 2));
	// Counted where it was December already, read where the same plays are the last minutes of November.
	const [first, last] = [at(2023, 11, 30, 23), at(2025, 11, 30, 23)];
	const [from, to] = [2023 * 12 + 11, 2025 * 12 + 11];
	const moved = {
		...t.devices[0],
		first,
		last,
		months: [
			[from, 1],
			[to, 1],
		] as [number, number][],
	};
	assert.deepEqual(spanOf(moved), [at(2023, 12, 1), at(2025, 12, 1)]);
	assert.equal(monthStart(to), at(2025, 12, 1));
	const axis = axisOf({ first, last, devices: [moved] });
	assert.equal(axis.from + axis.count - 1, to);
	assert.deepEqual(spanOf({ ...moved, months: undefined }), [first, last]);
});

test("devices: the years over the lanes never overlap, and the only other year wins over the first", () => {
	const M = (y: number, m: number) => y * 12 + m - 1;
	// October 2025 to December 2026 on a phone: 2026 begins 3/15 of 250 px in, at 50. No room for "2025" beside it.
	assert.deepEqual(yearTicks({ from: M(2025, 10), count: 15 }, 250), { first: false, ticks: [[2026, 50]] });
	// Twice as wide there is.
	assert.deepEqual(yearTicks({ from: M(2025, 10), count: 15 }, 500), { first: true, ticks: [[2026, 100]] });
	// March 2024 to December 2026 over 340 px, ten a month: 2025 at 100, 2026 at 220.
	const axis = { from: M(2024, 3), count: 34 };
	assert.deepEqual(yearTicks(axis, 340), {
		first: true,
		ticks: [
			[2025, 100],
			[2026, 220],
		],
	});
	// With a font twice as large "2024" and "2025" would touch; the newest year keeps its place.
	assert.deepEqual(yearTicks(axis, 340, 32), { first: true, ticks: [[2026, 220]] });
	// January 2022 to January 2026, seven pixels a month: "2026" at 336 of 343 would stick out on the right.
	assert.deepEqual(yearTicks({ from: M(2022, 1), count: 49 }, 343), {
		first: true,
		ticks: [
			[2023, 84],
			[2024, 168],
			[2025, 252],
		],
	});
	// One year has one label, also before the width is known.
	assert.deepEqual(yearTicks({ from: M(2026, 1), count: 5 }, 300), { first: true, ticks: [] });
	assert.deepEqual(yearTicks(axis, 0), { first: true, ticks: [] });
});

test("devices: two codes from different networks stay two addresses, also for the same entry", () => {
	const rows = (key: string, ip: string) => {
		const c = new DataTrailCollector();
		c.add([
			entry(at(2024, 1, 1), "S", "A", 60_000, { ip_addr: ip }),
			entry(at(2024, 1, 2), key, "A", 60_000, { ip_addr: ip }),
		]);
		const l = c.entries();
		assert.ok(l);
		return { ...l, addresses: l.addresses.map((a) => ({ ...a, id: `${key}-${a.id}`, key })) };
	};
	const distinct = (ip: string) => {
		const c = new DataTrailCollector("own");
		c.addLedger(rows("own", "192.0.2.1"));
		c.addLedger(rows("other", ip));
		return c.finish(1)?.ips.distinct;
	};
	assert.equal(distinct("192.0.2.1"), 1);
	assert.equal(distinct("198.51.100.1"), 2);
});
