/** Back around menus that are no longer open. Browsers differ in how they walk their history, so all three run it. */
import type { Page } from "@playwright/test";
import { expect, PHONE, settled, test } from "./app";

const sheet = (page: Page) => page.locator("dialog[open]");
/** The history stands on a page, not on the entry of a menu. */
const onPage = (page: Page) =>
	page.waitForFunction(() => {
		const state = window.history.state as { visit?: string; held?: boolean } | null;
		return !!state?.visit && !state.held;
	});

test("Back works at once after a reload with a menu open", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await go("tracks");
	await go("albums");
	await page.locator(".bottom-nav button").click();
	await expect(sheet(page)).toBeVisible();
	await page.reload();
	await settled(page);
	await onPage(page);
	await expect(page).toHaveURL(/#\/albums/);
	await page.goBack();
	await expect(page).toHaveURL(/#\/tracks/);
});

test("Back works at once after closing a menu and going Forward", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await go("tracks");
	await go("genres");
	await page.locator(".period-btn").click();
	// Choosing in the menu changes the address of both entries, one after the other.
	await page.getByRole("menuitemradio", { name: "This year" }).click();
	await expect(sheet(page)).toHaveCount(0);
	await onPage(page);
	await page.evaluate(() => window.history.forward());
	// Forward has nothing to show: it ends where it began. Give it the time to get there.
	await page.waitForTimeout(300);
	await onPage(page);
	await expect(page).toHaveURL(/#\/genres\?period=this-year/);
	await page.goBack();
	await expect(page).toHaveURL(/#\/tracks/);
});
