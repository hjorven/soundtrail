/** Share cards and headings while the numbers are of different ages: no date over numbers from another day. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

const card = (page: Page) => page.locator(".share-canvas:not(.is-waiting)[role=img]");
const NAMES = ["Nova Hafen", "Kite Lane", "Low Tide", "Mira Sol"];

/** stats.fm whose numbers grow by 100 plays a day. */
function statsFm(url: URL, day: number): unknown {
	const path = url.pathname;
	const row = (i: number, extra: object) => ({
		position: i + 1,
		streams: day * 10 - i,
		playedMs: (day * 10 - i) * 180_000,
		...extra,
	});
	const artist = (name: string, id: number) => ({ id, name, genres: ["pop"] });
	if (path.endsWith("/users/mo")) return { item: { id: "mo", customId: "mo", isPlus: true } };
	if (path.endsWith("/streams/stats"))
		return {
			items: { count: day * 100, durationMs: day * 3_600_000, cardinality: { tracks: day * 10, artists: day } },
		};
	if (path.endsWith("/top/artists")) return { items: NAMES.map((n, i) => row(i, { artist: artist(n, i) })) };
	if (path.endsWith("/top/tracks"))
		return {
			items: NAMES.map((n, i) => row(i, { track: { id: i, name: `Song ${i}`, artists: [artist(n, i)], albums: [] } })),
		};
	if (path.endsWith("/top/genres")) return { items: ["pop", "indie"].map((tag, i) => row(i, { genre: { tag } })) };
	if (path.endsWith("/dates")) {
		const each = (n: number, from: number) =>
			Object.fromEntries(Array.from({ length: n }, (_, i) => [i + from, { count: i, durationMs: i * 60_000 }]));
		return { items: { hours: each(24, 0), weekDays: each(7, 1), monthDays: each(28, 1) } };
	}
	return { items: [] };
}

/** One browser over several days in December 2026. */
async function december({ page, context }: App) {
	const net = { day: 20, fails: /^$/ };
	await context.route("https://api.stats.fm/**", (route) => {
		const url = new URL(route.request().url());
		if (net.fails.test(url.pathname)) return route.abort();
		return route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: statsFm(url, net.day),
		});
	});
	const visit = async (day: number, hash: string, fails = /^$/) => {
		Object.assign(net, { day, fails });
		await page.clock.setFixedTime(new Date(`2026-12-${day}T17:00:00+01:00`));
		// Another address, so that the page really loads again.
		await page.goto(`${new URL(page.url()).origin}/?${day}#/${hash}`);
		await settled(page);
	};
	return visit;
}
const STATSFM = {
	"listening-stats:statsfm": JSON.stringify({ username: "mo", isPlus: true }),
	"listening-stats:active-provider": "statsfm",
};

test("copies from two days never share a card or a date", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off", localStorage: STATSFM });
	const { page } = app;
	const visit = await december(app);
	for (const other of ["artists", ""]) await visit(20, `${other}?period=this-month`);
	await expect(page.locator(".hero-meta")).toContainText("10% of everything you played");
	await visit(20, "share?what=glance&period=this-month");
	await expect(card(page)).toHaveAttribute(
		"aria-label",
		/Dec\s1\sto\s20,\s2026.*Nova Hafen, 200\splays.*20\shr\sof music/,
	);
	// Two days later only the totals come through.
	await visit(22, "share?what=glance&period=this-month", /top\//);
	await expect(page.locator(".share-empty")).toContainText("from different times");
	await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);

	// Without a network there are copies from both days.
	await visit(23, "share?what=numbers&period=this-month", /./);
	const numbers = await card(page).getAttribute("aria-label");
	expect(numbers).toMatch(/Dec\s1\sto\s22,\s2026.*22\shr\sof music.*Plays: 2,200/);
	expect(numbers).not.toContain("Nova Hafen");
	await openPage(page, "share?what=receipt&period=this-month");
	const receipt = await card(page).getAttribute("aria-label");
	expect(receipt).toMatch(/Dec\s1\sto\s20,\s2026.*Song 0, Nova Hafen, Plays: 200/);
	expect(receipt).not.toMatch(/2,200|22\shr/);

	// The heading over both says so instead of naming one date.
	await openPage(page, "?period=this-month");
	await expect(page.locator("h1 .kicker").first()).toContainText("This month · some numbers are older");
	// 200 plays from one day are no share of 2,200 from another.
	await expect(page.locator(".hero-name")).toHaveText("Nova Hafen");
	await expect(page.locator(".hero-meta")).not.toContainText("of everything you played");
	await openPage(page, "artists?period=this-month");
	await expect(page.locator("h1 .kicker").first()).toContainText("This month · Dec 1 to 20, 2026");
});

test("the card waits for the new numbers after an import", async ({ open }) => {
	const plays = (artist: string, n: number, minutes = 0) =>
		JSON.stringify(
			Array.from({ length: n }, (_, i) =>
				entry(Date.now() - (i + 1) * 3_600_000 - minutes * 60_000, `Song ${i}`, artist),
			),
		);
	const { page } = await open({ with: "nothing", motion: "off" });
	await importFile(page, "Streaming_History_Audio_2025_0.json", plays("Old Name", 200));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	await openPage(page, "share?what=artists&period=all-time");
	await expect(card(page)).toHaveAttribute("aria-label", /1\. Old Name, 200\splays/);

	// From here on reading takes a while, as with a large history.
	await page.evaluate(() => {
		const get = IDBObjectStore.prototype.get;
		const getAll = IDBObjectStore.prototype.getAll;
		const slow = (real: (...a: never[]) => IDBRequest) =>
			function (this: IDBObjectStore, ...a: never[]) {
				const end = performance.now() + 60;
				while (performance.now() < end);
				return real.apply(this, a);
			};
		IDBObjectStore.prototype.get = slow(get as never) as never;
		IDBObjectStore.prototype.getAll = slow(getAll as never) as never;
		// Every frame: what could be downloaded right now.
		const seen: string[] = [];
		Object.assign(window, { seen });
		const look = () => {
			const words = document.querySelector(".share-canvas[role=img]")?.getAttribute("aria-label");
			const button = [...document.querySelectorAll<HTMLButtonElement>(".share-actions button")].find(
				(b) => b.textContent === "Download",
			);
			if (words && button && !button.disabled && seen.at(-1) !== words) seen.push(words);
			requestAnimationFrame(look);
		};
		look();
	});
	await openPage(page, "sources?add=import");
	await page.evaluate(() => {
		(window as unknown as { seen: string[] }).seen.length = 0;
	});
	await page.locator(".drop-zone input[type=file]").setInputFiles({
		name: "Streaming_History_Audio_2025_1.json",
		mimeType: "application/json",
		buffer: Buffer.from(plays("New Name", 300, 20).replaceAll("Song ", "Tune ")),
	});
	await expect(page.locator("#main")).toContainText(/plays added/i);
	await page.evaluate(() => {
		location.hash = "#/share?what=artists&period=all-time";
	});
	await expect(card(page)).toHaveAttribute("aria-label", /1\. New Name/);
	const read = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
	// The new card is noted one frame after it is there.
	await expect.poll(async () => (await read()).length).toBeGreaterThan(0);
	const seen = await read();
	for (const words of seen) expect(words).toContain("New Name");
});
