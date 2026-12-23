/** Copies of different ages: a number only stands under a date it belongs to, and never as "0%". */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Asked, ensure, getEntry, subscribe } from "../src/app/query/cache";
import { t } from "../src/shared/i18n/i18n";
import { HttpError } from "../src/shared/net/http";
import { periodWindow } from "../src/shared/providers/periods";
import type { Summary, TopGenre } from "../src/shared/providers/types";
import { v3Put } from "../src/shared/storage/v3-db";
import { commonSpan, dataFor, daysText, mendCopy, sameDays } from "../src/web/ui/data";
import { at } from "./helpers";

const month = (day: number, hour = 17) => {
	const { start, end } = periodWindow("this-month", at(2026, 12, day, hour), "monday");
	return { start, end };
};

test("numbers go together only from the same first to the same last day", () => {
	assert.equal(sameDays(month(22, 9), month(22, 23)), true);
	assert.equal(sameDays(month(20), month(22)), false);
	// The last minute of a day and the first of the next.
	assert.equal(sameDays({ start: 0, end: at(2026, 12, 22) }, { start: 0, end: at(2026, 12, 22) + 1 }), false);
	// The same last day, but the week began on Sunday.
	const now = at(2026, 12, 23, 9);
	assert.equal(sameDays(periodWindow("this-week", now, "monday"), periodWindow("this-week", now, "sunday")), false);
});

test("a number about other days than the card's is left out", () => {
	assert.equal(dataFor({ data: 2200, span: month(22) }, month(20)), undefined);
	assert.equal(dataFor({ data: 2000, span: month(20, 9) }, month(20)), 2000);
	assert.equal(dataFor({ data: undefined, span: month(20) }, month(20)), undefined);
	// Some queries have no days of their own.
	assert.equal(dataFor({ data: 7 }, month(20)), 7);
});

test("a heading names a date only when it fits every number below", () => {
	const win = periodWindow("this-month", at(2026, 12, 23, 9), "monday");
	const older = ` · ${t("some numbers are older")}`;
	const heading = (...days: number[]) =>
		daysText(
			win,
			commonSpan(
				win,
				days.map((d) => month(d)),
			),
		);
	assert.equal(heading(), "");
	assert.equal(heading(23, 23), "");
	assert.match(heading(20, 20), /20.*2026/);
	assert.equal(heading(20, 22), older);
	assert.equal(heading(22, 20), older);
	assert.equal(heading(23, 22), older);
	assert.match(daysText(win, commonSpan(win, []), true), /23.*2026/);
	const all = periodWindow("all-time", at(2026, 12, 23, 9), "monday");
	assert.equal(daysText(all, { start: 0, end: all.end, mixed: true }), "");
});

test("an old copy that says 0 for a genre gives no share, in memory and on a card", async () => {
	const genres: TopGenre[] = [
		{ rank: 1, name: "pop", share: 0 },
		{ rank: 2, name: "indie", share: 0.25 },
	];
	assert.deepEqual(
		(mendCopy("topGenres", genres) as TopGenre[]).map((g) => g.share),
		[undefined, 0.25],
	);
	const summary = { plays: 900, topGenre: { name: "pop", share: 0, playShare: 0 } } as Summary;
	const { topGenre, plays } = mendCopy("summary", summary) as Summary;
	assert.deepEqual([plays, topGenre?.name, topGenre?.share, topGenre?.playShare], [900, "pop", undefined, undefined]);
	assert.equal(mendCopy("topArtists", genres), genres);

	// The way from the browser's storage to the screen.
	await v3Put("cache", { data: genres, at: at(2026, 12, 22, 18) }, "web:sp1");
	const asked: Asked = {
		span: month(22),
		copySpan: () => month(22),
		mend: (data) => mendCopy("topGenres", data),
	};
	const off = subscribe("web:sp1", () => {});
	ensure(
		"web:sp1",
		() => Promise.reject(new HttpError("offline", "no network")),
		true,
		undefined,
		() => asked,
	);
	const end = Date.now() + 10_000;
	while (getEntry("web:sp1").error === undefined && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
	assert.equal(getEntry<TopGenre[]>("web:sp1").data?.[0].share, undefined);
	assert.equal(getEntry<TopGenre[]>("web:sp1").data?.[1].share, 0.25);
	off();
});
