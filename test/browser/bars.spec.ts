/** The bars, the menus and the settings with a large browser font, in small windows and with a finger. */
import type { Page } from "@playwright/test";
import { type App, expect, settled, test } from "./app";

/** The font size from the browser's own settings (16 px unless changed). Only Chromium lets a test set it. */
async function browserFont({ page, context }: App, size: number): Promise<void> {
	const cdp = await context.newCDPSession(page);
	await cdp.send("Page.setFontSizes", { fontSizes: { standard: size } });
	await page.reload();
	await settled(page);
	expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${size}px`);
}

for (const [width, height, font] of [
	[320, 256, 16],
	[427, 267, 16],
	[320, 568, 32],
	[1280, 560, 32],
])
	test(`the arrow keys keep every period in view, ${width}x${height} at ${font} px`, async ({ open }) => {
		const app = await open({ with: "export", size: { width, height }, reducedMotion: "reduce" });
		const { page, go } = app;
		await browserFont(app, font);
		await go("tracks");
		await page.locator(".period-btn").focus();
		await page.keyboard.press("Enter");
		const entries = page.getByRole("menuitemradio");
		await expect(entries).toHaveCount(8);
		await page.keyboard.press("Home");
		for (const entry of await entries.all()) {
			await expect(entry).toBeFocused();
			await expect
				.poll(() =>
					entry.evaluate((el) => {
						const menu = el.closest("dialog") as HTMLElement;
						const head = menu.querySelector(".sheet-head") as HTMLElement;
						const box = el.getBoundingClientRect();
						const view = menu.getBoundingClientRect();
						// The head stays on top of the sheet; at a button it is there for screen readers only.
						const top = head.offsetHeight > 1 ? head.getBoundingClientRect().bottom : view.top;
						return box.top >= top - 1 && box.bottom <= view.bottom + 1;
					}),
				)
				.toBe(true);
			await page.keyboard.press("ArrowDown");
		}
	});

/** Texts of a bar that are cut off by its edge or run into the next one. */
const crowded = (page: Page) =>
	page.evaluate(() => {
		const names = document.querySelectorAll(".sidebar .nav-item > span, .bottom-nav .nav-pill + span");
		const all = [...names]
			.filter((el) => el.checkVisibility())
			.map((el) => {
				const range = document.createRange();
				range.selectNodeContents(el);
				return { name: el.textContent, box: range.getBoundingClientRect(), bar: el.closest("nav") as HTMLElement };
			});
		const out = all.length > 3 ? [] : ["no bar"];
		for (const [i, { name, box, bar }] of all.entries()) {
			const left = bar.getBoundingClientRect().left;
			if (box.left < left || box.right > left + bar.clientWidth) out.push(`${name} is cut off`);
			const next = all[i + 1];
			if (next && Math.abs(next.box.top - box.top) < 4 && next.box.left - box.right < 4)
				out.push(`${name} touches ${next.name}`);
		}
		return out;
	});

for (const locale of ["en-US", "de-DE"])
	test(`names in the bars stay whole and apart in twice the text size, ${locale}`, async ({ open }) => {
		const app = await open({ locale });
		await browserFont(app, 32);
		for (const [width, height] of [
			[320, 568],
			[390, 844],
			[568, 320],
			[844, 390],
			[601, 700],
			[620, 501],
			[1024, 768],
		]) {
			await app.page.setViewportSize({ width, height });
			expect(await crowded(app.page), `${width}x${height}`).toEqual([]);
		}
	});

for (const font of [24, 32])
	test(`Settings with an import fit the window at ${font} px`, async ({ open }) => {
		const app = await open({ with: "export", locale: "de-DE", reducedMotion: "reduce" });
		const { page, go } = app;
		await browserFont(app, font);
		await go("settings");
		await expect(page.locator(".stored")).toBeVisible();
		for (const [width, height] of [
			[320, 568],
			[390, 844],
			[844, 390],
			[1024, 768],
		]) {
			await page.setViewportSize({ width, height });
			const at = `${width}x${height}`;
			const over = await page.evaluate(() => {
				const main = document.getElementById("main") as HTMLElement;
				return Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth);
			});
			expect(over, at).toBeLessThanOrEqual(0);
			// The parts of the day: no name runs into the one beside it.
			const gaps = await page
				.locator(".set-bars")
				.first()
				.evaluate((bars) => {
					const boxes = [...bars.children].map((part) => {
						const range = document.createRange();
						range.selectNode(part.lastChild as Node);
						return range.getBoundingClientRect();
					});
					return boxes
						.slice(1)
						.flatMap((b, i) => (Math.abs(b.top - boxes[i].top) < 4 ? [b.left - boxes[i].right] : []));
				});
			expect(gaps.length, at).toBeGreaterThan(1);
			expect(Math.min(...gaps), at).toBeGreaterThan(3);
		}
	});

test("with a finger as the pointer the focus never hides under the last group of the sidebar", async ({ open }) => {
	const { page, context } = await open({ size: { width: 1280, height: 600 } });
	const cdp = await context.newCDPSession(page);
	await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		width: 1280,
		height: 600,
		deviceScaleFactor: 1,
		mobile: true,
	});
	expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
	await page.locator(".sidebar .brand").focus();
	const items = page.locator(".sidebar .nav-group:not(:last-child) .nav-item");
	for (const item of await items.all()) {
		await page.keyboard.press("Tab");
		await expect(item).toBeFocused();
		const hidden = await item.evaluate((el) => {
			const last = document.querySelector(".sidebar .nav-group:last-child") as HTMLElement;
			return el.getBoundingClientRect().bottom - last.getBoundingClientRect().top;
		});
		expect(hidden, await item.innerText()).toBeLessThanOrEqual(0);
	}
});
