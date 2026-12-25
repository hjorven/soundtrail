/** "What's new" in Settings and the details for a bug report under every page. */
import { expect, PHONE, test } from "./app";

test("a new entry is marked in the footer until Settings showed it", async ({ open }) => {
	const { page } = await open({ localStorage: { "soundtrail:news-seen": "2020-01-01" } });
	const link = page.locator(".footer").getByRole("link", { name: /What's new/ });
	await expect(link.locator(".news-dot")).toBeVisible();
	await link.click();
	await expect(page.getByRole("heading", { name: "What's new" })).toBeInViewport();
	await expect(page.locator(".news li").first()).toContainText("One history from both");
	await page.locator(".news a", { hasText: "Copy list" }).click();
	await expect(page).toHaveURL(/#\/tracks/);
	await expect(link.locator(".news-dot")).toHaveCount(0);
});

for (const allowed of [true, false])
	test(`the details show what they hold and name nothing played (copying ${allowed ? "allowed" : "refused"})`, async ({
		open,
	}) => {
		const { page, go, sent } = await open({
			with: "export",
			size: PHONE,
			before: allowed
				? () => {
						Object.defineProperty(Navigator.prototype, "clipboard", {
							get: () => ({
								writeText: async (text: string) => {
									(window as { copied?: string }).copied = text;
								},
							}),
						});
					}
				: () => {
						Object.defineProperty(Navigator.prototype, "clipboard", { get: () => undefined });
					},
		});
		await go("artist?name=Artist%200");
		await page.evaluate(() => {
			window.dispatchEvent(new ErrorEvent("error", { error: new Error("made up fault at #/artist?name=Artist%200") }));
		});
		const before = sent.length;
		await page.getByRole("button", { name: "Copy details for the report" }).click();
		const shown = (await page.locator(".beta-note pre").textContent()) ?? "";
		expect(shown).toMatch(/^Soundtrail .+\nPage: artist \(.+\)\nSource: local\nLanguage: en\n/);
		expect(shown).toContain("Error: made up fault at #/artist");
		expect(shown).not.toMatch(/Artist%200|Artist 0/);
		if (allowed) expect(await page.evaluate(() => (window as { copied?: string }).copied)).toBe(shown);
		else await expect(page.locator(".report-said")).toContainText("by hand");
		expect(sent.slice(before).filter((s) => !/scdn|musicbrainz|spotify|archive|wiki/.test(s.host))).toEqual([]);
	});
