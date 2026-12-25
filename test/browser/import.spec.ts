/** Connecting and importing: no message and nothing typed gets lost on the way. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { expect, importFile, openPage, PHONE, settled, test } from "./app";

const DAY = 86_400_000;
const plays = (n: number, from = 1, extra: object = {}) =>
	JSON.stringify(
		Array.from({ length: n }, (_, i) =>
			entry(Date.now() - (from + i / 40) * DAY, `Song ${from}-${i}`, `Artist ${i % 9}`, 200_000, extra),
		),
	);
/** What Lena's compare link carries (encodeTaste in compare-core.ts). */
const LENA = Buffer.from(JSON.stringify({ v: 1, n: "Lena", p: "all-time", a: [["Artist 1", 9]], g: [] })).toString(
	"base64url",
);
const JSON_NAME = "Streaming_History_Audio_2025_0.json";

/** Files let go over the page, as the browser reports them. */
async function drop(page: Page, name: string, text: string): Promise<void> {
	await page.evaluate(
		([name, text]) => {
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([text], name));
			for (const type of ["dragenter", "dragover", "drop"])
				document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
		},
		[name, text],
	);
}

for (const size of [undefined, PHONE])
	test(`a second file on the result says how it went, ${size ? "phone" : "desktop"}`, async ({ open }) => {
		const { page } = await open({ with: "nothing", size });
		await importFile(page, JSON_NAME, plays(50));
		const landed = page.locator(".connect-landed");
		const count = landed.locator(".import-done-count");
		await expect(count).toContainText("+50");

		await drop(page, JSON_NAME, plays(50));
		await expect(landed).toContainText("50 entries were already there");
		await expect(count).toContainText("+50");
		await drop(page, "photo.json", "not a history");
		await expect(landed.locator(".is-error")).toBeVisible();
		await expect(landed).not.toContainText("already there");
		await expect(count).toContainText("+50");
		await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your listening is here.");
		await expect(landed.getByRole("button", { name: "Go to your stats" })).toBeInViewport();

		// More plays are a result of their own.
		await drop(page, "Streaming_History_Audio_2024_1.json", plays(20, 9));
		await expect(count).toContainText("+20");
		await expect(landed.locator(".is-error")).toHaveCount(0);
		await landed.getByRole("button", { name: "Go to your stats" }).click();
		await expect(page.locator("#main .stat").first()).toBeVisible();
	});

test("after an import out of the sample data the focus is on the way to the stats", async ({ open }) => {
	const { page } = await open();
	await openPage(page, "sources?add=import");
	await page
		.locator(".drop-zone input[type=file]")
		.setInputFiles({ name: JSON_NAME, mimeType: "application/json", buffer: Buffer.from(plays(50)) });
	await expect(page.getByRole("link", { name: "Go to your stats" })).toBeFocused();
});

test("files are taken again after a link was dragged and vanished", async ({ open }) => {
	const { page } = await open();
	await page.evaluate(() => {
		const link = document.createElement("a");
		document.body.append(link);
		link.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }));
		// Gone before it is let go: no dragend.
		link.remove();
	});
	await page.mouse.move(300, 300);
	await page.mouse.move(320, 320);
	await drop(page, JSON_NAME, plays(50));
	await expect(page.locator(".import-done-count")).toContainText("+50");
});

test("the name and the check are still there after a look at another page", async ({ open }) => {
	const { page, context } = await open({ with: "nothing" });
	let answer = () => {};
	const asked = new Promise<void>((done) => {
		answer = done;
	});
	await context.route(/api\.listenbrainz\.org/, async (route) => {
		await asked;
		await route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "{}" });
	});
	const name = page.getByLabel("ListenBrainz username");
	await name.fill("someone");
	await page.getByRole("button", { name: "Connect ListenBrainz" }).click();
	await expect(page.locator(".connect-fields button")).toBeDisabled();
	await openPage(page, "settings");
	await openPage(page, "");
	await expect(name).toHaveValue("someone");
	await expect(page.locator(".connect-fields button")).toBeDisabled();
	await openPage(page, "settings");
	answer();
	await page.waitForTimeout(500);
	await openPage(page, "");
	await expect(name).toHaveValue("someone");
	await expect(name).toHaveAttribute("aria-invalid", "true");
	await expect(page.locator(".connect-fields button")).toBeEnabled();
});

test("a check that succeeds behind another page leads to the stats and leaves an empty form", async ({ open }) => {
	const { page, context } = await open({ with: "nothing" });
	let answer = () => {};
	const asked = new Promise<void>((done) => {
		answer = done;
	});
	await context.route(/api\.listenbrainz\.org/, async (route) => {
		await asked;
		await route.fallback();
	});
	await page.getByLabel("ListenBrainz username").fill("someone");
	await page.getByRole("button", { name: "Connect ListenBrainz" }).click();
	await openPage(page, "settings");
	answer();
	await expect(page.locator("#announcer")).toHaveText("Connected as someone.");
	await openPage(page, "");
	await expect(page.locator("#main .stat").first()).toBeVisible();
	await expect(page.locator(".connect")).toHaveCount(0);
});

test("the stored history is read once after an import", async ({ open }) => {
	const { page } = await open({
		with: "nothing",
		before: () => {
			const w = window as unknown as { rowsRead: number };
			w.rowsRead = 0;
			const getAll = IDBIndex.prototype.getAll;
			IDBIndex.prototype.getAll = function (...args) {
				const r = getAll.apply(this, args as []);
				r.addEventListener("success", () => {
					w.rowsRead += r.result.length;
				});
				return r;
			};
		},
	});
	await importFile(page, JSON_NAME, plays(3000));
	await expect(page.locator(".connect-landed-facts")).toContainText("9 artists");
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	// The end of a part is read again with the next one, so a few rows more than there are.
	expect(await page.evaluate(() => (window as unknown as { rowsRead: number }).rowsRead)).toBeLessThan(3100);
});

test("whoever came by a compare link gets back to it after the import", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await openPage(page, `compare?t=${LENA}`);
	await page.getByRole("link", { name: "Connect my listening" }).click();
	await page
		.locator(".drop-zone input[type=file]")
		.setInputFiles({ name: JSON_NAME, mimeType: "application/json", buffer: Buffer.from(plays(50)) });
	const back = page.getByRole("link", { name: "Compare with Lena" });
	await expect(back).toBeFocused();
	await back.click();
	await expect(page.locator(".cmp-legend")).toContainText("Lena");
	// Once is enough: the next import has nothing to do with the link.
	await openPage(page, "sources?add=import");
	await expect(page.getByRole("link", { name: "Go to your stats" })).toBeVisible();
	await expect(back).toHaveCount(0);
});

test("the way back to a compare link is on the connect screen, too", async ({ open }) => {
	const { page } = await open({ with: "nothing", size: PHONE });
	await openPage(page, `compare?t=${LENA}`);
	await openPage(page, "");
	await importFile(page, JSON_NAME, plays(50));
	await page.getByRole("link", { name: "Compare with Lena" }).click();
	await expect(page.locator(".cmp-legend")).toContainText("Lena");
});

test("a folder with a zip and a CSV beside the history: what can't be read is named", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await settled(page);
	await page.evaluate(
		([name, text]) => {
			const files = [new File([text], name), new File(["Month,Rent\nMay,900"], "budget.csv")];
			const entries = files.map((f) => ({
				isDirectory: false,
				name: f.name,
				file: (done: (f: File) => void) => done(f),
			}));
			const parts = [entries, []];
			const folder = {
				isDirectory: true,
				name: "Spotify",
				createReader: () => ({ readEntries: (done: (e: object[]) => void) => done(parts.shift() ?? []) }),
			};
			DataTransferItem.prototype.webkitGetAsEntry = () => folder as unknown as FileSystemEntry;
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([""], "Spotify"));
			document.body.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
		},
		[JSON_NAME, plays(50)],
	);
	const landed = page.locator(".connect-landed");
	await expect(landed.locator(".import-done-count")).toContainText("+50");
	await expect(landed).toContainText("budget.csv");
	await expect(landed).toContainText("This CSV isn't a play history export");
});
