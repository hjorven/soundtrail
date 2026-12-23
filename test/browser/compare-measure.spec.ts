/** Compare: always by plays, a way to the days of a link, and forms that stay where they are. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { expect, importFile, openPage, settled, test } from "./app";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
/** 40 to 60 days ago. Short has the most plays (6), Long the most time (2 plays of 10 minutes each). */
const plays = (
	[
		["Long", 2, 10, 45],
		["Middle", 4, 3, 50],
		["Short", 6, 1, 55],
	] as const
).flatMap(([artist, n, min, daysAgo]) =>
	Array.from({ length: n }, (_, i) => entry(Date.now() - daysAgo * DAY - i * 30 * MIN, `Song ${i}`, artist, min * MIN)),
);
const ARTISTS = [
	["Short", 6],
	["Middle", 4],
	["Long", 2],
];
const link = (body: object) => Buffer.from(JSON.stringify({ v: 1, n: "Lena", ...body })).toString("base64url");

async function withPlays(page: Page) {
	await importFile(page, "Streaming_History_Audio_2025_0.json", JSON.stringify(plays));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
}

test("the same plays are a full match, also while the lists are sorted by time", async ({ open }) => {
	const { page } = await open({ with: "nothing", reducedMotion: "reduce" });
	await withPlays(page);
	await openPage(page, "artists?period=all-time");
	await page.locator("main").getByRole("radio", { name: "Time", exact: true }).check({ force: true });
	await expect(page.locator("main")).toContainText(/Long[\s\S]*Short/);
	await openPage(page, `compare?period=all-time&t=${link({ p: "all-time", a: ARTISTS })}`);
	await expect(page.locator(".cmp-words")).toHaveText("Practically the same playlist");
	await expect(page.locator(".cmp-score")).toContainText("Compared by plays, not by listening time.");
	await expect(page.locator(".cmp-lines").getByRole("link")).toHaveText([
		/Short, your #1 · Lena's #1/,
		/Middle, your #2 · Lena's #2/,
		/Long, your #3 · Lena's #3/,
	]);

	// The link that goes out holds the plays as well.
	await page.evaluate(() => {
		navigator.clipboard.writeText = async (text) => {
			document.title = text;
		};
	});
	await page.getByRole("button", { name: "Copy link" }).click();
	await expect(page).toHaveTitle(/compare\?t=/);
	const sent = Buffer.from((await page.title()).split("t=")[1], "base64url").toString();
	expect(JSON.parse(sent).a).toEqual(ARTISTS);

	await openPage(page, `compare?period=all-time&t=${link({ p: "all-time", a: [...ARTISTS].reverse() })}`);
	await expect(page.locator(".cmp-result")).toContainText("holds the top artists by listening time");
	await expect(page.locator(".cmp-lines").getByRole("link").first()).toHaveText(/Short, your #1 · Lena's #1/);
});

test("no plays in the period: the days of the link are one press away", async ({ open }) => {
	const { page } = await open({ with: "nothing", reducedMotion: "reduce" });
	await withPlays(page);
	// "This week", said 40 to 60 days ago.
	const days = { p: "this-week", f: day(Date.now() - 60 * DAY), u: day(Date.now() - 40 * DAY) };
	await openPage(page, `compare?period=this-week&t=${link({ ...days, a: ARTISTS })}`);
	const result = page.locator(".cmp-result");
	await expect(result).toContainText("No plays in this period yet.");
	await result.getByRole("button", { name: /^Use my plays from / }).click();
	await expect(page.locator(".cmp-words")).toHaveText("Practically the same playlist");
	await result.getByRole("button", { name: "Back to this week" }).click();
	await expect(result).toContainText("No plays in this period yet.");
});

test("a remembered comparison that loads slowly doesn't push the forms away", async ({ open }) => {
	const { page, context } = await open({ with: "nothing", reducedMotion: "reduce" });
	await withPlays(page);
	let answer = () => {};
	const asked = new Promise<void>((resolve) => {
		answer = resolve;
	});
	await context.route(/api\.listenbrainz\.org.*stats/, async (route) => {
		await asked;
		await route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: { payload: { artists: ARTISTS.map(([artist_name, listen_count]) => ({ artist_name, listen_count })) } },
		});
	});
	await page.evaluate(() => localStorage.setItem("soundtrail:compare-with", "lb:lena"));
	await page.evaluate(() => {
		const tops = new Set<number>();
		Object.assign(window, { tops });
		const look = () => {
			const forms = document.querySelector(".cmp-ways");
			if (forms) tops.add(Math.round(forms.getBoundingClientRect().top));
			requestAnimationFrame(look);
		};
		look();
		location.hash = "#/compare?period=all-time";
	});
	const main = page.locator("main");
	await expect(main).toContainText("Comparing");
	await expect(page.locator(".cmp-ways")).toHaveCount(0);
	answer();
	await expect(page.locator(".cmp-ways")).toBeVisible();
	await settled(page);
	const places = () => page.evaluate(() => (window as unknown as { tops: Set<number> }).tops.size);
	// The first place is noted one frame after it is there.
	await expect.poll(places).toBeGreaterThan(0);
	expect(await places()).toBe(1);
});

test("a ListenBrainz name with older numbers: their days are named, and mine can be the same", async ({ open }) => {
	const { page, context } = await open({ with: "nothing", reducedMotion: "reduce" });
	await withPlays(page);
	const midnight = Math.floor(Date.now() / DAY) * DAY;
	const seconds = (daysAgo: number) => (midnight - daysAgo * DAY) / 1000;
	await context.route(/api\.listenbrainz\.org.*stats/, (route) =>
		route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: {
				payload: {
					artists: ARTISTS.map(([artist_name, listen_count]) => ({ artist_name, listen_count })),
					// This week as it ran 60 days ago, last counted 40 days ago.
					from_ts: seconds(60),
					to_ts: seconds(-3),
					last_updated: seconds(40),
				},
			},
		}),
	);
	await page.evaluate(() => localStorage.setItem("soundtrail:compare-with", "lb:lena"));
	await openPage(page, "compare?period=this-week");
	await page.getByRole("button", { name: /^Use my plays from / }).click();
	await expect(page.locator(".cmp-result")).toContainText("Your side now covers the same days.");
	await expect(page.locator(".cmp-words")).toHaveText("Practically the same playlist");
});
