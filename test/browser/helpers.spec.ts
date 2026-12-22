/** The helpers of these tests: a page that takes its time must not be mistaken for the one before it. */
import { expect, openPage, settled, test } from "./app";

const HEADINGS = { tracks: "Tracks", albums: "Albums", times: "Listening times", settings: "Settings" };

test("the helpers wait for the new page while its code is still loading", async ({ open }) => {
	const { page, context } = await open({
		// Otherwise the app fetches the other pages ahead of time.
		before: () => {
			window.requestIdleCallback = () => 0;
		},
	});
	await context.route(/\/assets\/part-/, async (route) => {
		await new Promise((done) => setTimeout(done, 400));
		await route.continue();
	});
	const heading = () => page.locator("#main h1").first().innerText();
	for (const [name, title] of Object.entries(HEADINGS)) {
		await openPage(page, name);
		expect(await heading(), name).toContain(title);
	}
	// The same for a link that is clicked, where only settled() waits.
	await page.locator('.sidebar .nav-item[data-page="genres"]').click();
	await settled(page);
	expect(await heading()).toContain("Genres");
	// An address that is open already: nothing to wait for.
	await openPage(page, (await page.evaluate(() => location.hash)).slice(2));
	expect(await heading()).toContain("Genres");
});
