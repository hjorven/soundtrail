/** "On this day" as a share card: opened from Home, with the numbers Home shows. */
import { readFileSync } from "node:fs";
import { expect, PHONE, test } from "./app";

test("a memory on Home becomes a card with the same day, song and total", async ({ open }) => {
	const { page } = await open({ with: "export", size: PHONE, motion: "off" });
	const day = page.locator(".otd-days .otd-card").first();
	const total = await day.locator(".otd-sum p").first().innerText();
	const song = await day.locator(".otd-name").first().innerText();
	const value = await day.locator(".otd-value").first().innerText();
	await day.locator(".otd-share").click();

	const card = page.locator(".share-canvas:not(.is-waiting)[role=img]");
	const words = (await card.getAttribute("aria-label")) ?? "";
	expect(words).toMatch(/^A year ago today, /);
	expect(words).toContain(song);
	expect(words).toContain(value);
	// "12 plays, 40 min, mostly …"
	expect(words).toContain(total.split(", ").slice(0, 2).join(", "));

	const wait = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download" }).click();
	const file = await wait;
	expect(file.suggestedFilename()).toMatch(/^soundtrail-memory-\d{4}-\d\d-\d\d-story\.png$/);
	expect(readFileSync(await file.path()).readUInt32BE(16)).toBe(1080);

	// Another card and back: the day stays in the address.
	await page.getByRole("radio", { name: "Lineup", exact: true }).click();
	await expect(page).not.toHaveURL(/what=memory/);
	await page.getByRole("radio", { name: "Memory", exact: true }).click();
	await expect(card).toHaveAttribute("aria-label", words);

	await page.goBack();
	await expect(page.locator(".otd-share").first()).toBeVisible();
});
