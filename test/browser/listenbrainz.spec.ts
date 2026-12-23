/** What the page says when ListenBrainz's own statistics stand in for the single plays. */
import { expect, openPage, test } from "./app";

test("above 10,000 plays the page names the age of ListenBrainz's statistics, below it says nothing", async ({
	open,
}) => {
	const { page, context } = await open({
		with: "nothing",
		localStorage: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "someone" }),
			"listening-stats:active-provider": "listenbrainz",
		},
	});
	const headers = { "access-control-allow-origin": "*" };
	await context.route(/\/user\/someone\/listen-count/, (route) =>
		route.fulfill({ headers, json: { payload: { count: 20_000 } } }),
	);
	await context.route(/\/stats\/user\/someone\/artists\?.*range=all_time/, (route) => {
		const artists = [{ artist_name: "Nova", listen_count: 900 }];
		const last_updated = Date.UTC(2026, 2, 4, 12) / 1000;
		return route.fulfill({ headers, json: { payload: { artists, total_artist_count: 1, from_ts: 0, last_updated } } });
	});
	// Every play but 700 is in the statistics.
	await context.route(/\/stats\/user\/someone\/listening-activity\?.*range=all_time/, (route) => {
		const listening_activity = [{ from_ts: 0, to_ts: 0, listen_count: 19_300, time_range: "2026" }];
		const last_updated = Date.UTC(2026, 2, 4, 12) / 1000;
		return route.fulfill({ headers, json: { payload: { listening_activity, from_ts: 0, last_updated } } });
	});
	const note = page.locator("#main p.status-line");
	await openPage(page, "artists?period=all-time");
	await expect(note).toContainText("last on March 4, 2026");
	await expect(note).toContainText(/At least \d+ of your plays aren't in there yet/);
	await openPage(page, "artists?period=last-4-weeks");
	await expect(note).toHaveCount(0);
});
