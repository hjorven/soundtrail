/** Two albums and two artists of one name from an online source: every link opens the one it is on. */
import type { Page } from "@playwright/test";
import { type App, expect, openPage, settled, test } from "./app";

const spotify = (c: string) => ({ externalIds: { spotify: [c.repeat(22)] } });
const weezer = (id: number, plays: number) => ({
	streams: plays,
	playedMs: plays * 200_000,
	album: { id, name: "Weezer", artists: [{ name: "Weezer" }], ...spotify(`${id % 10}`) },
});
const nova = (id: number, plays: number) => ({
	streams: plays,
	playedMs: plays * 200_000,
	artist: { id, name: "Nova", ...spotify(`${id % 10}`) },
});
const song = (id: number, name: string, artist: number, album: number, plays: number) => ({
	streams: plays,
	playedMs: plays * 200_000,
	track: {
		id,
		name,
		artists: [{ id: artist, name: artist > 30 ? "Weezer" : "Nova" }],
		albums: [{ id: album, name: "Weezer" }],
		...spotify(`${id}`),
	},
});
const ITEMS: Record<string, object> = {
	albums: [{ ...weezer(13, 900), album: { ...weezer(13, 900).album, name: "Blue" } }, weezer(11, 800), weezer(12, 300)],
	artists: [nova(21, 700), nova(22, 200)],
	tracks: [
		song(1, "Buddy", 31, 11, 500),
		song(2, "Island", 31, 12, 300),
		song(3, "First", 21, 11, 90),
		song(4, "Second", 22, 11, 80),
	],
};

/** stats.fm with Plus, with the lists above; four weeks know only the first album of the two. */
async function online(open: (start: object) => Promise<App>): Promise<Page> {
	const { page, context } = await open({ with: "nothing" });
	await context.route("https://api.stats.fm/**", (route) => {
		const url = new URL(route.request().url());
		const kind = url.pathname.split("/").at(-1) ?? "";
		const month = kind === "albums" && Number(url.searchParams.get("after")) > Date.now() - 40 * 86_400_000;
		const items = month ? [weezer(11, 80)] : (ITEMS[kind] ?? (kind === "dates" || kind === "stats" ? {} : []));
		return route.fulfill({ json: { items }, headers: { "access-control-allow-origin": "*" } });
	});
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "someone", isPlus: true }));
		localStorage.setItem("listening-stats:active-provider", "statsfm");
	});
	await page.reload();
	await settled(page);
	await openPage(page, "albums?period=all-time");
	return page;
}
const line = (page: Page) => page.locator(".hero-meta");
const songs = (page: Page) => page.locator(".artist-track-name");

test("both albums of one name open from the list, with their own numbers and songs, and Back finds the card", async ({
	open,
}) => {
	const page = await online(open);
	const cards = page.locator("#main .card-link", { hasText: "Weezer" });
	for (const [at, rank, plays, its] of [
		[1, 3, 300, "Island"],
		[0, 2, 800, "Buddy"],
	] as const) {
		await cards.nth(at).click();
		await expect(line(page)).toContainText(new RegExp(`#${rank} .*${plays}\\splays`));
		await settled(page);
		await expect(songs(page).first()).toHaveText(its);
		await expect(page.getByText("have this name")).toHaveCount(0);
		await page.goBack();
		await expect(cards.nth(at)).toBeFocused();
	}
	// From the song list too.
	await openPage(page, "tracks?period=all-time");
	await page.locator("li.row", { hasText: "Island" }).locator(".row-cell .name-link").click();
	await expect(line(page)).toContainText(/#3 .*300\splays/);
});

test("a link without an id says that there are several, and leads to the other one", async ({ open }) => {
	const page = await online(open);
	await openPage(page, "album?name=Weezer&artist=Weezer&period=all-time");
	await expect(line(page)).toContainText(/#2 .*800\splays/);
	const note = page.locator(".note", { hasText: "Several albums in your top 50" });
	await note.getByRole("link", { name: /#3 Weezer/ }).click();
	await expect(line(page)).toContainText(/#3 .*300\splays/);
	await expect(note).toHaveCount(0);
});

test("in a period without this album, the other one's numbers aren't shown as its own", async ({ open }) => {
	const page = await online(open);
	await page.locator("#main .card-link", { hasText: "Weezer" }).nth(1).click();
	await expect(line(page)).toContainText(/300\splays/);
	await openPage(page, "album?name=Weezer&artist=Weezer&id=statsfm-12&period=last-4-weeks");
	await expect(line(page)).toContainText("Not ");
	await expect(line(page)).not.toContainText("80");
	await expect(page.locator(".note", { hasText: "an album with the same name" })).toContainText(/80\splays/);
});

test("two artists of one name: each card opens its own page with its own songs", async ({ open }) => {
	const page = await online(open);
	for (const [at, plays, its, other] of [
		[1, 200, "Second", "First"],
		[0, 700, "First", "Second"],
	] as const) {
		await openPage(page, "artists?period=all-time");
		await page.locator("#main .card-link", { hasText: "Nova" }).nth(at).click();
		await expect(line(page)).toContainText(new RegExp(`${plays}\\splays`));
		await settled(page);
		await expect(songs(page).filter({ hasText: its })).toHaveCount(1);
		await expect(songs(page).filter({ hasText: other })).toHaveCount(0);
	}
	await openPage(page, "artist?name=Nova&period=all-time");
	await expect(page.locator(".note", { hasText: "Several artists" })).toBeVisible();
});

test("Last.fm has no ids: the album with a guest and the one without open from their own cards", async ({ open }) => {
	const { page, context } = await open({ with: "nothing" });
	const album = (name: string, artist: string, plays: number) => ({
		name,
		artist: { name: artist, "#text": artist },
		playcount: `${plays}`,
	});
	const albums = [album("Else", "Mara", 900), album("Nebel", "Edda feat. Kontra", 500), album("Nebel", "Edda", 300)];
	await context.route("https://ws.audioscrobbler.com/**", (route) => {
		const attr = { total: "1700", totalPages: "1" };
		return route.fulfill({
			json: {
				user: { name: "mo", playcount: "1700", registered: { unixtime: "1500000000" } },
				topalbums: { album: albums, "@attr": attr },
				topartists: { artist: [], "@attr": attr },
				toptracks: { track: [], "@attr": attr },
				recenttracks: { track: [], "@attr": attr },
			},
			headers: { "access-control-allow-origin": "*" },
		});
	});
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:lastfm-provider", JSON.stringify({ username: "mo", apiKey: "a".repeat(32) }));
		localStorage.setItem("listening-stats:active-provider", "lastfm");
	});
	await page.reload();
	await settled(page);
	for (const [at, rank, plays] of [
		[0, 2, 500],
		[1, 3, 300],
	] as const) {
		await openPage(page, "albums?period=all-time");
		await page.locator("#main .card-link", { hasText: "Nebel" }).nth(at).click();
		await expect(line(page)).toContainText(new RegExp(`#${rank} .*${plays}\\splays`));
	}
	// The other one is a click away, also without an id.
	const note = page.locator(".note", { hasText: "This is #3." });
	await note.getByRole("link", { name: /#2 Nebel/ }).click();
	await expect(line(page)).toContainText(/#2 .*500\splays/);
});
