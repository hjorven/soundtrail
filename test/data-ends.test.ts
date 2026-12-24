/**
 * An imported history ends at its last entry, often in the middle of a day. Nobody knows what was played
 * after it, so nothing after it may read as a drop. The history here is the same every day, one play an hour
 * from 6:00 to 23:00, so every comparison has to come out as "about the same"; expected numbers are counted by hand.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonId, formatDelta, periodBefore } from "../src/app/format";
import { LANG } from "../src/shared/i18n/i18n";
import { type HistoryStore, makeHistoryProvider } from "../src/shared/providers/local/local-provider";
import { type PeriodId, periodWindow } from "../src/shared/providers/periods";
import type { PlayEvent } from "../src/shared/types/play-event";
import { countedUntil, spanOf } from "../src/web/ui/compare-core";
import { periodText } from "../src/web/ui/period-words";
import { loadTour } from "../src/web/ui/share/card-tour";
import { beforeOf } from "../src/web/ui/times-core";
import { at } from "./helpers";

const de = LANG === "de";
const FIRST_HOUR = 6;
const PER_DAY = 18;

/** Ends with the play that starts at `last`. */
function history(last: number) {
	const rows: PlayEvent[] = [];
	for (let d = 0; at(2025, 1, 1 + d) <= last; d++)
		for (let h = 0; h < PER_DAY; h++) {
			const startedAt = at(2025, 1, 1 + d, FIRST_HOUR + h);
			if (startedAt > last) break;
			rows.push({
				trackUri: `spotify:track:${h}`,
				trackName: `Song ${h}`,
				artistName: `Artist ${h}`,
				artistUri: "",
				albumName: "Album",
				albumUri: "",
				durationMs: 0,
				playedMs: 200_000,
				startedAt,
				endedAt: startedAt + 200_000,
				type: "play",
			} as PlayEvent);
		}
	const store: HistoryStore = {
		lastWriteAt: () => 1,
		forEachPlayEventChunk: async (from, to, onChunk) =>
			onChunk(rows.filter((r) => r.startedAt >= from && r.startedAt < to)),
		recentPlayEvents: async () => [],
		countTrackPlays: async () => 0,
		allArtistRecords: async () => new Map(),
	};
	const provider = makeHistoryProvider(store, "local", "Test");
	const { summary, topArtists } = provider;
	assert.ok(summary && topArtists);
	const ask = (id: PeriodId, now: number) => ({ window: periodWindow(id, now), rank: "streams" as const, limit: 50 });
	return {
		provider,
		summary: (id: PeriodId, now: number) => summary(ask(id, now)),
		/** The list the rank marks compare with. */
		before: (id: PeriodId, now: number) => {
			const a = ask(id, now);
			assert.ok(a.window.previous);
			const { start, end } = a.window;
			return topArtists({ ...a, window: { id, ...a.window.previous, comparedWith: { start, end } } });
		},
	};
}
const sum = (list: { count?: number }[]) => list.reduce((n, x) => n + (x.count ?? 0), 0);

test("days picked up to the last day of an export that ends at noon show no drop", async () => {
	// Seven plays on 4 December, 6:00 to 12:00.
	const { summary, before } = history(at(2026, 12, 4, 12));
	const now = at(2026, 12, 22, 12);
	for (const [id, plays] of [
		["2026-11-28..2026-12-04", 6 * PER_DAY + 7],
		["2026-12-01..2026-12-04", 3 * PER_DAY + 7],
		["2026-12-03..2026-12-04", PER_DAY + 7],
		["2026-12-04..2026-12-04", 7],
	] as [PeriodId, number][]) {
		const s = await summary(id, now);
		assert.deepEqual([s.plays, s.previousPlays, s.previousDurationMs], [plays, plays, s.durationMs], id);
		assert.equal(sum(await before(id, now)), plays, id);
	}
});

test("a backup of this noon shows no drop in the evening, nor the next morning", async () => {
	// Tuesday, 22 December 2026.
	const { summary, before } = history(at(2026, 12, 22, 12));
	for (const [now, ids] of [
		[at(2026, 12, 22, 12, 5), ["today", "this-week", "this-month", "last-4-weeks", "this-year"]],
		[at(2026, 12, 22, 18, 10), ["today", "this-week", "this-month", "last-4-weeks", "this-year"]],
		[at(2026, 12, 23, 10, 5), ["this-week", "this-month", "last-4-weeks", "this-year"]],
	] as [number, PeriodId[]][])
		for (const id of ids) {
			const s = await summary(id, now);
			assert.equal(s.previousPlays, s.plays, `${id}, ${new Date(now)}`);
			assert.equal(sum(await before(id, now)), s.plays, `${id}, ${new Date(now)}`);
			assert.equal(s.lastEntryAt, at(2026, 12, 22, 12));
		}
});

test("only a period the data ends in is cut", async () => {
	const { summary } = history(at(2026, 12, 4, 12));
	const now = at(2026, 12, 22, 12);
	const november = await summary("last-month", now);
	assert.deepEqual(
		[november.plays, november.previousPlays, november.lastEntryAt],
		[30 * PER_DAY, 31 * PER_DAY, undefined],
	);
	const later = await summary("this-week", now);
	assert.deepEqual([later.plays, later.lastEntryAt], [0, undefined]);
});

test("the words don't name a time the comparison doesn't reach", () => {
	const last = at(2026, 12, 22, 12);
	const evening = at(2026, 12, 22, 18, 10);
	const text = (id: PeriodId, now: number, before = 10 * 3_600_000) =>
		formatDelta(5 * 3_600_000, before, comparisonId(id, undefined, now, last))?.text;
	assert.equal(
		text("today", evening),
		de ? "50\u00a0% weniger als im gleichen Abschnitt gestern" : "50% less than the same part of yesterday",
	);
	assert.equal(
		text("2026-12-22..2026-12-22", evening),
		de ? "50\u00a0% weniger als im gleichen Abschnitt am Tag davor" : "50% less than the same part of the day before",
	);
	for (const id of ["this-week", "this-year", "last-4-weeks", "2026-12-16..2026-12-22"] as PeriodId[])
		assert.equal(
			text(id, evening),
			de ? "50\u00a0% weniger als im gleichen Abschnitt davor" : "50% less than the matching days before",
			id,
		);
	assert.equal(
		text("today", evening, 0),
		de ? "Keine Plays im gleichen Abschnitt gestern" : "nothing in the same part of yesterday",
	);
	// Half an hour after the last play it is as good as now.
	assert.equal(
		text("today", at(2026, 12, 22, 12, 30)),
		de ? "50\u00a0% weniger als gestern um diese Zeit" : "50% less than this time yesterday",
	);
	const marks = (id: PeriodId, now: number) => periodBefore(periodWindow(id, now), undefined, last);
	assert.equal(marks("this-week", evening), de ? "im gleichen Abschnitt davor" : "on the matching days before");
	assert.equal(
		marks("this-week", at(2026, 12, 22, 12, 30)),
		de ? "im Zeitraum davor bis zum selben Zeitpunkt" : "in the period before, up to the same point",
	);
});

test("the morning after, dates that leave the page end with the last day there is data for", async () => {
	const { provider, summary } = history(at(2026, 12, 23, 12));
	const now = at(2026, 12, 24, 10, 5);
	const s = await summary("this-week", now);
	const win = periodWindow("this-week", now);
	assert.equal(spanOf(win, countedUntil(s)).to, "2026-12-23");
	const tour = await loadTour(provider, 2026, "streams", undefined, now);
	assert.equal(tour.dataUntil, at(2026, 12, 23, 12));
	assert.match(periodText(periodWindow("this-year", now), tour), de ? /bis\s23\.\sDez/ : /Dec\s23,/);
});

test("the light marks of the listening times keep comparing whole days", () => {
	// The data ends on 21 December, the bars count up to there, so the time before has as many whole days:
	// 28 October to 23 November.
	const data = { firstPlayAt: at(2025, 1, 1), lastEntryAt: at(2026, 12, 21, 23) };
	assert.deepEqual(beforeOf(periodWindow("last-4-weeks", at(2026, 12, 22, 8)), data), {
		start: at(2026, 10, 28),
		end: at(2026, 11, 24),
	});
});
