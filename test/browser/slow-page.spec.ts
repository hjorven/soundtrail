/** A slow network: the code of the next page is still on its way while the page before is in use. */
import { expect, settled, test } from "./app";

test("a period chosen while the next page loads doesn't lose that page", async ({ open }) => {
	const { page, context } = await open({ with: "export" });
	let release = () => {};
	const held = new Promise<void>((done) => {
		release = done;
	});
	await context.route(/\/part-genre-/, async (route) => {
		await held;
		await route.continue();
	});
	await page.reload();
	await settled(page);
	await page.evaluate(() => {
		location.hash = "#/genre?name=electronic";
	});
	await page.locator(".period-btn").click();
	await page.getByRole("menuitemradio", { name: "This week" }).click();
	await expect(page.locator(".period-btn")).toContainText("This week");
	release();
	await expect(page.locator("#main h1")).toContainText("Electronic");
	await expect(page).toHaveURL(/#\/genre\?name=electronic&period=this-week/);
	await page.goBack();
	await expect(page.locator("#main h1")).not.toContainText("Electronic");
});
