/** The address, the period and Back when two things happen at once: another tab, a menu that is still closing, a page that is still loading. */
import type { Page } from "@playwright/test";
import { type App, expect, PHONE, settled, test } from "./app";

const period = (page: Page) => page.locator(".period-btn-name");
const heading = (page: Page) => page.locator("#main h1");
const pick = async (page: Page, name: string) => {
	await page.locator(".period-btn").click();
	await page.getByRole("menuitemradio", { name }).click();
	await expect(period(page)).toHaveText(name);
};

test("a link shows its period even when another tab chose the same one before", async ({ open }) => {
	const { page, context, go } = await open({ with: "export" });
	await go("tracks?period=last-4-weeks");
	const other = await context.newPage();
	await other.goto(page.url());
	await settled(other);
	await pick(other, "This year");
	await expect(period(page)).toHaveText("4 weeks");

	await go("artists?period=this-year");
	await expect(period(page)).toHaveText("This year");
	await expect(page).toHaveURL(/#\/artists\?period=this-year/);
	// The other way round: what this tab chose is not taken over there, and its own choice holds.
	await go("artists?period=today");
	await expect(period(other)).toHaveText("This year");
	await other.evaluate(() => (location.hash = "#/albums?period=today"));
	await expect(heading(other)).toContainText("Albums");
	await expect(period(other)).toHaveText("Today");
});

test('"Share" on "Your year" opens the year whatever another tab looks at', async ({ open }) => {
	const { page, context, go } = await open({ with: "export" });
	await go("tracks?period=last-4-weeks");
	const other = await context.newPage();
	await other.goto(page.url());
	await settled(other);
	await pick(other, "This year");
	await go("year");
	// The address "Share" leads to from there.
	await page.evaluate(() => (location.hash = `#/share?what=glance&year=${new Date().getFullYear()}`));
	await expect(page).toHaveURL(/#\/share\?what=glance&period=this-year/);
	await expect(period(page)).toHaveText("This year");
});

test("the period menu stays open when it is opened again at once", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await go("artists?period=last-4-weeks");
	await go("tracks?period=last-4-weeks");
	const menu = page.locator("dialog[open]");
	const held = () => page.evaluate(() => (window.history.state as { held?: boolean } | null)?.held ?? false);
	for (let i = 0; i < 12; i++) {
		await page.locator(".period-btn").focus();
		await page.keyboard.press("Enter");
		await expect.poll(held).toBe(true);
		// Pressed as soon as the button knows that its menu is closed: the step back is still on its way then.
		// Earlier the press would be lost, and a key sent from here comes too late in some browsers.
		await page.locator(".period-btn").evaluate((button) => {
			new MutationObserver((_, watch) => {
				if (button.getAttribute("aria-expanded") !== "false") return;
				watch.disconnect();
				(button as HTMLElement).click();
			}).observe(button, { attributes: true });
		});
		await page.keyboard.press(i % 2 ? "ArrowUp" : "ArrowDown");
		await page.keyboard.press("Enter");
		await page.waitForTimeout(200);
		await expect(menu).toBeVisible();
		// The menu has its entry, so Back closes it and leaves the page alone.
		await expect.poll(held).toBe(true);
		await page.goBack();
		await expect(menu).toHaveCount(0);
		await expect(page).toHaveURL(new RegExp(`#/tracks\\?period=${i % 2 ? "last-4-weeks" : "last-6-months"}$`));
	}
	await page.goBack();
	await expect(page).toHaveURL(/#\/artists/);
});

test("opened again and closed before the step back is done, the menu leaves no entry behind", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await go("artists");
	await go("tracks");
	await page.locator(".period-btn").click();
	await page.waitForFunction(() => (window.history.state as { held?: boolean } | null)?.held);
	await page.evaluate(() => {
		const back = window.history.back.bind(window.history);
		window.history.back = () => {
			window.history.back = back;
			// The step comes late, as on a slow phone.
			setTimeout(back, 300);
			setTimeout(() => document.querySelector<HTMLElement>(".period-btn")?.click(), 20);
			setTimeout(() => document.querySelector("dialog")?.close(), 100);
		};
		document.querySelector("dialog")?.close();
	});
	await page.waitForTimeout(600);
	await expect(page.locator("dialog")).toHaveCount(0);
	await page.goBack();
	await expect(page).toHaveURL(/#\/artists/);
});

/** An artist page opened from the list, where the period was changed; the code of the pages in `parts` hangs. */
async function slowArtist({ page, context, go }: App, parts: RegExp): Promise<() => void> {
	let release = () => {};
	const held = new Promise<void>((done) => {
		release = done;
	});
	await go("tracks?period=today");
	await go("artists?period=last-4-weeks");
	await page.locator("#main .card-link").first().click();
	await expect(page).toHaveURL(/#\/artist\?/);
	await settled(page);
	await pick(page, "This year");
	await context.route(parts, async (route) => {
		await held;
		await route.continue();
	});
	await page.reload();
	await settled(page);
	return release;
}

/** The address changes at once, the page before stays. */
async function click(page: Page, to: "albums" | "genres"): Promise<void> {
	await page.locator(`.sidebar a[href^="#/${to}"]`).click();
	await expect(page).toHaveURL(new RegExp(`#/${to}`));
	await expect(page.locator(".back-link")).toBeVisible();
}

for (const clicks of [["albums"], ["albums", "genres"]] as const)
	test(`the link back works while ${clicks.join(" and ")} still load`, async ({ open }) => {
		const app = await open({ with: "export" });
		const { page } = app;
		const release = await slowArtist(app, /\/part-(albums|genres)-/);
		for (const to of clicks) await click(page, to);
		await page.locator(".back-link").click();
		await expect(page).toHaveURL(/#\/artists\?period=this-year/);
		await expect(heading(page)).toContainText("Artists");
		await expect(period(page)).toHaveText("This year");
		release();
		await settled(page);
		await expect(page).toHaveURL(/#\/artists\?period=this-year/);
		await page.goBack();
		await expect(page).toHaveURL(/#\/tracks\?period=today/);
		await expect(period(page)).toHaveText("Today");
	});

test("a way back that was given up doesn't hold on to the period", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const release = await slowArtist(app, /\/part-artists-/);
	await page.locator(".back-link").click();
	await expect(page).toHaveURL(/#\/artists/);
	await page.goForward();
	await expect(page).toHaveURL(/#\/artist\?/);
	await page.goBack();
	release();
	await expect(heading(page)).toContainText("Artists");
	await expect(period(page)).toHaveText("4 weeks");
	await expect(page).toHaveURL(/#\/artists\?period=last-4-weeks/);
});

test("the link back after the browser's Back doesn't go one page too far", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const release = await slowArtist(app, /\/part-artists-/);
	await page.goBack();
	await expect(page).toHaveURL(/#\/artists/);
	await expect(page.locator(".back-link")).toBeVisible();
	await page.locator(".back-link").click();
	await page.waitForTimeout(300);
	release();
	await expect(heading(page)).toContainText("Artists");
	await expect(page).toHaveURL(/#\/artists\?period=this-year/);
	await expect(period(page)).toHaveText("This year");
});
