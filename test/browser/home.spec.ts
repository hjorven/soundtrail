/** Home stays calm: what you picked is kept, and nothing you see is pushed away. */
import { expect, PHONE, settled, test } from "./app";

test("the order and the followed artist are still picked after another page", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	await app.go("");
	const order = page.locator(".dots-order label", { hasText: "Time of day" });
	const artist = page.locator(".dots-artists label").nth(2);
	await order.click();
	await artist.click();
	const name = await artist.innerText();
	await app.go("tracks");
	await page.goBack();
	await settled(page);
	await expect(order.locator("input")).toBeChecked();
	await expect(page.locator(".dots-artists label", { hasText: name }).locator("input")).toBeChecked();
});

test("where a dot is several plays, every column says its number, also an empty one", async ({ open }) => {
	const app = await open({ with: "sample", size: PHONE });
	const { page } = app;
	await app.go("?period=this-year");
	await expect(page.locator("figure:has(.dots) h2")).toContainText("one dot for every");
	await page.locator(".dots-order label", { hasText: "Time of day" }).click();
	const dots = page.locator(".dots");
	await dots.focus();
	await page.keyboard.press("Home");
	for (let hour = 1; hour <= 24; hour++) {
		await expect(dots).toHaveAttribute("aria-valuenow", String(hour));
		await expect(dots).toHaveAttribute("aria-valuetext", /: [\d,]+ plays?$/);
		await page.keyboard.press("ArrowRight");
	}
});

test("the notice about last month needs plays in that month", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const notice = page.locator(".notice-slot .notice");
	const openedOn = async (date: Date) => {
		await page.clock.setFixedTime(date);
		await page.reload();
		await settled(page);
	};
	await app.go("?period=all-time");
	// The export ends today: next month it covers last month, five years on it doesn't.
	const now = new Date();
	await openedOn(new Date(now.getFullYear() + 5, 4, 3, 10));
	await expect(page.locator(".stats:not(.shapes)")).toBeVisible();
	await expect(notice).toHaveCount(0);
	await openedOn(new Date(now.getFullYear(), now.getMonth() + 1, 3, 10));
	await expect(notice).toBeVisible();
});
