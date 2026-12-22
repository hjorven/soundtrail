/** Saved copies keep the date they are about: yesterday's numbers never stand under today's. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Asked, ensure, getEntry, health, invalidate, shownSpan, subscribe } from "../src/app/query/cache";
import { HttpError } from "../src/shared/net/http";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import { v3Get, v3Put } from "../src/shared/storage/v3-db";
import { copySpan, errorText, isFinal, type Query, spanOf } from "../src/web/ui/data";
import { storageProblemText } from "../src/web/ui/import-errors";
import { periodText } from "../src/web/ui/share/period-text";
import { at } from "./helpers";

const HOUR = 3_600_000;

const until = async (ready: () => boolean | Promise<boolean>) => {
	const end = Date.now() + 10_000;
	while (!(await ready())) {
		assert.ok(Date.now() < end, "still not there after 10 s");
		await new Promise((r) => setTimeout(r, 5));
	}
};

/** The last day a copy made `then` is about when it is opened `now`; null when it stays away. */
function lastDay(id: PeriodId, then: number, now: number, said = true): string | null {
	const old = periodWindow(id, then, "monday");
	const span = copySpan(periodWindow(id, now, "monday"), said ? old : undefined, then, "monday");
	return span && new Date(span.end - 1).toDateString();
}

test("a copy shows only while its period goes on, with or without its days saved", () => {
	const tue = at(2026, 12, 22, 18);
	const wed = at(2026, 12, 23, 9);
	const kept = new Date(tue).toDateString();
	for (const said of [true, false]) {
		assert.equal(lastDay("today", tue, wed, said), null);
		assert.equal(lastDay("today", tue, at(2026, 12, 22, 23, 59), said), kept);
		for (const id of ["this-week", "this-month", "this-year", "last-4-weeks", "last-6-months", "all-time"] as const)
			assert.equal(lastDay(id, tue, wed, said), kept, id);
		// Monday, 28 December.
		assert.equal(lastDay("this-week", at(2026, 12, 27, 18), at(2026, 12, 28, 9), said), null);
	}
});

test("New Year: nothing of December under the new month or year", () => {
	const eve = at(2026, 12, 31, 18);
	const day = at(2027, 1, 1, 9);
	for (const said of [true, false]) {
		for (const id of ["today", "this-month", "last-month", "this-year"] as const)
			assert.equal(lastDay(id, eve, day, said), null, id);
		// Friday: the week goes on.
		assert.equal(lastDay("this-week", eve, day, said), new Date(eve).toDateString());
	}
});

test("a card is dated by the oldest numbers on it", () => {
	const now = periodWindow("this-month", at(2026, 12, 23, 9), "monday");
	const old = periodWindow("this-month", at(2026, 12, 22, 18), "monday");
	const q = (span: { start: number; end: number }, data: unknown) => ({ span, data }) as Query<unknown>;
	const card = { ...now, ...spanOf(now, [q(now, 1), q(old, 1), q({ start: 0, end: 1 }, undefined)]) };
	assert.equal(card.end, old.end);
	assert.match(periodText(card), /22/);
	assert.doesNotMatch(periodText(card), /23/);
	assert.match(periodText({ ...now, ...spanOf(now, [q(now, 1)]) }), /23/);
});

/** A query that has no network, and what its copy is about. */
async function offline(key: string, saveAs: string, id: PeriodId, now: number) {
	const w = periodWindow(id, now, "monday");
	const asked: Asked = { span: w, copySpan: (saved, then) => copySpan(w, saved, then, "monday") };
	const off = subscribe(key, () => {});
	ensure(
		key,
		() => Promise.reject(new HttpError("offline", "no network")),
		true,
		saveAs,
		() => asked,
	);
	await until(() => getEntry(key).error !== undefined);
	const entry = getEntry(key);
	return { entry, off };
}

test("without a network: the copy brings its days along, an outdated one says so", async () => {
	const then = at(2026, 12, 22, 18);
	const span = { start: at(2026, 12, 1), end: then + 1 };
	await v3Put("cache", { data: 7, at: then, span }, "web:s1:month");
	const month = await offline("web:s1:month:23", "web:s1:month", "this-month", at(2026, 12, 23, 9));
	assert.equal(month.entry.data, 7);
	assert.deepEqual(month.entry.span, span);
	assert.deepEqual(
		shownSpan((k) => k.startsWith("web:s1:")),
		span,
	);
	month.off();

	// A copy from before the days were saved.
	await v3Put("cache", { data: 8, at: then }, "web:s2:today");
	const today = await offline("web:s2:today:23", "web:s2:today", "today", at(2026, 12, 23, 9));
	assert.equal(today.entry.data, undefined);
	assert.equal(today.entry.status, "error");
	assert.equal(health((k) => k.startsWith("web:s2:")).failed[0].outdated, true);
	today.off();

	const none = await offline("web:s3:today:23", "web:s3:today", "today", at(2026, 12, 23, 9));
	assert.equal(none.entry.outdated, undefined);
	none.off();
});

test("an answer is saved with the days it was asked for", async () => {
	const w = periodWindow("this-year", at(2026, 5, 3, 12), "monday");
	const off = subscribe("web:s4", () => {});
	ensure(
		"web:s4",
		() => Promise.resolve(1),
		true,
		undefined,
		() => ({ span: { start: w.start, end: w.end }, copySpan: () => null }),
	);
	await until(async () => (await v3Get("cache", "web:s4")) !== undefined);
	assert.deepEqual((await v3Get<{ span: unknown }>("cache", "web:s4"))?.span, { start: w.start, end: w.end });
	off();
});

test("days that are over are not asked for again every five minutes", async () => {
	const now = at(2026, 12, 23, 12);
	const entry = (start: number, end: number, fetchedAt = now) => ({
		status: "success" as const,
		refreshing: false,
		data: 1,
		span: { start, end },
		fetchedAt,
	});
	const yearAgo = entry(at(2025, 12, 23), at(2025, 12, 24));
	assert.equal(isFinal(yearAgo, now), true);
	assert.equal(isFinal(entry(at(2026, 12, 1), now + 1), now), false);
	assert.equal(isFinal(entry(at(2026, 12, 23), now + 1), now), false);
	// Asked shortly after midnight, the last plays of the evening may still be missing.
	const midnight = at(2026, 12, 23);
	assert.equal(isFinal(entry(at(2026, 12, 22), midnight, midnight + HOUR / 2), now), false);
	assert.equal(isFinal(entry(at(2026, 12, 22), midnight, midnight + HOUR), now), true);
	assert.equal(isFinal({ ...yearAgo, error: new Error("x") }, now), false);
	assert.equal(isFinal({ ...yearAgo, span: undefined }, now), false);

	const calls = { past: 0, running: 0 };
	const offs = (["past", "running"] as const).map((name) => {
		const span = name === "past" ? { start: 0, end: HOUR } : { start: 0, end: Date.now() + 1 };
		const off = subscribe(`web:s5:${name}`, () => {});
		ensure(
			`web:s5:${name}`,
			async () => ++calls[name],
			false,
			undefined,
			() => ({ span, copySpan: () => null }),
		);
		return off;
	});
	await until(() => !health((k) => k.startsWith("web:s5:")).pending);
	invalidate((k, e) => k.startsWith("web:s5:") && !isFinal(e));
	await until(() => !health((k) => k.startsWith("web:s5:")).pending);
	assert.deepEqual(calls, { past: 1, running: 2 });
	for (const off of offs) off();
});

test("a database that can't be read is explained, not quoted", () => {
	assert.equal(errorText(new DOMException("Internal error", "UnknownError")), storageProblemText("unreadable"));
	assert.equal(errorText(new Error("Something of our own.")), "Something of our own.");
});
