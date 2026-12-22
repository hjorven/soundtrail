/** Device lanes by month. Expected months and plays are written out by hand from how the entries are made. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { type DataTrail, DataTrailCollector, type TrailDevice } from "../src/shared/io/data-trail";
import { importFile } from "../src/shared/io/import";
import { clearDataTrail, loadDataTrail, loadTrailWithMonths } from "../src/shared/storage/data-trail";
import { clearPlayEvents } from "../src/shared/storage/play-events";
import { v3Delete, v3Put } from "../src/shared/storage/v3-db";
import { axisOf, markAt, marksOf, piecesOf, stepMark } from "../src/web/ui/device-lanes-core";
import { at, entry, file } from "./helpers";

beforeEach(async () => {
	await clearPlayEvents();
	await clearDataTrail();
});

/** Year * 12 + month, January is 0. */
const M = (y: number, m: number) => y * 12 + m - 1;
let song = 0;
const on = (platform: string, ...times: number[]) =>
	times.map((ts) => entry(ts - 60_000, `S${song++}`, "A", 60_000, { platform }));
const count = (rows: ReturnType<typeof entry>[]): DataTrail => {
	const c = new DataTrailCollector();
	c.add(rows);
	const t = c.finish(1);
	assert.ok(t);
	return t;
};
const device = (t: DataTrail, family: string): TrailDevice => {
	const d = t.devices.find((x) => x.family === family);
	assert.ok(d);
	return d;
};

test("lanes: two plays years apart are two pieces, not one bar", () => {
	const t = count(on("ios", at(2021, 3, 4, 12), at(2026, 5, 6, 12)));
	assert.deepEqual(device(t, "ios").months, [
		[M(2021, 3), 1],
		[M(2026, 5), 1],
	]);
	assert.deepEqual(piecesOf(device(t, "ios")), [
		[M(2021, 3), M(2021, 3)],
		[M(2026, 5), M(2026, 5)],
	]);
	// March 2021 to May 2026, both included.
	assert.deepEqual(axisOf(t), { from: M(2021, 3), count: 63 });
});

test("lanes: a month begins at local midnight, and months run on over New Year", () => {
	const rows = on(
		"ios",
		at(2023, 11, 30, 23, 59),
		at(2023, 12, 1, 0, 1),
		at(2023, 12, 31, 23, 59),
		at(2024, 1, 1, 0, 1),
	);
	const late = on("ios", at(2024, 3, 31, 23, 59), at(2024, 4, 1, 0, 1));
	const d = device(count([...late, ...rows]), "ios");
	assert.deepEqual(d.months, [
		[M(2023, 11), 1],
		[M(2023, 12), 2],
		[M(2024, 1), 1],
		[M(2024, 3), 1],
		[M(2024, 4), 1],
	]);
	assert.deepEqual(piecesOf(d), [
		[M(2023, 11), M(2024, 1)],
		[M(2024, 3), M(2024, 4)],
	]);
});

/** iPhone: Jan 2020 (2), Feb 2020 (1), Oct 2020 (1). Windows: Sep 2020 (1). In all twelve months from Jan to Dec. */
const two = () =>
	count([
		...on("ios", at(2020, 1, 5), at(2020, 1, 6), at(2020, 2, 5), at(2020, 10, 5)),
		...on("windows", at(2020, 9, 5)),
		...on("osx", at(2020, 12, 5)),
	]);

test("lanes: pointing at a gap reads the nearer month, and the keys jump over it", () => {
	const t = two();
	assert.deepEqual(
		t.devices.map((d) => d.family),
		["ios", "windows", "mac"],
	);
	const marks = marksOf(t.devices);
	assert.deepEqual(
		marks.map((m) => [m.lane, m.month - M(2020, 1), m.plays]),
		[
			[0, 0, 2],
			[0, 1, 1],
			[0, 9, 1],
			[1, 8, 1],
			[2, 11, 1],
		],
	);
	// 120 px for twelve months: ten each. The gap from 20 to 90 has its middle at 55.
	const read = (lane: number, x: number) => markAt(marks, lane, x, 120, axisOf(t), null);
	assert.deepEqual(
		[read(0, 5), read(0, 15), read(0, 54), read(0, 56), read(0, 119), read(1, 0), read(2, 0)],
		[0, 1, 1, 2, 2, 3, 4],
	);

	const step = (key: string, i: number) => stepMark(marks, key, i);
	assert.deepEqual(
		[step("ArrowRight", 1), step("ArrowRight", 2), step("ArrowLeft", 2), step("ArrowLeft", 0)],
		[2, 2, 1, 0],
	);
	assert.deepEqual([step("Home", 2), step("End", 0), step("Home", 3), step("Tab", 0)], [0, 2, 3, null]);
	// Down from January leads to September, the only month there; up from there to October, the nearest.
	assert.deepEqual([step("ArrowDown", 0), step("ArrowUp", 3), step("ArrowUp", 0), step("ArrowDown", 4)], [3, 2, 0, 4]);
});

test("lanes: a trail without months stays readable, with one bar and one value per device", () => {
	const t = two();
	for (const d of t.devices) d.months = undefined;
	assert.deepEqual(piecesOf(device(t, "ios")), [[M(2020, 1), M(2020, 10)]]);
	assert.deepEqual(marksOf(t.devices)[0], { lane: 0, month: M(2020, 10), plays: 4 });
	assert.deepEqual(axisOf(t), { from: M(2020, 1), count: 12 });
});

/** Makes the saved trail one from before months were counted. */
async function forgetMonths(rules?: number): Promise<void> {
	const t = await loadDataTrail();
	assert.ok(t);
	await v3Put("meta", { ...t, rules, devices: t.devices.map(({ months, ...d }) => d) }, "data-trail");
}
const history = () =>
	file("Streaming_History_Audio_2020.json", on("ios", at(2020, 1, 5), at(2020, 1, 6), at(2020, 10, 5)));

test("lanes: a saved trail gets its months from the entries kept beside it, once", async () => {
	await importFile(history());
	const fresh = await loadDataTrail();
	await forgetMonths(2);
	const t = await loadTrailWithMonths();
	assert.deepEqual({ ...t, builtAt: 0 }, { ...fresh, builtAt: 0 });
	assert.deepEqual(t?.devices[0].months, [
		[M(2020, 1), 2],
		[M(2020, 10), 1],
	]);
	assert.deepEqual(await loadDataTrail(), t);
});

test("lanes: without those entries the trail stays as it was, and nothing comes back after deleting", async () => {
	await importFile(history());
	await forgetMonths();
	assert.equal((await loadTrailWithMonths())?.entries, 3);
	assert.equal((await loadTrailWithMonths())?.devices[0].months, undefined);
	await forgetMonths(2);
	await v3Delete("meta", "data-trail-entries");
	assert.equal((await loadTrailWithMonths())?.devices[0].months, undefined);

	await clearPlayEvents();
	await clearDataTrail();
	await importFile(history());
	await forgetMonths(2);
	const counting = loadTrailWithMonths();
	await clearDataTrail();
	await counting;
	assert.equal(await loadDataTrail(), null);
});
