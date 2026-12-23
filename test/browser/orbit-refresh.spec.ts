/** The orbit stays open while its source loads again: whoever was picked stays picked. */
import type { Page } from "@playwright/test";
import { expect, settled, test } from "./app";

const node = (page: Page, name: string) => page.locator(`.orbit-node[aria-label*=": ${name},"]`);
const aside = (page: Page) => page.locator(".orbit-panel .panel-aside");
const START = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** stats.fm with these bands in this order, and the clock five minutes on for the next one. */
async function orbit(page: Page) {
	let order = START;
	await page.context().route("https://api.stats.fm/**", async (route) => {
		const { pathname } = new URL(route.request().url());
		let json: unknown = { items: [] };
		if (pathname.endsWith("/top/artists"))
			json = {
				items: order.map((id, i) => ({
					position: i + 1,
					streams: 200 - i * 9 + (order === START ? 0 : 3),
					playedMs: (200 - i * 9) * 200_000,
					artist: { id, name: `Band ${id}`, image: null, genres: ["pop"], externalIds: {} },
				})),
			};
		else if (/\/users\/[^/]+$/.test(pathname)) json = { item: { id: "1", customId: "tester", isPlus: true } };
		await route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
	});
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "tester", isPlus: true }));
		localStorage.setItem("listening-stats:active-provider", "statsfm");
		location.hash = "#/artists";
	});
	await page.clock.install();
	await page.reload();
	await settled(page);
	await expect(page.locator(".orbit-node")).toHaveCount(10);
	return async (next: number[]) => {
		order = next;
		await page.clock.fastForward(5 * 60_000 + 2000);
		await expect(page.locator(".orbit-node").first()).toHaveAttribute("aria-label", /203 plays/);
	};
}

const CASES: [string, number[], number][] = [
	["rises", [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11], 3],
	["comes first", [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], 1],
	["falls", [0, 1, 2, 4, 5, 6, 3, 7, 8, 9, 10, 11], 7],
	["stays while all others move", [2, 1, 0, 3, 9, 8, 7, 6, 5, 4, 10, 11], 4],
];
for (const by of ["mouse", "keyboard"])
	for (const [what, next, rank] of CASES)
		test(`the picked artist ${what}: pick and focus stay (${by})`, async ({ open }) => {
			const { page } = await open({ with: "export", motion: "off" });
			const refresh = await orbit(page);
			const picked = node(page, "Band 3");
			if (by === "mouse") {
				const box = await picked.boundingBox();
				if (!box) throw new Error("not on the stage");
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
			} else {
				await page.locator(".orbit-node").first().focus();
				for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
			}
			await expect(aside(page)).toContainText("#4 Band 3");
			await expect(picked).toBeFocused();
			const ring = () => picked.evaluate((e) => e.matches(":focus-visible"));
			const ringed = await ring();
			await page.evaluate(() => {
				const log: string[] = [];
				Object.assign(window, { log });
				for (const type of ["focusin", "focusout"]) document.addEventListener(type, () => log.push(type));
			});
			await refresh(next);
			await expect(aside(page)).toContainText(`#${rank} Band 3`);
			await expect(picked).toBeFocused();
			await expect(picked).toHaveAttribute("tabindex", "0");
			// The focus never left, so a screen reader isn't sent there again.
			expect(await page.evaluate(() => (window as unknown as { log: string[] }).log)).toEqual([]);
			expect(await ring()).toBe(ringed);
			// The order of the links is the order of the ranks.
			const names = await page
				.locator(".orbit-node")
				.evaluateAll((all) => all.map((n) => n.getAttribute("aria-label")?.match(/Band (\d+)/)?.[1]));
			expect(names).toEqual(next.slice(0, 10).map(String));
			await page.keyboard.press("ArrowLeft");
			await expect(aside(page)).toContainText(`#${rank === 1 ? 10 : rank - 1} Band`);
		});

test("the picked artist is gone: the focus goes to number 1", async ({ open }) => {
	const { page } = await open({ with: "export", motion: "off" });
	const refresh = await orbit(page);
	await node(page, "Band 3").focus();
	await refresh([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 3]);
	await expect(page.locator(".orbit-node").first()).toBeFocused();
	await expect(aside(page)).toContainText("#1 Band 0");
});
