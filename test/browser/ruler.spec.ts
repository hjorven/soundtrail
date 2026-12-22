/** The time ruler under a hand and on the keyboard: what is chosen, and what only looked like it. */
import type { Page } from "@playwright/test";
import { expect, PHONE, settled, test } from "./app";

const period = (page: Page) =>
	page.evaluate(() => new URLSearchParams(location.hash.split("?")[1]).get("period") ?? "");

/** Presses the middle of the chosen part, moves by each of these distances, and lets go. */
async function drag(page: Page, ...by: number[]): Promise<void> {
	const box = await page.locator(".ruler-grip.is-all").boundingBox();
	if (!box) throw new Error("no ruler");
	const [x, y] = [box.x + box.width / 2, box.y + 14];
	await page.mouse.move(x, y);
	await page.mouse.down();
	for (const dx of by) {
		await page.mouse.move(x + dx, y, { steps: 4 });
		// The page has followed by then.
		await page.waitForTimeout(150);
	}
	await page.mouse.up();
	await settled(page);
}

for (const [name, size] of Object.entries({ desktop: undefined, phone: PHONE }))
	test(`the same days again leave a named period as it is, ${name}`, async ({ open }) => {
		const { page, go } = await open({ with: "export", size });
		for (const id of ["this-year", "last-4-weeks"]) {
			await go(`tracks?period=${id}`);
			await drag(page, 5);
			expect(await period(page), "a tremble").toBe(id);
			await drag(page, -40, 0);
			expect(await period(page), "there and back").toBe(id);
		}
	});

test("last month goes on to today and comes back whole", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("tracks?period=last-month");
	const whole = page.locator(".ruler-grip.is-all");
	const month = await whole.getAttribute("aria-valuetext");
	await whole.press("End");
	await expect.poll(() => period(page)).toMatch(/\.\./);
	expect(await whole.getAttribute("aria-valuetext")).not.toBe(month);
	await whole.press("PageDown");
	await expect(whole).toHaveAttribute("aria-valuetext", month ?? "");
});

test("a period from before the first play has the same name on the ruler and the page", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("tracks?period=2015-01-01..2015-12-31");
	await expect(page.locator(".ruler-text strong")).toHaveText("2015");
	await expect(page.locator(".ruler-ring")).toHaveCount(0);
	await page.locator(".ruler-grip").press("ArrowRight");
	await expect(page.locator(".ruler-ring")).toHaveCount(1);
	await expect.poll(() => period(page)).not.toContain("2015");
});

test("Back in the middle of a move shows the page before with its own period", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("artists?period=this-year");
	await go("tracks?period=this-year");
	await page.locator(".ruler-grip.is-from").press("End");
	await page.goBack();
	await expect(page).toHaveURL(/#\/artists/);
	await settled(page);
	// Longer than a key waits before it counts.
	await page.waitForTimeout(800);
	expect(await period(page)).toBe("this-year");
});
