/** Notes about links, the period menu, and the bars that stay in view. */
import type { Page } from "@playwright/test";
import { DESKTOP, expect, PHONE, settled, test } from "./app";

const sheet = (page: Page) => page.locator("dialog[open]");
/** The history stands on a page, not on the entry of a menu. */
const onPage = (page: Page) =>
	page.waitForFunction(() => {
		const state = window.history.state as { visit?: string; held?: boolean } | null;
		return !!state?.visit && !state.held;
	});

test("a note about a link goes with the source it is about", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: "someone" }));
		localStorage.setItem("listening-stats:active-provider", "listenbrainz");
	});
	await page.reload();
	await settled(page);
	await go("artists?period=2026-03-01..2026-05-31");
	const note = page.locator("#main p.notice", { hasText: "doesn't have" });
	await expect(note).toHaveText(/^ListenBrainz doesn't have/);
	await page.locator(".topbar .source-btn:not(.period-btn)").click();
	await page.getByRole("menuitemradio", { name: /Spotify/ }).click();
	await expect(page.locator(".topbar .source-btn-name")).toHaveText(/Spotify/);
	await expect(note).toHaveCount(0);
});

test("the period menu shows days of your own as the chosen ones", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await go("tracks?period=2026-01-05..2026-02-10");
	await page.locator(".period-btn").click();
	await expect(page.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveCount(1);
	await expect(page.locator(":focus")).toHaveAttribute("aria-checked", "true");
	await expect(page.getByRole("menuitemradio")).toHaveCount(9);
});

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
	test(`Tab through the top bar leaves the page where it is, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size });
		await go("tracks");
		const top = () => page.evaluate(() => Math.max(window.scrollY, document.getElementById("main")?.scrollTop ?? 0));
		await page.evaluate(() => {
			window.scrollTo(0, 600);
			document.getElementById("main")?.scrollTo(0, 600);
			document.querySelector<HTMLElement>(".period-btn")?.focus({ preventScroll: true });
		});
		const before = await top();
		expect(before).toBeGreaterThan(400);
		for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
			await page.keyboard.press(key);
			await expect(page.locator(".topbar :focus")).toHaveCount(1);
			expect(await top()).toBe(before);
		}
	});

for (const [width, height] of [
	[1242, 583],
	[1097, 544],
	[1093, 513],
])
	test(`a low window shows Sources, Settings and the open page, ${width}x${height}`, async ({ open }) => {
		const { page, go } = await open({ size: { width, height } });
		for (const name of ["", "share", "settings"]) {
			await go(name);
			for (const item of ['[data-page="sources"]', '[data-page="settings"]', "[aria-current]"])
				await expect(page.locator(`.sidebar .nav-item${item}`)).toBeInViewport({ ratio: 0.99 });
		}
		// Bringing the open page into view must not move the place where Tab starts.
		await go("share");
		await page.reload();
		await settled(page);
		await expect(page.locator(".sidebar .nav-item[aria-current]")).toBeInViewport({ ratio: 0.99 });
		await page.keyboard.press("Tab");
		await expect(page.locator(".skip-link")).toBeFocused();
	});

test("contrast themes: the focus shows on every entry of the menus", async ({ open }) => {
	const { page, go } = await open({ size: PHONE });
	await page.emulateMedia({ forcedColors: "active" });
	await go("genres");
	for (const button of [".period-btn", ".topbar .source-btn:not(.period-btn)", ".bottom-nav button"]) {
		// By keyboard: after a click the browser wouldn't show where the focus is.
		await page.locator(button).focus();
		await page.keyboard.press("Enter");
		await expect(sheet(page)).toBeVisible();
		const entries = await sheet(page).locator(".menu-item, .sheet-item").all();
		expect(entries.length).toBeGreaterThan(1);
		for (const [i, entry] of entries.entries()) {
			await entries[(i + 1) % entries.length].focus();
			const without = await entry.screenshot();
			await entry.focus();
			expect(without.equals(await entry.screenshot()), `${button}: ${await entry.innerText()}`).toBe(false);
		}
		await page.keyboard.press("Escape");
		await expect(sheet(page)).toHaveCount(0);
		await onPage(page);
	}
});
