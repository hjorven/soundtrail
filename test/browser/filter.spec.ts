/** Songs: only what is new, or only what climbed. */
import { expect, PHONE, settled, test } from "./app";

for (const size of [undefined, PHONE])
	test(`a filter keeps the ranks, says how many are left and outlasts a song page (${size ? "phone" : "desktop"})`, async ({
		open,
	}) => {
		const app = await open({ with: "export", size });
		const { page } = app;
		await app.go("tracks?period=last-4-weeks");
		const rows = page.locator(".rank-list li.row");
		const read = () =>
			rows.evaluateAll((all) =>
				all.map((row) => ({
					rank: row.querySelector(".row-rank > [aria-hidden]")?.textContent,
					name: row.querySelector(".row-title")?.textContent,
					mark: row.querySelector(".move")?.className.split(" ")[1],
				})),
			);
		const whole = await read();
		const status = page.locator(".list-filter [role=status]");
		await expect(status).toBeEmpty();
		for (const [label, mark] of [
			["New", "is-new"],
			["Moved up", "is-up"],
		]) {
			const want = whole.filter((r) => r.mark === mark);
			expect(want.length).toBeGreaterThan(0);
			await page.locator(".list-filter label", { hasText: label }).click();
			await expect(page.getByRole("radio", { name: `${label} (${want.length})` })).toBeChecked();
			await expect(status).toContainText(`${want.length} of ${whole.length}.`);
			expect(await read()).toEqual(want);
			await expect(rows.first().locator(".row-rank")).toContainText(`Rank ${want[0].rank}`);
		}
		const climbed = await read();
		await rows.first().locator(".row-title").click();
		await page.locator("h1", { hasText: climbed[0].name ?? "" }).waitFor();
		await page.goBack();
		await settled(page);
		expect(await read()).toEqual(climbed);
		// The arrow keys go on to the next choice.
		await page.getByRole("radio", { name: /^Moved up/ }).focus();
		await page.keyboard.press("ArrowRight");
		await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
		expect(await read()).toEqual(whole);
	});

test("without a period before there is no filter, and the list is whole", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	await app.go("tracks?period=all-time&show=new");
	await expect(page.locator(".rank-list li.row")).toHaveCount(50);
	await expect(page.locator(".list-filter")).toHaveCount(0);
});
