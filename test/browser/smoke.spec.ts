/**
 * The short run through the app that every browser has to pass (Chromium, Firefox, WebKit): start,
 * import, all pages, a card to download, open without a network, a new release.
 */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { DESKTOP, expect, PAGES, PHONE, settled, test } from "./app";
import { NEXT_RELEASE, type Site, serve } from "./server";

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE })) {
	test(`the sample data opens on every page, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size });
		for (const p of PAGES.sample) {
			await go(p);
			await expect(page.locator("#main h1").first(), p).toBeVisible();
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(1);
		}
	});

	test(`an import fills the pages and is still there after a reload, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size, with: "export", locale: "de-DE" });
		await go("artists?period=all-time");
		const cards = await page.locator(".card-link").count();
		expect(cards).toBeGreaterThan(20);
		await page.reload();
		await settled(page);
		await expect(page.locator(".card-link")).toHaveCount(cards);
		for (const p of PAGES.export) await go(p);
	});
}

test("a share card downloads as a picture", async ({ open }) => {
	const { page, go } = await open();
	await go("share");
	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download", exact: true }).click();
	const file = await (await download).path();
	const png = readFileSync(file);
	expect(png.subarray(1, 4).toString()).toBe("PNG");
	// Story 9:16, the shape it starts with.
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
	// An empty card would be far smaller.
	expect(png.length).toBeGreaterThan(50_000);
});

test.describe("with its service worker", () => {
	/** The app has stored itself and answers for this tab. waitForFunction takes the promise of an async check for a yes. */
	const stored = (page: Page) =>
		expect
			.poll(() =>
				page.evaluate(async () => {
					const reg = await navigator.serviceWorker.getRegistration();
					return !!navigator.serviceWorker.controller && reg?.active?.state === "activated" && !reg.installing;
				}),
			)
			.toBe(true);
	// A server of its own: these tests break it.
	let own: Site;
	test.beforeEach(async () => {
		own = await serve();
	});
	test.afterEach(() => own.stop());

	for (const [how, mode] of [
		["answers with an error", "error"],
		["never answers", "hang"],
		["is gone", "gone"],
	] as const)
		test(`opens when the server ${how}`, async ({ open }) => {
			const { page, go } = await open({ serviceWorkers: "allow", site: own });
			await stored(page);
			if (mode === "gone") await own.stop();
			else own.mode = mode;
			await page.reload();
			await settled(page);
			await expect(page.locator(".demo-banner")).toBeVisible();
			// Pages that this visit has not opened yet come from the stored copy too.
			for (const p of ["genres", "share", "times"]) await go(p);
		});

	test("a page that loaded past the worker gets it all the same", async ({ open, browserName }) => {
		test.skip(browserName !== "chromium", "only Chromium can load a page past its worker on request");
		const { page, context } = await open({ serviceWorkers: "allow", site: own });
		await stored(page);
		const cdp = await context.newCDPSession(page);
		await Promise.all([page.waitForEvent("load"), cdp.send("Page.reload", { ignoreCache: true })]);
		await stored(page);
	});

	test("another language is one click away and opens without a server", async ({ open }) => {
		const { page } = await open({ with: "nothing", serviceWorkers: "allow", site: own });
		await page.locator(".footer-langs").getByRole("button", { name: "Polski" }).click();
		await expect(page.locator("html")).toHaveAttribute("lang", "pl");
		await stored(page);
		// Only the language that is read is kept.
		await expect
			.poll(() =>
				page.evaluate(async () => {
					const found: string[] = [];
					for (const name of await caches.keys())
						for (const { url } of await (await caches.open(name)).keys())
							found.push(...(/part-[a-z]{2}-/.exec(url) ?? []));
					return found.sort().join();
				}),
			)
			.toBe("part-de-,part-pl-");
		await own.stop();
		await page.reload();
		await expect(page.locator("html")).toHaveAttribute("lang", "pl");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Weź swoją muzykę ze sobą.");
	});

	test("a new release loads at a page change and keeps what is on screen", async ({ open }) => {
		const { page, go } = await open({ serviceWorkers: "allow", site: own });
		await stored(page);
		const script = () => page.evaluate(() => document.querySelector<HTMLScriptElement>("script[src]")?.src ?? "");
		expect(await script()).not.toMatch(NEXT_RELEASE);
		own.deploy();
		// The new worker tells the open tabs once it has taken over; the app hears the same message.
		await page.evaluate(async () => {
			const told = new Promise((done) => navigator.serviceWorker.addEventListener("message", done, { once: true }));
			await (await navigator.serviceWorker.getRegistration())?.update();
			await told;
		});
		// Nothing reloads under someone who is reading.
		await page.waitForTimeout(500);
		expect(await script()).not.toMatch(NEXT_RELEASE);
		await page.evaluate(() => {
			location.hash = "#/artists";
		});
		await expect.poll(() => script().catch(() => "")).toMatch(NEXT_RELEASE);
		await settled(page);
		await expect(page).toHaveURL(/#\/artists/);
		await expect(page.locator(".demo-banner")).toBeVisible();
		await go("tracks");
	});
});
