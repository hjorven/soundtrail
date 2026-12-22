import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import type { Provider, QueryArgs, Summary } from "../src/shared/providers/types";
import { loadTour, tourColour, tourInWords, tourOf, yearOfDays } from "../src/web/ui/share/card-tour";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();

/** A source with plays at these times; every question it gets is kept in `asked`. */
function source(plays: [number, string][], extra: Partial<Summary> = {}) {
	const asked: QueryArgs[] = [];
	const provider = {
		id: "local",
		async topArtists(a: QueryArgs) {
			asked.push(a);
			const counts = new Map<string, number>();
			for (const [when, name] of plays)
				if (when >= a.window.start && when < a.window.end) counts.set(name, (counts.get(name) ?? 0) + 1);
			return [...counts]
				.sort((x, y) => y[1] - x[1])
				.slice(0, a.limit)
				.map(([name, count], i) => ({ rank: i + 1, uri: "", name, count }));
		},
		summary: async () => ({ plays: plays.length, windowDays: 1, ...extra }),
	} as unknown as Provider;
	return { provider, asked };
}
const times = (n: number, when: number, name: string): [number, string][] => Array(n).fill([when, name]);

test("tour: every play counts in its own month, months to come stay open", async () => {
	const { provider, asked } = source([
		...times(3, at(2026, 1, 1), "First Minute"),
		...times(4, at(2026, 1, 31, 23), "Last Hour"),
		...times(9, at(2026, 3, 29, 12), "Clock Change"),
		...times(2, at(2026, 4, 2), "Now"),
		...times(50, at(2025, 12, 31, 23), "Last Year"),
	]);
	const data = await loadTour(provider, null, "streams", undefined, at(2026, 4, 10, 12));
	assert.equal(data.year, 2026);
	assert.equal(asked.length, 4, "May to December aren't asked for");
	const stops = tourOf(data, "streams")?.stops ?? [];
	assert.equal(stops.length, 12);
	assert.deepEqual(
		stops.map((s) => (s.open ? "open" : s.quiet ? "quiet" : s.name)),
		["Last Hour", "quiet", "Clock Change", "Now", ...Array(8).fill("open")],
	);
	assert.deepEqual(stops.map((s) => Boolean(s.best)).indexOf(true), 2);
	assert.equal(stops[2].value, LANG === "de" ? "9\u00a0Plays" : "9 plays");
	assert.equal(stops[0].when, "Jan");
});

test("tour: January shows the finished year, an older export the year it ends in", async () => {
	const jan = source(times(5, at(2025, 7, 1), "Summer"));
	assert.equal((await loadTour(jan.provider, null, "streams", undefined, at(2026, 1, 5))).year, 2025);
	const old = source(times(5, at(2023, 7, 1), "Then"), { dataUntil: at(2023, 7, 1) });
	assert.equal((await loadTour(old.provider, null, "streams", undefined, at(2026, 6, 5))).year, 2023);
	// Someone who only began this January.
	const fresh = source(times(5, at(2026, 1, 2), "New"));
	assert.equal((await loadTour(fresh.provider, null, "streams", undefined, at(2026, 1, 5))).year, 2026);
	// A year asked for by a link stays that year, even without plays.
	const asked = await loadTour(jan.provider, 2024, "streams", undefined, at(2026, 6, 5));
	assert.equal(asked.year, 2024);
	assert.equal(tourOf(asked, "streams"), null);
});

test("tour: two months share the top, so none is called the biggest", async () => {
	const { provider } = source([...times(5, at(2025, 2, 1), "A"), ...times(5, at(2025, 3, 1), "B")]);
	const tour = tourOf(await loadTour(provider, 2025, "streams", undefined, at(2026, 6, 5)), "streams");
	assert.equal(
		tour?.stops.some((s) => s.best),
		false,
	);
});

test("tour in words: months in a row with one artist are one entry, a gap ends the run", () => {
	const stop = (when: string, name: string, extra = {}) => ({ when, name, ...extra });
	const stops = [
		stop("Jan", "", { open: true }),
		stop("Feb", "A"),
		stop("Mar", "A"),
		stop("Apr", "No plays", { quiet: true }),
		stop("May", "A"),
		stop("Jun", "B"),
	];
	const to = LANG === "de" ? "bis" : "to";
	assert.equal(tourInWords({ note: "", stops }).replace(/\u00a0/g, " "), `Feb ${to} Mar A · May A · Jun B`);
});

test("tour: days picked in one year ask for that year, days across two don't", () => {
	assert.equal(yearOfDays("2025-01-01..2025-12-31"), 2025);
	assert.equal(yearOfDays("2024-06-01..2024-06-01"), 2024);
	assert.equal(yearOfDays("2024-12-31..2025-01-01"), null);
	assert.equal(yearOfDays("this-year"), null);
});

test("tour: ranked by time it shows time, and the biggest month is the one with the most of it", () => {
	const hour = 3_600_000;
	const month = (name: string, count: number, hours: number) => ({
		rank: 1,
		uri: "",
		name,
		count,
		durationMs: hours * hour,
	});
	const months = [month("Many Short", 90, 3), month("Few Long", 20, 9), ...Array(10).fill(undefined)];
	const stops = (rank: "minutes" | "streams") => tourOf({ year: 2025, months }, rank)?.stops ?? [];
	assert.equal(stops("minutes")[1].value, LANG === "de" ? "9 Std." : "9 hr");
	assert.deepEqual([stops("minutes")[0].best, stops("minutes")[1].best], [false, true]);
	assert.deepEqual([stops("streams")[0].best, stops("streams")[1].best], [true, false]);
});

test("tour: the colour is the biggest month's artist, without one the first artist's, never the title's", () => {
	const stop = (name: string, extra = {}) => ({ when: "", name, ...extra });
	const start = [stop("", { open: true }), stop("No plays", { quiet: true }), stop("First")];
	assert.equal(tourColour({ note: "", stops: [...start, stop("Second")] }), "First");
	assert.equal(tourColour({ note: "", stops: [...start, stop("Most", { best: true })] }), "Most");
});
