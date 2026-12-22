/** What a long history needs seconds for, held up here: deleting waits for the backup, the language for the import. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, importFile, test } from "./app";
import { history } from "./history";

/** Takes a lock the app needs, so its work stands still until the returned function runs. */
async function hold(page: Page, name: string): Promise<() => Promise<void>> {
	await page.evaluate(
		(lock) =>
			new Promise<void>((held) => {
				void navigator.locks.request(lock, () => {
					held();
					return new Promise<void>((done) => window.addEventListener("test-release", () => done(), { once: true }));
				});
			}),
		name,
	);
	return () => page.evaluate(() => void window.dispatchEvent(new Event("test-release")));
}

const rows = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<number>((resolve, reject) => {
				const open = indexedDB.open("listening-stats");
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const count = open.result.transaction("playEvents").objectStore("playEvents").count();
					count.onsuccess = () => {
						open.result.close();
						resolve(count.result);
					};
				};
			}),
	);

for (const [button, question] of [
	["Delete", /^Delete .* plays/],
	["Reset", /^Delete all plays, accounts and settings/],
] as const)
	test(`${button} is off until the backup is saved, and the backup is whole`, async ({ open }) => {
		const { page, go } = await open({ with: "export" });
		const all = await rows(page);
		expect(all).toBeGreaterThan(1000);
		await go("settings");
		const card = page.locator(".source-card", { hasText: "Your data" });
		await card.getByRole("button", { name: button, exact: true }).last().click();
		const ask = page.getByRole("group", { name: question });
		const yes = ask.getByRole("button", { name: button, exact: true });
		await expect(yes).toBeEnabled();

		const release = await hold(page, "soundtrail-backup");
		const download = page.waitForEvent("download");
		await ask.getByRole("button", { name: "Back up first" }).click();
		await expect(ask.getByText("You can delete once the backup is done.")).toBeVisible();
		await expect(yes).toBeDisabled();
		await expect(ask.getByRole("button", { name: "Making the backup" })).toBeFocused();
		await release();
		const file = await (await download).path();
		await expect(ask.getByText("The backup is in your downloads.")).toBeVisible();
		expect(JSON.parse(readFileSync(file, "utf8")).events).toHaveLength(all);

		await yes.click();
		if (button === "Reset") await expect(page.locator(".connect-sources")).toBeVisible();
		else await expect(card.getByText("The Spotify export is deleted from this browser.")).toBeVisible();
	});

test("deleting in one tab waits for the backup of another", async ({ open }) => {
	const { page, context, go } = await open({ with: "export" });
	const all = await rows(page);
	await go("settings");
	// The other tab reads its backup.
	const other = await context.newPage();
	await other.goto(page.url());
	const release = await hold(other, "soundtrail-backup");
	const card = page.locator(".source-card", { hasText: "Your data" });
	await card.getByRole("button", { name: "Delete", exact: true }).click();
	await page.locator(".confirm .btn-danger").click();
	await page.waitForTimeout(500);
	expect(await rows(page)).toBe(all);
	await release();
	await expect(card.getByText("The Spotify export is deleted from this browser.")).toBeVisible();
	expect(await rows(page)).toBe(0);
});

test("the language can't be changed while an import runs", async ({ open }) => {
	const { page, go } = await open({ with: "nothing" });
	const german = page.getByRole("button", { name: "Deutsch" });
	await expect(german).toBeEnabled();
	// The last step of an import.
	const release = await hold(page, "soundtrail-data-trail");
	await importFile(page, "Streaming_History_Audio_2025-2026_0.json", history());
	const why = page.getByText("You can change the language once the import or backup is done.");
	await expect(german).toBeDisabled();
	await expect(why).toBeVisible();
	await go("settings");
	const choice = page.getByRole("radio", { name: "Deutsch" });
	await expect(choice).toBeDisabled();
	await expect(why).toBeVisible();
	await release();
	await expect(choice).toBeEnabled();
	await expect(why).toHaveCount(0);
	expect(await rows(page)).toBeGreaterThan(1000);
	await page.locator("label", { hasText: "Deutsch" }).click();
	await expect(page.getByRole("heading", { level: 1 })).toContainText("Einstellungen");
});
