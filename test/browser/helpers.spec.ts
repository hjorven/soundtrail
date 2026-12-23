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

test("the helpers wait for the numbers of a new period", async ({ open }) => {
	const { page, context } = await open({
		with: "nothing",
		localStorage: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "someone" }),
			"listening-stats:active-provider": "listenbrainz",
		},
	});
	// 11 artists in the last four weeks (services.ts), 20 of all time, and those take a while. So do the songs.
	await context.route(/\/stats\/user\/someone\/(artists|recordings)\?.*range=all_time/, async (route) => {
		await new Promise((done) => setTimeout(done, 1500));
		const rows = Array.from({ length: 20 }, (_, i) => ({
			artist_name: `Artist ${i}`,
			track_name: `Song ${i}`,
			listen_count: 100 - i,
		}));
		const payload = {
			artists: rows,
			total_artist_count: 20,
			recordings: rows,
			total_recording_count: 20,
			count: 20,
			from_ts: 0,
			last_updated: 1,
			range: "all_time",
		};
		await route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { payload } });
	});
	// Above 10,000 plays all time comes from these statistics; fewer are counted one by one.
	await context.route(/\/user\/someone\/listen-count/, (route) =>
		route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { payload: { count: 20_000 } } }),
	);
	// They hold all of them, so nothing is missing from the lists.
	await context.route(/\/stats\/user\/someone\/listening-activity\?.*range=all_time/, (route) =>
		route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { payload: { from_ts: 0, listening_activity: [{ from_ts: 0, listen_count: 20_000 }] } },
		}),
	);
	await settled(page);
	const cards = page.locator("#main .card-link");
	await openPage(page, "artists?period=last-4-weeks");
	expect(await cards.count()).toBe(11);
	await openPage(page, "artists?period=all-time");
	expect(await cards.count()).toBe(20);
	// Nothing to show yet: grey shapes stand in for the list.
	await openPage(page, "tracks?period=all-time");
	expect(await page.locator("#main .rows .row").count()).toBe(20);
});
