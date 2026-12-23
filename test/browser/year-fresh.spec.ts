/** Your year while something is still missing: plays from a second import, genres of half the artists. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { expect, importFile, openPage, test } from "./app";

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 28, 22).getTime();

const start = async (page: Page, plays: unknown[]) => {
	await page.clock.setFixedTime(NOW);
	// The app looks at the clock every five seconds: loaded before, it would jump to another day in the middle.
	await page.reload();
	await importFile(page, "Streaming_History_Audio_2025-2026_0.json", JSON.stringify(plays));
	await page.locator(".connect-landed .btn").click();
};

test("back from another import, the year and the slide stay, marked until they are counted again", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	// A play every half hour for almost two years, then 1,000 more in between: enough to take a moment.
	const many = (n: number, shift: number) =>
		Array.from({ length: n }, (_, i) => entry(NOW - HOUR - shift - i * (HOUR / 2), `Song ${i % 40}`, `Band ${i % 9}`));
	await start(page, many(30_000, 0));
	await openPage(page, "sources");
	await openPage(page, "year?year=2025&slide=days");
	await expect(page.locator(".story-stage")).toHaveAttribute("aria-label", /^Days/);
	await openPage(page, "sources");
	await page
		.locator("main input[type=file]")
		.first()
		.setInputFiles({
			name: "Streaming_History_Audio_2025-2026_1.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(many(25_000, 10 * 60_000))),
		});
	await expect(page.locator("#main")).toContainText("25,000 plays", { timeout: 60_000 });
	await page.evaluate(() => {
		const seen = new Set<string>();
		Object.assign(window, { seen });
		const look = () => {
			const story = document.querySelector(".story");
			if (!story) return;
			const slide = story.querySelector(".story-stage")?.getAttribute("aria-label")?.split(",")[0];
			const none = document.querySelector(".year-head")?.textContent?.includes("There is no year");
			seen.add(
				`${slide}, ${none ? "no such year" : "2025"}, ${story.getAttribute("aria-busy") === "true" ? "old" : "new"}`,
			);
		};
		new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
	});
	await page.goBack();
	await expect(page.locator(".story-stage")).toBeVisible();
	const seen = () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].sort());
	await expect.poll(seen, { timeout: 30_000 }).toContain("Days, 2025, new");
	// Two an hour from each file, and October 26 has 25 hours.
	await expect(page.locator(".st-facts")).toContainText("100 plays");
	expect(await seen()).toEqual(["Days, 2025, new", "Days, 2025, old"]);
});

test("genres of half the artists make no genre hopper, and the slide says what is missing", async ({ open }) => {
	const { page } = await open({ with: "nothing", localStorage: { "listening-stats:v3:cover-lookup": "false" } });
	// As in half-genres.test.ts, from September on: 44% of the plays are by 56 artists who are all
	// indie, the rest by 24 artists of 12 genres. The 24 are played more, so they are looked up first.
	const first = new Date(2026, 8, 1);
	const plays = Array.from({ length: 119 * 25 }, (_, n) => {
		const [day, i] = [Math.floor(n / 25), n % 25];
		const artist = i < 11 ? `Indie ${(day * 11 + i) % 56}` : `Many ${(day * 14 + i - 11) % 24}`;
		const at = new Date(
			first.getFullYear(),
			first.getMonth(),
			first.getDate() + day,
			8 + Math.floor(i / 2),
			(i % 2) * 30,
		);
		return entry(at.getTime(), `Song ${day % 2} of ${artist}`, artist);
	});
	let all = false;
	await page.route("https://api.stats.fm/**", async (route) => {
		const name = new URL(route.request().url()).searchParams.get("query") ?? "";
		const indie = name.startsWith("Indie");
		// These stay on their way until the lookup is stopped.
		if (indie && !all) return;
		const genres = [indie ? "indie" : `genre ${Number(name.slice(5)) % 12}`];
		await route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { items: { artists: [{ name, genres, image: null }] } },
		});
	});
	await start(page, plays);
	await openPage(page, "genres");
	await page.getByRole("button", { name: /^Look up/ }).click();
	const main = page.locator("#main");
	await expect(main).toContainText("24 of 80 artists looked up.");
	await page.getByRole("button", { name: "Stop", exact: true }).click();

	const slide = page.locator(".st-center", { has: page.locator(".st-lanes") });
	const gap = "24 of 80 artists looked up.";
	await openPage(page, "?period=last-4-weeks");
	const type = main.locator(".claim", { hasText: "Your type:" });
	// 700 plays in 28 days, two songs by each of the 80 artists.
	const repeater = "Your type: The Repeater. In 4 weeks, each song played 4.4 times on average.";
	await expect(type).toHaveText(repeater);
	await openPage(page, "share?what=persona&period=last-4-weeks");
	await expect(main.locator("[role=img]").first()).toHaveAttribute("aria-label", /My listening type/);
	await expect(main.locator("[role=img]").first()).not.toHaveAttribute("aria-label", /Genre Hopper/);
	await openPage(page, "year?slide=style");
	await expect(slide).toContainText(gap);
	await expect(slide).not.toContainText("Genre Hopper");
	await expect(page.locator(".story > p.sr-only")).toContainText(gap);

	all = true;
	await openPage(page, "genres");
	await page.getByRole("button", { name: "Look up the rest" }).click();
	await expect(main).toContainText("Found genres for 56 artists.");
	await openPage(page, "year?slide=style");
	await expect(slide).toBeVisible();
	await expect(slide).not.toContainText("looked up");
	await openPage(page, "?period=last-4-weeks");
	await expect(type).toHaveText(repeater);
});
