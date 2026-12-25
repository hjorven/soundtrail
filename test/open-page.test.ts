/**
 * A page that stays open says the same as one just loaded. Three rules: an answer is final only when it
 * was asked for up to the end that counts now, whoever asks up to the latest moment speaks for all, and
 * numbers go together only when they are from about the same time.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonId } from "../src/app/format";
import { type Entry, ensure, getEntry, health, invalidate, renew, subscribe } from "../src/app/query/cache";
import { periodWindow, type TimeSpan } from "../src/shared/providers/periods";
import { dataBeside, fitOf, isBehind, isFinal, type Part } from "../src/web/ui/data";
import { at } from "./helpers";

const MIN = 60_000;
const HOUR = 60 * MIN;
const quiet = async (prefix: string) => {
	const end = Date.now() + 10_000;
	do {
		assert.ok(Date.now() < end, "still not there after 10 s");
		await new Promise((r) => setTimeout(r, 5));
	} while (health((k) => k.startsWith(prefix)).pending);
};
const entry = (span: TimeSpan, fetchedAt: number): Entry => ({
	status: "success",
	refreshing: false,
	data: 1,
	span,
	fetchedAt,
});

test("asleep over midnight: what was asked for until 2 pm is not all of that day", () => {
	const day = at(2026, 12, 24);
	const next = at(2026, 12, 25);
	const morning = at(2026, 12, 25, 10);
	const half = entry({ start: day, end: at(2026, 12, 24, 14) }, morning);
	assert.equal(isFinal(half, morning, { start: day, end: next }), false);
	assert.equal(isFinal(entry({ start: day, end: next }, morning), morning, { start: day, end: next }), true);
});

test("yesterday up to this time of day moves on, last month doesn't", () => {
	const now = at(2026, 12, 23, 15, 5);
	const before = { start: at(2026, 12, 22), end: at(2026, 12, 22, 11, 5) };
	assert.equal(isFinal(entry(before, now), now, { ...before, end: at(2026, 12, 22, 15, 5) }), false);
	const { start, end } = periodWindow("last-month", now);
	assert.equal(isFinal(entry({ start, end }, now), now, { start, end }), true);
});

test("own numbers follow the time of day every five minutes, and once when the period is over", () => {
	const start = at(2026, 12, 23);
	const two = at(2026, 12, 23, 14);
	const counted = entry({ start, end: two }, two);
	assert.equal(isBehind(counted, { start, end: two + 4 * MIN }, two + 4 * MIN - 1), false);
	assert.equal(isBehind(counted, { start, end: two + 5 * MIN }, two + 5 * MIN - 1), true);
	const midnight = at(2026, 12, 24);
	const late = entry({ start, end: midnight - 2 * MIN }, midnight - 2 * MIN);
	assert.equal(isBehind(late, { start, end: midnight }, midnight + MIN), true);
	assert.equal(isBehind(entry({ start, end: midnight }, midnight), { start, end: midnight }, midnight + MIN), false);
	assert.equal(isBehind({ ...counted, data: undefined }, { start, end: midnight }, midnight), false);
});

test("of several blocks the one that asks up to the latest moment speaks for all", async () => {
	const key = "web:p1:all";
	const asks: string[] = [];
	const off = subscribe(key, () => {});
	const ask = (name: string, end: number) =>
		ensure(
			key,
			async () => asks.push(name),
			false,
			undefined,
			() => ({ span: { start: 0, end }, copySpan: () => null }),
		);
	const releases = [ask("moves on", 900)];
	await quiet(key);
	// It came last, but its time stands still.
	releases.push(ask("stands still", 500));
	asks.length = 0;
	invalidate((k) => k === key);
	await quiet(key);
	assert.deepEqual(asks, ["moves on"]);
	assert.equal(getEntry(key).span?.end, 900);
	releases[0]();
	asks.length = 0;
	invalidate((k) => k === key);
	await quiet(key);
	assert.deepEqual(asks, ["stands still"]);
	releases[1]();
	off();
});

test("own numbers are counted again without a word, unless an import comes in between", async () => {
	const key = "web:p2:sum";
	let end = 100;
	let answer = () => {};
	const seen: boolean[] = [];
	const off = subscribe(key, () => seen.push(getEntry(key).refreshing));
	const release = ensure(
		key,
		() => new Promise<number>((r) => (answer = () => r(end))),
		false,
		undefined,
		() => ({ span: { start: 0, end }, copySpan: () => null }),
	);
	answer();
	await quiet(key);
	end = 200;
	seen.length = 0;
	const behind = (k: string, e: Entry, asked: TimeSpan) => k === key && asked.end > (e.span?.end ?? 0);
	renew(behind);
	answer();
	await quiet(key);
	assert.equal(getEntry(key).data, 200);
	assert.deepEqual(seen, [false]);

	end = 300;
	renew(behind);
	invalidate(
		(k) => k === key,
		(k) => k === key,
	);
	assert.deepEqual([getEntry(key).superseded, getEntry(key).refreshing], [true, true]);
	answer();
	await new Promise((r) => setTimeout(r, 20));
	answer();
	await quiet(key);
	assert.deepEqual([getEntry(key).superseded, getEntry(key).refreshing], [false, false]);
	release();
	off();
});

test("a request from before the device woke up is followed by one up to now, at once", async () => {
	const key = "web:p3:sum";
	let end = 100;
	const answers: (() => void)[] = [];
	const off = subscribe(key, () => {});
	const release = ensure(
		key,
		() => {
			const until = end;
			return new Promise<number>((r) => answers.push(() => r(until)));
		},
		false,
		undefined,
		() => ({ span: { start: 0, end }, copySpan: () => null }),
	);
	end = 200;
	const behind = (k: string, e: Entry, asked: TimeSpan) => k === key && asked.end > (e.span?.end ?? 0);
	renew(behind);
	answers[0]();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(answers.length, 2);
	answers[1]();
	await quiet(key);
	assert.deepEqual([getEntry(key).data, getEntry(key).span?.end], [200, 200]);
	// It is up to date now: nothing more to ask.
	renew(behind);
	assert.equal(answers.length, 2);
	release();
	off();
});

/** An answer about 22 December up to `hour`, asked about at 6 pm. */
const NOW = at(2026, 12, 22, 18);
const DAY = { start: at(2026, 12, 22), end: NOW };
const part = (end: number, extra: Partial<Part> = {}): Part => ({
	supported: true,
	status: "success",
	data: end,
	span: { start: DAY.start, end },
	asked: DAY,
	...extra,
});
const failed = { error: new Error("no answer") };

test("songs from now and totals from this morning don't share a card", () => {
	const morning = at(2026, 12, 22, 9);
	assert.equal(fitOf([part(NOW), part(NOW)]), "together");
	// On their way: wait. Failed: not together.
	assert.equal(fitOf([part(NOW), part(morning)]), "waiting");
	assert.equal(fitOf([part(NOW), part(morning, failed)]), "apart");
	assert.equal(dataBeside(part(morning, failed), part(NOW)), undefined);
	assert.equal(dataBeside(part(NOW), part(NOW)), NOW);
	// All of it is from this morning, because nothing gets through.
	assert.equal(fitOf([part(morning, failed), part(morning + 3 * MIN, failed)]), "together");
	// Ten minutes are fine, one more is not. The refresh every five minutes never gets there.
	assert.equal(fitOf([part(NOW), part(NOW - 10 * MIN)]), "together");
	assert.equal(fitOf([part(NOW), part(NOW - 11 * MIN, failed)]), "apart");
});

test("a few minutes apart but on two days is apart", () => {
	const month = { start: at(2026, 12, 1), end: at(2026, 12, 23, 0, 4) };
	const of = (end: number) => part(end, { ...failed, asked: month, span: { start: month.start, end } });
	assert.equal(fitOf([of(at(2026, 12, 23, 0, 4)), of(at(2026, 12, 22, 23, 57))]), "apart");
});

test("numbers of another period, from before an import or not there yet are waited for", () => {
	assert.equal(fitOf([part(NOW), part(NOW, { old: { of: "this-year" } })]), "waiting");
	assert.equal(fitOf([part(NOW, { superseded: true })]), "waiting");
	assert.equal(fitOf([part(NOW), part(NOW, { data: undefined, status: "loading" })]), "waiting");
	// Those that failed without a number, and those a source doesn't have, bring none.
	assert.equal(fitOf([part(NOW), part(NOW, { data: undefined, status: "error", ...failed })]), "together");
	assert.equal(fitOf([part(NOW), part(NOW, { data: undefined, status: "loading", supported: false })]), "together");
});

test("a year that is over stands beside all time, whose end is another one by nature", () => {
	const year = { start: at(2025, 1, 1), end: at(2026, 1, 1) };
	const over = part(0, { span: year, asked: year });
	assert.equal(fitOf([over, part(NOW - 6 * HOUR, failed)]), "together");
	// Some queries have no time of their own.
	assert.equal(fitOf([part(NOW), part(0, { span: undefined, asked: undefined })]), "together");
});

test("a link with days still to come is compared with as many days as are counted", () => {
	const now = at(2026, 12, 22, 14);
	// 1 to 22 December are 22 days, and that one day is one.
	assert.equal(comparisonId("2026-12-01..2026-12-31", undefined, now), "days-22-so-far");
	assert.equal(comparisonId("2026-12-22..2026-12-24", undefined, now), "day-so-far");
	assert.equal(comparisonId("2026-12-01..2026-12-22", undefined, now), "days-22-so-far");
	assert.equal(comparisonId("2026-12-01..2026-12-10", undefined, now), "days-10");
});
