/** Artist photos from Wikimedia, with the real Content Security Policy. */
import { expect, test } from "./app";
import { TOP_ARTIST } from "./history";

test("an artist's photo from Wikimedia loads and names who took it", async ({ open }) => {
	const app = await open({ with: "export" });
	await app.go(`artist?name=${encodeURIComponent(TOP_ARTIST)}`);
	const photo = app.page.locator(".artist-portrait img");
	await expect(photo).toHaveAttribute("src", /^https:\/\/thumb\.wikimedia\.org\//, { timeout: 30_000 });
	await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
	await expect(app.page.locator(".artist-credit")).toContainText("Jane Doe");
	await expect(app.page.locator(".artist-credit")).toContainText("CC BY-SA 4.0");
	expect(app.blocked).toEqual([]);
});
