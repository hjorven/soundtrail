/** World charts: public lists from stats.fm, with your own plays beside them. */
import { expect, PHONE, settled, test } from "./app";

const CHARTS = "api.stats.fm";

test("the chart shows what you know, and only the open chart is asked for", async ({ open }) => {
	const app = await open({ with: "export" });
	const before = app.sent.filter((s) => s.host === CHARTS).length;
	expect(before).toBe(0);
	await app.go("charts");
	const { page } = app;
	const rows = page.locator(".wc-list ol .row");
	await expect(rows).toHaveCount(50);
	await expect(page.locator(".wc-says")).toHaveText("You know 3 of 50.");
	await expect(page.locator(".wc-trail .is-known")).toHaveCount(3);
	await expect(rows.nth(0)).toContainText(/Your plays: \d+/);
	await expect(rows.nth(5)).toContainText("no plays of yours");
	// What you know leads to its page here, the rest to Spotify.
	await expect(rows.nth(2).locator("a")).toHaveAttribute(
		"href",
		/^#\/track\?name=Song%202%20of%207&artist=Artist%202$/,
	);
	await expect(rows.nth(5).locator("a")).toHaveAttribute("href", /^https:\/\/open\.spotify\.com\/track\//);

	await page.getByRole("radio", { name: "Artists", exact: true }).last().check();
	await page.getByRole("radio", { name: "Today", exact: true }).last().check();
	await settled(page);
	await expect(page).toHaveURL(/what=artists&range=today/);
	await expect(rows.nth(0).locator("a")).toHaveAttribute("href", /^#\/artist\?name=Artist%200/);

	const asked = app.sent.filter((s) => s.host === CHARTS).map((s) => s.url.replace(/^.*\/charts/, ""));
	expect(asked).toEqual([
		"/top/tracks?range=weeks&limit=50",
		"/top/artists?range=weeks&limit=50",
		"/top/artists?range=today&limit=50",
	]);
	expect(app.blocked).toEqual([]);
});

test("a chart that can't be loaded says so and can be tried again", async ({ open }) => {
	const { page, context, go } = await open({ with: "export", size: PHONE });
	const down = (url: URL) => url.pathname.includes("/charts/top/");
	await context.route(down, (route) => route.abort());
	await go("charts");
	await expect(page.getByRole("alert")).toContainText("Couldn't connect");
	await expect(page.locator(".wc-list")).toHaveCount(0);
	await context.unroute(down);
	await page.getByRole("button", { name: "Retry" }).click();
	await expect(page.locator(".wc-list ol .row")).toHaveCount(50);
	await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the sample data claims nothing about real songs", async ({ open }) => {
	const { page, go } = await open();
	await go("charts");
	await expect(page.locator(".wc-says")).toContainText("made up");
});
