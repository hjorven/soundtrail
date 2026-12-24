/**
 * What an export says nothing about: the rest of its last day has nothing to be compared with, and the days
 * after it are no days without music, from the first morning on.
 */
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

const HOUR = 3_600_000;
const plain = (s: string | null) => (s ?? "").replace(/\s/g, " ");

/** Every day the same, a song every 20 minutes from 8:00 to 22:00, up to the one that starts at `last`. */
async function exported(open: (s?: object) => Promise<App>, locale: string, last: string, now: string) {
	const { page } = await open({
		with: "nothing",
		motion: "off",
		locale,
		localStorage: { "listening-stats:v3:cover-lookup": "false" },
	});
	await page.clock.install({ time: new Date(now) });
	await page.reload();
	const end = Date.parse(last);
	const morning = Date.parse(last.replace(/T\d\d:\d\d/, "T08:00"));
	const plays = Array.from({ length: 400 }, (_, d) =>
		Array.from({ length: 43 }, (_, i) => morning - d * 24 * HOUR + (i / 3) * HOUR),
	)
		.flat()
		.filter((at) => at <= end)
		.map((at, i) => entry(at, `Song ${i % 5}`, `Band ${i % 3}`));
	await importFile(page, "Streaming_History_Audio_2026_0.json", JSON.stringify(plays));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	return page;
}

for (const [locale, delta, drop] of [
	["en-US", "about the same as the matching days before", "less than"],
	["de-DE", "etwa so viel wie im gleichen Abschnitt davor", "weniger als"],
] as const)
	test(`the last 6 months of an export that ends soon after they begin show no drop, ${locale}`, async ({ open }) => {
		const page = await exported(open, locale, "2026-06-24T12:00:00+02:00", "2026-12-22T18:00:00+01:00");
		await openPage(page, "?period=last-6-months");
		await expect(page.locator("#main .stat").filter({ hasText: delta })).toHaveCount(2);
		await expect(page.locator("#main .stat").filter({ hasText: drop })).toHaveCount(0);
	});

test("the morning after an export counts no day and no month without music", async ({ open }) => {
	// 1 January to 30 November are 334 days.
	const page = await exported(open, "en-US", "2026-11-30T22:00:00+01:00", "2026-12-01T09:00:00+01:00");
	await openPage(page, "?period=this-year");
	const tile = page.locator("#main .stat").filter({ hasText: "Active days" });
	expect(plain(await tile.textContent())).toContain("334 of 334");
	await openPage(page, "times");
	await expect(page.locator("#main")).toContainText("Your data ends on November 30, 2026.");
	await page.evaluate(() => {
		location.hash = "#/year?slide=trail";
	});
	const month = page.locator(".story-stage input[type=range]");
	await expect(async () => {
		await page.clock.runFor(5000);
		await expect(month).toBeVisible({ timeout: 100 });
	}).toPass({ timeout: 60_000 });
	await month.fill("11");
	await expect(month).toHaveAttribute("aria-valuetext", "December: not in your data");
});
