/**
 * Data that ends in the middle of a day, or at another time than the number beside it: the pages compare the
 * same part of the time before, name no day that doesn't fit, and call nothing "0 plays" that nobody knows.
 */
import type { Page, Route } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

const headers = { "access-control-allow-origin": "*" };
const NO_COVERS = { "listening-stats:v3:cover-lookup": "false" };
const HOUR = 3_600_000;
const plain = (s: string | null) => (s ?? "").replace(/\s/g, " ");
const card = (page: Page) => page.locator(".share-canvas[role=img]");

for (const [locale, delta, drop, end] of [
	["en-US", "about the same as", "less than", "Up to December 4, 12:00 pm"],
	["de-DE", "etwa so viel wie", "weniger als", "Stand: 4. Dezember, 12:00 Uhr"],
] as const)
	test(`an export that ends at noon after even listening shows no drop, ${locale}`, async ({ open }) => {
		const { page } = await open({ with: "nothing", motion: "off", locale, localStorage: NO_COVERS });
		await page.clock.install({ time: new Date("2026-12-22T18:00:00+01:00") });
		await page.reload();
		// Every day from 8:00 to 22:00, a song every 20 minutes; the last one starts on 4 December at 12:00.
		const last = Date.parse("2026-12-04T12:00:00+01:00");
		const plays = Array.from({ length: 120 }, (_, d) =>
			Array.from({ length: 43 }, (_, i) => last - d * 24 * HOUR + (i / 3 - 4) * HOUR),
		)
			.flat()
			.filter((at) => at <= last)
			.map((at, i) => entry(at, `Song ${i % 5}`, `Band ${i % 3}`));
		await importFile(page, "Streaming_History_Audio_2026_0.json", JSON.stringify(plays));
		await page.locator(".connect-landed .btn").click();
		await settled(page);
		for (const days of ["2026-12-04..2026-12-04", "2026-12-03..2026-12-04", "2026-11-28..2026-12-04"]) {
			await openPage(page, `?period=${days}`);
			const tiles = page.locator("#main .stat").filter({ hasText: delta });
			await expect(tiles, days).toHaveCount(2);
			await expect(page.locator("#main .stat").filter({ hasText: drop }), days).toHaveCount(0);
			expect(plain(await tiles.first().textContent()), days).toContain(end);
		}
	});

/** Two nights of ListenBrainz: the lists are counted before 4 am UTC, the plays per day after 5. */
interface Night {
	lists: number;
	plays: number;
	began: number;
	noFirst?: boolean;
}
const utc = (m: number, d: number, h = 0) => Date.UTC(2026, m - 1, d, h) / 1000;

async function account(open: (s?: object) => Promise<App>, night: Night, locale = "en-US") {
	const app = await open({
		with: "nothing",
		motion: "off",
		locale,
		localStorage: {
			...NO_COVERS,
			"listening-stats:listenbrainz": JSON.stringify({ username: "mo" }),
			"listening-stats:active-provider": "listenbrainz",
		},
	});
	await app.context.route(/api\.listenbrainz\.org/, (route: Route) => {
		const { pathname, searchParams: q } = new URL(route.request().url());
		const what = pathname.split("/").pop() ?? "";
		const all = q.get("range") === "all_time";
		if (!all && ![null, "this_year"].includes(q.get("range"))) return route.fulfill({ status: 204, headers });
		// Without a time or a range it is the request for the first play.
		if (night.noFirst && what === "listens" && !q.has("max_ts") && !q.has("min_ts"))
			return route.fulfill({ status: 502, headers });
		// All 12,000, evenly from the first to the evening of 21 December.
		const end = utc(12, 21, 20);
		const listens = Array.from({ length: 12_000 }, (_, i) => ({
			listened_at: Math.round(end - (i * (end - night.began)) / 12_000),
			track_metadata: { track_name: "Glow", artist_name: "Nova" },
		}))
			.filter((l) => l.listened_at < Number(q.get("max_ts") ?? Number.POSITIVE_INFINITY))
			.slice(0, Number(q.get("count") ?? 25));
		const base = { from_ts: all ? 0 : utc(1, 1), to_ts: utc(1, 366) };
		const row = { artist_name: "Nova", listen_count: 12_000 };
		const of = (last_updated: number) => ({ ...base, last_updated });
		const answers: Record<string, unknown> = {
			"listen-count": { count: 12_000 },
			listens: { count: listens.length, listens, oldest_listen_ts: night.began },
			artists: { ...of(night.lists), artists: [row], total_artist_count: 1 },
			recordings: { ...of(night.lists), recordings: [{ ...row, track_name: "Glow" }], total_recording_count: 1 },
			"release-groups": { ...of(night.lists), release_groups: [{ ...row, release_group_name: "Lamps" }] },
			"daily-activity": { ...of(night.plays), daily_activity: { Monday: [{ hour: 12, listen_count: 500 }] } },
			"listening-activity": {
				...of(night.plays),
				to_ts: Math.floor(night.plays / 86_400) * 86_400,
				listening_activity: all
					? [{ from_ts: utc(1, 1), listen_count: 12_000 }]
					: Array.from({ length: 12 }, (_, m) => ({ from_ts: utc(m + 1, 1), listen_count: m < 7 ? 0 : 2400 })),
			},
		};
		return answers[what]
			? route.fulfill({ headers, json: { payload: answers[what] } })
			: route.fulfill({ status: 204, headers });
	});
	await app.page.clock.install({ time: new Date("2026-12-23T04:30:00Z") });
	await app.page.reload();
	return app;
}

for (const [locale, apart, day] of [
	["en-US", "from different times right now", "Jan 1 to Dec 22, 2026"],
	["de-DE", "gerade von verschiedenen Zeitpunkten", "1. Jan. bis 22. Dez. 2026"],
] as const)
	test(`a night on ListenBrainz: no card names a day while only its lists are counted anew, ${locale}`, async ({
		open,
	}) => {
		const night = { lists: utc(12, 23, 3), plays: utc(12, 22, 5), began: utc(1, 1) };
		const { page } = await account(open, night, locale);
		const cards = ["artists", "tracks", "albums", "lineup", "receipt", "numbers", "glance", "persona"];
		for (const what of cards) {
			await openPage(page, `share?what=${what}&period=this-year`);
			await expect(page.locator(".share-preview"), what).toContainText(apart);
			await expect(card(page), what).toHaveCount(0);
		}
		// All time names no last day, so nothing keeps it.
		await openPage(page, "share?what=artists&period=all-time");
		await expect(card(page)).toBeVisible();
		night.plays = utc(12, 23, 5);
		await page.reload();
		for (const what of cards) {
			await openPage(page, `share?what=${what}&period=this-year`);
			await expect(card(page), what).toBeVisible();
			expect(plain(await card(page).getAttribute("aria-label")), what).toContain(day);
		}
	});

test("your year as a trail: months before the first play stay unknown when the first play is", async ({ open }) => {
	for (const noFirst of [false, true]) {
		const { page } = await account(open, {
			lists: utc(12, 22, 3),
			plays: utc(12, 22, 5),
			began: utc(8, 10, 12),
			noFirst,
		});
		await page.evaluate(() => {
			location.hash = "#/year?slide=trail";
		});
		const month = page.locator(".story-stage input[type=range]");
		await expect(async () => {
			await page.clock.runFor(5000);
			await expect(month).toBeVisible({ timeout: 100 });
		}).toPass({ timeout: 60_000 });
		for (const [m, says] of [
			[0, "January: not in your data"],
			[6, "July: not in your data"],
			[8, "September: 2,400 plays"],
		] as const) {
			await month.fill(String(m));
			await expect(month, `first play ${noFirst ? "unknown" : "known"}`).toHaveAttribute("aria-valuetext", says);
		}
	}
});
