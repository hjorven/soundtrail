/** The Data trail page: its own import, the map and what it marks. */
import type { Page } from "@playwright/test";
import { entry, zip } from "../helpers";
import { type App, expect, importFile, PHONE, test } from "./app";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2024, 0, 10, 12);

/** `n` plays an hour apart, from `day` on. */
const plays = (n: number, day: number, country: string, extra: object = {}) =>
	Array.from({ length: n }, (_, i) =>
		entry(START + day * DAY + i * HOUR, `Song ${i % 7}`, "A", 200_000, { conn_country: country, ...extra }),
	);
/** A backup from before the data trail was in it: plays, and nothing for this page. */
const NO_TRAIL = JSON.stringify({
	format: "listening-stats",
	version: 3,
	settings: {},
	events: [{ trackName: "S", artistName: "A", startedAt: START, endedAt: START + 200_000, playedMs: 200_000 }],
});

async function trailOf(app: App, rows: object[]): Promise<void> {
	await importFile(app.page, "Streaming_History_Audio_2024.json", JSON.stringify(rows));
	await app.page.locator(".connect-landed .btn").click();
	await app.go("datatrail");
}
async function withoutTrail(app: App): Promise<void> {
	await importFile(app.page, "backup.json", NO_TRAIL);
	await app.page.locator(".connect-landed .btn").click();
	await app.go("datatrail");
	await expect(app.page.locator(".dt-empty")).toBeVisible();
}
const choose = (page: Page, name: string, body: Uint8Array | string) =>
	page
		.locator(".dt-empty input[type=file]")
		.setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(body) });

test("a zip with a broken file is no plain success, and the file is named", async ({ open }) => {
	const app = await open({ with: "nothing", size: { width: 320, height: 640 } });
	await withoutTrail(app);
	const year = (n: number) => JSON.stringify(plays(40, n * 100, "DE"));
	const bytes = zip([
		["Streaming_History_Audio_2022.json", year(0)],
		["Streaming_History_Audio_2023.json", year(1).slice(0, 900)],
		["Streaming_History_Audio_2024.json", year(2)],
	]);
	await choose(app.page, "my_spotify_data.zip", bytes);
	const landed = app.page.locator(".dt-landed");
	await expect(landed.locator("[role=status]").first()).toBeFocused();
	await expect(landed.locator(".note").first()).toHaveClass(/is-part/);
	await expect(landed.locator(".note").first()).toBeInViewport({ ratio: 1 });
	await expect(landed.locator(".is-bad")).toContainText("Streaming_History_Audio_2023.json");
});

test("a large import shows how far it is and can be stopped", async ({ open }) => {
	const app = await open({ with: "nothing" });
	await withoutTrail(app);
	await choose(app.page, "Streaming_History_Audio_2024.json", JSON.stringify(plays(60_000, 0, "DE")));
	const bar = app.page.locator(".dt-empty [role=progressbar]");
	await expect(bar).toHaveAttribute("aria-valuetext", /\d+%/);
	await app.page.locator(".import-progress").getByRole("button", { name: "Stop" }).click();
	await expect(bar).toHaveCount(0);
	await expect(app.page.locator(".dt-empty .note.is-error")).toBeVisible();
});

test("devices, countries, networks and reasons that share the lead are not marked", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off" });
	const one = { platform: "ios", ip_addr: "192.0.2.1", reason_start: "clickrow", reason_end: "endplay" };
	const two = { platform: "windows", ip_addr: "198.51.100.1", reason_start: "fwdbtn", reason_end: "fwdbtn" };
	await trailOf(app, [...plays(10, 0, "DE", one), ...plays(10, 2, "FR", two)]);
	const page = app.page;
	await expect(page.locator(".dt-place")).toHaveCount(2);
	await expect(page.locator(".dt-span")).toHaveCount(2);
	await expect(page.locator(".data-trail .is-peak, .dt-place.is-top, .wm-c.is-top")).toHaveCount(0);
});

test("a country picked again sounds again, and the way out of it is silent", async ({ open }) => {
	const app = await open({
		with: "nothing",
		motion: "off",
		size: PHONE,
		localStorage: { "soundtrail:sound": "on" },
		before: () => {
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...args) {
				const w = window as unknown as { notes?: number };
				w.notes = (w.notes ?? 0) + 1;
				return start.apply(this, args);
			};
		},
	});
	await trailOf(app, [...plays(30, 0, "DE"), ...plays(5, 4, "EE")]);
	const notes = () => app.page.evaluate(() => (window as unknown as { notes?: number }).notes ?? 0);
	const estonia = app.page.locator(".dt-place").nth(1);
	await estonia.focus();
	for (const times of [1, 2, 3]) {
		await app.page.keyboard.press("Enter");
		await expect(estonia).toHaveAttribute("aria-pressed", "true");
		await expect.poll(notes).toBe(times);
		await app.page.keyboard.press("Enter");
		await expect(estonia).toHaveAttribute("aria-pressed", "false");
		// Longer than the pause in which the same mark stays silent.
		await app.page.waitForTimeout(400);
		expect(await notes()).toBe(times);
	}
});

test("on a phone your main country lies on top, Fiji is whole, and a journey names what the map lacks", async ({
	open,
}) => {
	const app = await open({ with: "nothing", motion: "off", size: PHONE });
	const away = ["LU", "BE", "NL", "CH", "AT", "CZ", "DK", "US", "AU", "BR"].flatMap((c, i) => plays(4, 40 + i * 20, c));
	const trip = ["FJ", "AQ"].flatMap((c, i) => plays(4, 300 + i, c));
	await trailOf(app, [...plays(400, 0, "DE"), ...away, ...trip, ...plays(20, 320, "DE")]);
	const page = app.page;
	if (await page.getByRole("button", { name: "All countries" }).isVisible())
		await page.getByRole("button", { name: "All countries" }).click();
	await expect(page.locator("circle.wm-c").last()).toHaveAttribute("data-code", "DE");
	await page.locator(".dt-journey", { hasText: "Fiji" }).click();
	await expect(page.locator(".dt-map-foot [role=status]")).toContainText("Antarctica is not on the map.");
	const inside = await page.locator(".wm-svg").evaluate((svg) => {
		const map = svg.getBoundingClientRect();
		return [...svg.querySelectorAll(".wm-trip .is-stop")].map((stop) => {
			const r = stop.getBoundingClientRect();
			return r.left >= map.left && r.right <= map.right && r.top >= map.top && r.bottom <= map.bottom;
		});
	});
	expect(inside).toEqual([true, true]);
});
