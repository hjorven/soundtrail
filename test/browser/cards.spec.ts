/** Share cards as they are drawn: whole words, who took the photos, and why a video ended. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./app";

/** Keeps every text drawn on a canvas. */
const keepTexts = () => {
	const drawn: string[] = [];
	Object.assign(window, { drawn });
	const { fillText } = CanvasRenderingContext2D.prototype;
	CanvasRenderingContext2D.prototype.fillText = function (...args) {
		drawn.push(args[0]);
		return fillText.apply(this, args);
	};
};
const drawn = (page: Page) =>
	page.evaluate(() => (window as unknown as { drawn: string[] }).drawn.map((x) => x.replace(/\u00a0/g, " ")));

for (const locale of ["de-DE", "en-US"])
	test(`no time of day is cut on a card, ${locale}`, async ({ open }) => {
		const { page, go } = await open({ locale, motion: "off", before: keepTexts });
		for (const what of ["glance", "numbers", "persona", "receipt", "tour"])
			for (const format of ["story", "square", "wide"])
				await go(`share?period=this-year&what=${what}&format=${format}`);
		const texts = await drawn(page);
		expect(texts.filter((x) => /\d.*…$/.test(x))).toEqual([]);
		expect(texts).toContainEqual(expect.stringMatching(locale === "de-DE" ? /um \d\d:00 Uhr$/ : /around \d+ [ap]m$/));
	});

for (const locale of ["es-ES", "fr-FR", "it-IT", "nl-NL", "pl-PL", "pt-BR"])
	test(`the numbers card says every label whole, ${locale}`, async ({ open }) => {
		const { page, go } = await open({ locale, motion: "off", before: keepTexts });
		for (const format of ["story", "square", "wide"]) await go(`share?period=this-year&what=numbers&format=${format}`);
		const texts = await drawn(page);
		expect(texts.length).toBeGreaterThan(20);
		expect(texts.filter((x) => x.endsWith("…"))).toEqual([]);
	});

test("the card names who took its photos", async ({ open }) => {
	const app = await open({ with: "export", locale: "en-US", motion: "off", before: keepTexts });
	// Firefox and Chromium don't take an SVG file for a card.
	await app.context.route("https://thumb.wikimedia.org/**", (route) =>
		route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			contentType: "image/png",
			body: readFileSync("src/web/public/icon-192.png"),
		}),
	);
	await app.go("artists?period=all-time");
	await expect(app.page.locator('img[src*="thumb.wikimedia.org"]').first()).toBeVisible({ timeout: 30_000 });
	await app.go("share?what=artists&period=all-time&count=3");
	const card = app.page.locator(".share-canvas");
	await expect(card).toHaveAttribute("aria-label", /Photo: Jane Doe \(CC\sBY-SA\s4\.0\)$/, { timeout: 30_000 });
	expect(await drawn(app.page)).toContain("Photo: Jane Doe (CC BY-SA 4.0)");
	// Without pictures there is nobody to name.
	await app.go("share?what=artists&period=all-time&count=3&pictures=off");
	await expect(card).not.toHaveAttribute("aria-label", /Photo:/);
	expect(app.blocked).toEqual([]);
});

test("a video that Back stopped says why, also when card and period change at once", async ({ open, browserName }) => {
	test.skip(browserName === "webkit", "WebKit on Linux has nothing to make a video with");
	const { page, go } = await open({ locale: "en-US" });
	await go("share?what=tracks&period=this-year");
	await go("share?what=artists&period=all-time");
	const video = page.getByRole("button", { name: "Video (5 s)" });
	await video.click();
	await expect(page.locator(".share-progress")).toBeVisible();
	await page.goBack();
	const status = page.locator(".share-status");
	await expect(status).toContainText("The video was stopped because the card changed.");
	await expect(page).toHaveURL(/what=tracks/);
	// Longer than it takes the period to follow the card.
	await page.waitForTimeout(1200);
	await expect(status).toContainText("The video was stopped because the card changed.");
	// The next choice is a new one.
	await page.locator('.share-controls input[value="lineup"]').locator("xpath=ancestor::label").click();
	await expect(status).toHaveCount(0);
});
