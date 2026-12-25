/** "Copy list" takes along what is on screen, with its ranks. */
import { type App, expect, test } from "./app";

/** The tests' browsers differ in what a page may read: the text is caught on its way out. */
const catchCopy = () => {
	Object.defineProperty(Navigator.prototype, "clipboard", {
		get: () => ({
			writeText: async (text: string) => {
				if ((window as { noCopy?: boolean }).noCopy) throw new Error("not allowed");
				(window as { copied?: string }).copied = text;
			},
		}),
	});
};
const copied = async ({ page }: App) => {
	await page.getByRole("button", { name: "Copy list" }).click();
	await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
	return (await page.evaluate(() => (window as { copied?: string }).copied ?? "")).split("\n");
};

test("songs: all 50, or only those the filter left", async ({ open }) => {
	const app = await open({ with: "export", before: catchCopy });
	await app.go("tracks?period=last-4-weeks");
	const rows = app.page.locator(".rank-list li.row");
	const all = await copied(app);
	expect(all[0]).toMatch(/^Tracks · Last 4 weeks · .*20\d\d/);
	expect(all.at(-1)).toBe("Source: Spotify export");
	const lines = all.slice(2, -2);
	expect(lines).toHaveLength(await rows.count());
	expect(lines[0]).toMatch(/^1\. .+ – .+ \(\d+ plays\)$/);

	await app.page.locator(".list-filter label", { hasText: "Moved up" }).click();
	await expect(rows).not.toHaveCount(lines.length);
	const up = await copied(app);
	expect(up[0]).toContain("Tracks · Moved up · Last 4 weeks");
	expect(up.slice(2, -2)).toHaveLength(await rows.count());
	expect(lines).toEqual(expect.arrayContaining(up.slice(2, -2)));
});

test("artists, albums, genres and World charts have it too, by time as well", async ({ open }) => {
	const app = await open({ before: catchCopy });
	await app.go("artists?period=all-time");
	expect((await copied(app))[2]).toMatch(/^1\. .+ \([\d,]+ plays\)$/);
	await app.page.getByRole("radio", { name: "Time", exact: true }).check();
	await expect(app.page.getByRole("button", { name: "Copy list" })).toBeVisible();
	await expect.poll(async () => (await copied(app))[2]).toMatch(/^1\. .+ \(.*(hr|min).*\)$/);
	await app.go("albums");
	expect((await copied(app))[2]).toMatch(/^1\. .+ – .+ \(/);
	await app.go("genres");
	expect((await copied(app))[2]).toMatch(/^1\. .+ \([\d.]+%\)$/);
	await app.go("charts");
	const chart = await copied(app);
	expect(chart[0]).toBe("World charts · Tracks · Last 4 weeks");
	expect(chart.slice(2, -2)).toHaveLength(50);
	expect(chart.at(-1)).toBe("Source: stats.fm");
});

test("a browser that refuses is named", async ({ open }) => {
	const app = await open({ before: catchCopy });
	await app.go("tracks");
	await app.page.evaluate(() => {
		(window as { noCopy?: boolean }).noCopy = true;
	});
	await app.page.getByRole("button", { name: "Copy list" }).click();
	await expect(app.page.locator(".copy-list .note")).toContainText("doesn't allow copying");
});
