/** Ways into the app that used to end without an answer: a browser that stores nothing, and an export without music. */
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, settled, test } from "./app";

/** Cookies and site data blocked: every way to store something throws. */
function blockStorage(): void {
	const refuse = () => {
		throw new DOMException("The operation is insecure.", "SecurityError");
	};
	for (const name of ["localStorage", "sessionStorage", "caches"])
		Object.defineProperty(window, name, { get: refuse, configurable: true });
	window.BroadcastChannel = class {
		constructor() {
			refuse();
		}
	} as unknown as typeof BroadcastChannel;
	IDBFactory.prototype.open = refuse;
	LockManager.prototype.request = () => Promise.reject(new DOMException("The operation is insecure.", "SecurityError"));
}

test("the sample data opens without storage, on every page, and closes again", async ({ open }) => {
	const { page, go } = await open({ with: "nothing", before: blockStorage });
	await page.locator(".connect-demo button").click();
	await expect(page.locator(".demo-banner")).toContainText("You're looking at sample data.");
	await settled(page);
	await expect(page.locator("#main .stat").first()).toContainText(/\d/);
	for (const name of ["artists", "times", "datatrail", "settings"]) {
		await go(name);
		await expect(page.locator(".demo-banner")).toBeVisible();
	}
	await page.getByRole("button", { name: "Use my own listening" }).click();
	await expect(page.locator(".connect-sources")).toBeVisible();
});

for (const source of ["listenbrainz", "statsfm", "lastfm"])
	test(`connecting without storage names the reason at the field and sends nothing: ${source}`, async ({ open }) => {
		const { page, sent } = await open({ with: "nothing", before: blockStorage });
		await page.locator(`input[value=${source}]`).click();
		await page.locator(".connect-fields input").first().fill("someone");
		if (source === "lastfm") await page.locator(".connect-fields input").nth(1).fill("0123456789abcdef".repeat(2));
		await page.locator(".connect-fields button[type=submit]").click();
		const field = page.locator(".connect-fields input").first();
		await expect(page.locator(".connect-fields")).toContainText("Allow cookies and site data for this page");
		await expect(field).toBeFocused();
		await expect(field).toHaveAttribute("aria-invalid", "true");
		expect(sent).toEqual([]);
	});

const podcasts = () =>
	JSON.stringify(
		Array.from({ length: 30 }, (_, i) =>
			entry(Date.now() - (i + 1) * 86_400_000, null, "", 900_000, {
				episode_name: `Pod ${i}`,
				episode_show_name: "Show",
			}),
		),
	);
const noMusic = async ({ page }: App) => {
	await importFile(page, "Streaming_History_Audio_2026_0.json", podcasts());
	await expect(page.locator(".connect-outcome")).toContainText("only podcasts");
};
const card = (page: Page) => page.locator(".source-card", { hasText: "Your data" });

test("an export with only podcasts: its data trail opens, is saved and comes back", async ({ open }) => {
	const app = await open({ with: "nothing" });
	const { page, go } = app;
	await noMusic(app);
	await go("datatrail");
	await expect(page.locator("#main h1")).not.toContainText("Bring your listening");
	await expect(page.locator("#main .stat").first()).toContainText("30");
	await expect(page).toHaveTitle(/^Data trail/);
	await page.reload();
	await settled(page);
	await expect(page.locator("#main .stat").first()).toContainText("30");
	// The other pages have nothing to show.
	await go("artists");
	await expect(page.locator(".connect-sources")).toBeVisible();

	await go("settings");
	await expect(card(page)).toContainText("data trail with devices");
	await expect(card(page).getByRole("button", { name: "Spreadsheet (CSV)" })).toBeDisabled();
	const download = page.waitForEvent("download");
	await card(page).getByRole("button", { name: "Backup (JSON)" }).click();
	const saved = readFileSync(await (await download).path(), "utf8");
	expect(JSON.parse(saved).trail.ts).toHaveLength(30);

	await card(page).getByRole("button", { name: "Delete", exact: true }).click();
	await expect(page.locator(".confirm")).toContainText("Back up first");
	await page.locator(".confirm .btn-danger").click();
	await expect(card(page)).toContainText("there is nothing to save");
	await go("datatrail");
	await expect(page.locator(".connect-sources")).toBeVisible();

	await importFile(page, "backup.json", saved);
	await expect(page.locator("#main .stat").first()).toContainText("30");
});

test("What counts doesn't flash up after deleting", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("settings");
	await expect(page.getByRole("heading", { name: "What counts" })).toBeVisible();
	await card(page).getByRole("button", { name: "Delete", exact: true }).click();
	await page.locator(".confirm .btn-danger").click();
	await expect(card(page)).toContainText("there is nothing to save");
	await go("sources");
	await page.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { seen: string[] }).seen = seen;
		new MutationObserver((list) => {
			for (const { addedNodes } of list)
				for (const node of addedNodes)
					for (const h of (node as Element).querySelectorAll?.("h3") ?? []) seen.push(h.textContent ?? "");
		}).observe(document.body, { childList: true, subtree: true });
	});
	await go("settings");
	const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
	expect(seen.length).toBeGreaterThan(0);
	expect(seen).not.toContain("What counts");
});

test("the tab names the day of a memory card, not the period", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	const day = new Date();
	day.setFullYear(day.getFullYear() - 1);
	const iso = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
	const text = day.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
	await go(`share?what=memory&day=${iso}&period=today`);
	await expect(page).toHaveTitle(`Share – ${text} · Soundtrail`);
	await page.getByRole("radio", { name: "Lineup", exact: true }).click();
	await expect(page).toHaveTitle("Share – Today · Soundtrail");
});
