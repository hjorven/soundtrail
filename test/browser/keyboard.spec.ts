/** Everything around a page by keyboard alone: periods, source, "More", and where the focus goes. */
import type { Page } from "@playwright/test";
import { DESKTOP, expect, PHONE, settled, test } from "./app";

/** Tab (or back, for what stands above the heading) until the focus is on it, as someone without a mouse would; fails when it can't be reached. */
async function tabTo(page: Page, selector: string, key: "Tab" | "Shift+Tab" = "Tab"): Promise<void> {
	for (let i = 0; i < 200; i++) {
		if (await page.evaluate((s) => !!document.activeElement?.matches(s), selector)) return;
		await page.keyboard.press(key);
	}
	throw new Error(`${key} never reaches ${selector}`);
}
/**
 * The app knows that its menu is closed. The dialog is off the screen at once, but the button hears of it
 * a moment later, and on phones the menu's history entry goes last. A key in between opens nothing.
 */
async function closed(page: Page, button: string): Promise<void> {
	await expect(page.locator(button)).toHaveAttribute("aria-expanded", "false");
	await page.waitForFunction(() => !(window.history.state as { held?: boolean } | null)?.held);
}
const focused = (page: Page) => page.locator(":focus");

test("wide window: the arrow keys go through all periods", async ({ open }) => {
	const { page, go } = await open({ size: { width: 1440, height: 900 } });
	await go("tracks");
	await tabTo(page, ".topbar .chips input", "Shift+Tab");
	const seen = new Set<string>();
	for (let i = 0; i < 8; i++) {
		await expect(page.locator(".topbar .chips input:checked")).toBeFocused();
		seen.add(await page.locator(".topbar .chips input:checked").inputValue());
		await page.keyboard.press("ArrowRight");
	}
	expect([...seen].sort()).toEqual(
		["today", "this-week", "this-month", "last-month", "last-4-weeks", "last-6-months", "this-year", "all-time"].sort(),
	);
	// One stop for all of them.
	await page.keyboard.press("Tab");
	await expect(page.locator(".topbar .chips input:focus")).toHaveCount(0);
});

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE })) {
	test(`the period menu opens, moves, chooses and gives the focus back, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size });
		await go("tracks?period=last-4-weeks");
		await tabTo(page, ".period-btn", "Shift+Tab");
		await page.keyboard.press("Enter");
		const menu = page.getByRole("menu", { name: "Period" });
		await expect(menu.getByRole("menuitemradio")).toHaveCount(8);
		await expect(focused(page)).toHaveText("Last 4 weeks");
		await page.keyboard.press("End");
		await expect(focused(page)).toHaveText("All time");
		await page.keyboard.press("ArrowDown");
		await expect(focused(page)).toHaveText("Today");
		await page.keyboard.press("Escape");
		await expect(menu).toHaveCount(0);
		await closed(page, ".period-btn");
		await expect(page.locator(".period-btn")).toBeFocused();
		await expect(page).toHaveURL(/period=last-4-weeks/);

		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Enter");
		await expect(menu).toHaveCount(0);
		await expect(page).toHaveURL(/period=last-6-months/);
		await expect(page.locator(".period-btn")).toBeFocused();
		await expect(page.locator("#announcer")).toHaveText("Now showing: Last 6 months");
	});

	test(`source menu, ${name}`, async ({ open }) => {
		const { page } = await open({ size });
		const button = ".topbar .source-btn:not(.period-btn)";
		await tabTo(page, button, "Shift+Tab");
		await page.keyboard.press("Space");
		await expect(page.getByRole("menu")).toBeVisible();
		await page.keyboard.press("Tab");
		await expect(page.getByRole("menu")).toHaveCount(0);
		await closed(page, button);
		await page.locator(button).focus();
		await page.keyboard.press("Enter");
		await page.keyboard.press("End");
		await expect(focused(page)).toHaveText("Manage sources");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/#\/sources/);
		await settled(page);
		await expect(page.locator("h1")).toBeFocused();
	});

	test(`the first Tab offers the way past the navigation, ${name}`, async ({ open }) => {
		const { page } = await open({ size });
		await page.reload();
		await settled(page);
		await page.keyboard.press("Tab");
		await expect(focused(page)).toHaveText("Skip to content");
		await expect(focused(page)).toBeInViewport();
		await page.keyboard.press("Enter");
		await expect(page.locator("#main")).toBeFocused();
	});

	test(`a link opens its page with the focus on the heading, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size });
		await go("artists");
		await tabTo(page, ".card-link");
		const artist = (await focused(page).getAttribute("aria-label")) ?? (await focused(page).innerText());
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/#\/artist\?/);
		await settled(page);
		await expect(page.locator("h1")).toBeFocused();
		await expect(page.locator("h1")).toContainText(artist.replaceAll("\u00ad", ""));
		await page.goBack();
		await settled(page);
		await expect(page.locator(".card-link:focus")).toHaveCount(1);
	});
}

test('phone: "More" keeps the focus inside and gives it back', async ({ open }) => {
	const { page } = await open({ size: PHONE });
	await tabTo(page, ".bottom-nav button");
	await page.keyboard.press("Enter");
	const sheet = page.getByRole("dialog", { name: "More pages" });
	await expect(sheet).toBeVisible();
	const links = await sheet.getByRole("link").count();
	expect(links).toBeGreaterThan(5);
	for (let i = 0; i < links + 4; i++) {
		await page.keyboard.press("Tab");
		// The browser's own bar is the one other place Tab may go; the page behind is not.
		expect(
			await page.evaluate(() => {
				const el = document.activeElement;
				return el === document.body || !!el?.closest("dialog");
			}),
		).toBe(true);
	}
	await page.keyboard.press("Escape");
	await expect(sheet).toHaveCount(0);
	await closed(page, ".bottom-nav button");
	await expect(page.locator(".bottom-nav button")).toBeFocused();

	await page.keyboard.press("Enter");
	await tabTo(page, '.sheet a[data-page="genres"]');
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(/#\/genres/);
	await expect(sheet).toHaveCount(0);
	await settled(page);
	await expect(page.locator("h1")).toBeFocused();
});

test("an error after Enter in the field is announced and the focus stays in it", async ({ open }) => {
	const { page, go } = await open({ with: "nothing" });
	const field = page.locator(".connect-form input:not([type=radio]):not([type=file])").first();
	const announcer = page.locator("#announcer");
	await field.focus();
	await page.keyboard.press("Enter");
	await expect(field).toBeFocused();
	await expect(field).toHaveAttribute("aria-invalid", "true");
	await expect(announcer).toHaveText("Error: Enter your ListenBrainz username.");

	// With the key missing the focus moves on to its field, and only that error is said.
	await page.locator("input[value=lastfm]").check();
	await field.fill("someone");
	await page.keyboard.press("Enter");
	await expect(page.locator(".connect-form input[aria-invalid=true]")).toBeFocused();
	await expect(announcer).toHaveText("Error: Enter your Last.fm API key.");

	// The same field on another page.
	await page.locator(".connect-demo button").click();
	await go("compare");
	const name = page.locator("#main form input").first();
	await name.focus();
	await page.keyboard.press("Enter");
	await expect(name).toBeFocused();
	await expect(announcer).toHaveText(/^Error: ./);
});

test('phone with large text: every name in "More" is whole', async ({ open }) => {
	// German has the longest names.
	const { page } = await open({ size: { width: 320, height: 568 }, locale: "de-DE" });
	// Stands in for the browser's own text size, which a test can't set in all three browsers.
	await page.addStyleTag({ content: "html { font-size: 24px } body { font-size: 1rem }" });
	await page.locator(".bottom-nav button").click();
	const cut = await page.locator(".sheet-item").evaluateAll((items) =>
		items
			.filter((el) => {
				const text = document.createRange();
				text.selectNodeContents(el);
				return text.getBoundingClientRect().right > el.getBoundingClientRect().right;
			})
			.map((el) => el.textContent),
	);
	expect(cut).toEqual([]);
});
