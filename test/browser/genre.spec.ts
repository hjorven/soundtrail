/** The page of a genre: from its tile and back to it, and its line over the months. */
import { expect, settled, test } from "./app";

test("a genre opens from its tile, survives a reload, and Back lands on the tile", async ({ open }) => {
	const { page, go } = await open();
	await go("genres");
	const tile = page.locator("a.genre-tile").nth(3);
	const name = (await tile.locator(".genre-name").textContent()) ?? "";
	await tile.click();
	await settled(page);
	await expect(page.locator("#main h1")).toContainText(name);
	await expect(page.locator(".ot-line")).toBeVisible();
	await page.reload();
	await settled(page);
	await expect(page.locator("#main h1")).toContainText(name);
	await page.locator(".back-link").click();
	await expect(tile).toBeFocused();
});

test("the line over the months is drawn once, in less than two seconds", async ({ open }) => {
	const { page, go } = await open({ motion: "on", reducedMotion: "no-preference" });
	await go("genre?name=electronic&period=all-time");
	await page.waitForFunction(() => document.querySelector(".fx-in .ot-line"));
	const runs = await page.evaluate(() =>
		(document.querySelector(".ot-line")?.getAnimations({ subtree: true }) ?? []).map((a) => {
			const { endTime, iterations } = a.effect?.getComputedTiming() ?? {};
			return { end: Number(endTime), iterations };
		}),
	);
	expect(runs.length).toBeGreaterThan(0);
	for (const run of runs) {
		expect(run.end).toBeLessThan(2000);
		expect(run.iterations).toBe(1);
	}
});

test("a source without genres says so on a genre's page", async ({ open }) => {
	const { page, go } = await open({
		with: "nothing",
		localStorage: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "someone" }),
			"listening-stats:active-provider": "listenbrainz",
		},
	});
	await go("genre?name=indie");
	await expect(page.locator("#main")).toContainText("ListenBrainz doesn't share genres.");
});

test("an address with capitals opens the same genre", async ({ open }) => {
	const { page, go } = await open();
	await go("genre?name=ELECTRONIC&period=all-time");
	await expect(page.locator(".genre-stats")).toBeVisible();
	await expect(page.locator(".ot-line")).toBeVisible();
});

test("a lookup stopped halfway is said wherever genres are counted, and goes on from there", async ({ open }) => {
	const { page, go } = await open({
		with: "export",
		localStorage: { "listening-stats:v3:cover-lookup": "false" },
	});
	// Slow enough to be stopped on the way, and with two genres: Your year has no slide for a single one.
	let wait = 900;
	await page.route("https://api.stats.fm/**", async (route) => {
		await new Promise((done) => setTimeout(done, wait));
		const name = new URL(route.request().url()).searchParams.get("query");
		await route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { items: { artists: [{ name, genres: ["pop", "indie"], image: null }] } },
		});
	});
	// The page of the genre is open before its first artist is found, and fills while the lookup runs.
	await go("genre?name=pop&period=all-time");
	const main = page.locator("#main");
	await expect(main).toContainText("None of your artists are tagged Pop.");
	await page.getByRole("button", { name: /^Look up/ }).click();
	await expect(page.locator(".genre-stats")).toBeVisible();
	await expect(page.locator(".ot-line")).toBeVisible();
	await page.getByRole("button", { name: "Stop", exact: true }).click();
	const some = /\d+ of \d+ artists looked up\./;
	await expect(main).toContainText(some);
	await expect(page.getByRole("button", { name: "Look up the rest" })).toBeVisible();

	await go("?period=all-time");
	await expect(page.locator(".stat", { hasText: "Top genre" })).toContainText(some);
	await go("year");
	const slide = main.locator(".st-list", { hasText: "What it sounded like" });
	for (let i = 0; i < 15 && !(await slide.isVisible()); i++)
		await main.getByRole("button", { name: "Next slide" }).click();
	await expect(slide).toContainText(some);
	await go("share?what=genres&period=all-time");
	await expect(main).toContainText(some);
	// The note stays on the page; the picture and its caption go out and say it themselves.
	const card = page.locator(".share-canvas[role=img]");
	await expect(card).toHaveAttribute("aria-label", /Only \d+ of \d+ artists looked up so far · soundtrail/);
	await expect(page.locator(".share-caption")).toContainText(/Only \d+ of \d+ artists looked up so far\./);
	await main.getByRole("link", { name: "Look up the rest" }).click();
	wait = 0;
	await page.getByRole("button", { name: "Look up the rest" }).click();
	await expect(main).toContainText(/Found genres for \d+ artists/);

	await go("genre?name=pop&period=all-time");
	await expect(page.locator(".genre-stats")).toBeVisible();
	await expect(main).not.toContainText("looked up");
	await go("share?what=genres&period=all-time");
	await expect(main).not.toContainText("looked up");
});
