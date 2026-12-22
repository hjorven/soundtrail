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
