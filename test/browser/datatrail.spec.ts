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

/** Two phones: one with a play in March 2021 and three in May 2024, one with five plays in 2022. */
const phones = () => {
	const on = (platform: string, ...days: number[]) =>
		days.map((ts, i) => entry(ts, `Song ${i}`, "A", 200_000, { platform }));
	const may = Date.UTC(2024, 4, 10, 12);
	return [
		...on("Android OS 13 API 33 (Google, Pixel 7)", ...[1, 2, 3, 4, 5].map((m) => Date.UTC(2022, m, 10, 12))),
		...on("iOS 17.4 (iPhone14,5)", Date.UTC(2021, 2, 10, 12), may, may + DAY, may + 2 * DAY),
	];
};

test("a device is drawn only in the months it played, and each month can be read", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off", size: PHONE });
	await trailOf(app, phones());
	const page = app.page;
	const lanes = page.locator(".dt-lanes .dt-lane");
	await expect(lanes.nth(0).locator(".dt-span")).toHaveCount(1);
	const old = lanes.nth(1).locator(".dt-span");
	await expect(old).toHaveCount(2);
	const [a, b] = [await old.nth(0).boundingBox(), await old.nth(1).boundingBox()];
	const track = await lanes.nth(1).locator(".dt-lane-track").boundingBox();
	if (!a || !b || !track) throw new Error("not drawn");
	// 39 months from March 2021 to May 2024: the first and the last, and nothing between them.
	expect(a.x).toBeCloseTo(track.x, 0);
	expect(a.width).toBeLessThan(track.width / 30);
	expect(b.x + b.width).toBeCloseTo(track.x + track.width, 0);
	expect(b.width).toBeLessThan(track.width / 30);

	const chart = page.locator(".readout:has(.dt-lanes)");
	await chart.focus();
	const value = page.locator(".readout:has(.dt-lanes) .read-value");
	for (const [key, text] of [
		["End", "Google Pixel 7, Jun 2022: 1 play"],
		["ArrowDown", "Mar 2021: 1 play"],
		["ArrowRight", "May 2024: 3 plays"],
		["ArrowRight", "May 2024: 3 plays"],
		["ArrowUp", "Google Pixel 7, Jun 2022: 1 play"],
	]) {
		await page.keyboard.press(key);
		await expect(chart).toHaveAttribute("aria-valuetext", new RegExp(`${text}$`));
	}
	await expect(value).toHaveText("Google Pixel 7, Jun 2022: 1 play");
	await chart.blur();
	await expect(value).toHaveCount(0);
	// The focus has scrolled the page.
	const now = await lanes.nth(1).locator(".dt-lane-track").boundingBox();
	if (!now) throw new Error("not drawn");
	await page.mouse.move(now.x + 40, now.y + 5);
	await page.mouse.move(now.x + 42, now.y + 6);
	await expect(value).toContainText("Mar 2021: 1 play");
	await page.mouse.move(now.x + now.width - 40, now.y + 6);
	await expect(value).toContainText("May 2024: 3 plays");
});

test("a trail saved without months and without its entries is shown, and asks for the export", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off" });
	await trailOf(app, phones());
	await expect(app.page.locator(".dt-lanes-note a")).toHaveCount(0);
	await app.page.evaluate(
		() =>
			new Promise<void>((done, fail) => {
				const r = indexedDB.open("listening-stats-v3");
				r.onerror = () => fail(r.error);
				r.onsuccess = () => {
					const tx = r.result.transaction("meta", "readwrite");
					const meta = tx.objectStore("meta");
					meta.delete("data-trail-entries");
					const get = meta.get("data-trail");
					get.onsuccess = () => {
						for (const d of get.result.devices) delete d.months;
						meta.put(get.result, "data-trail");
					};
					tx.oncomplete = () => {
						r.result.close();
						done();
					};
				};
			}),
	);
	await app.page.reload();
	await expect(app.page.locator(".dt-lanes .dt-span")).toHaveCount(2);
	await expect(app.page.locator(".dt-lanes-note a")).toHaveAttribute("href", /#\/sources\?add=import$/);
});

/** 47 devices: 42 phones with a model and two plays each, five systems with three. */
const manyDevices = () =>
	[
		...Array.from({ length: 84 }, (_, i) => `Android OS 13 API 33 (Maker, Phone ${i % 42})`),
		...Array.from({ length: 15 }, (_, i) => ["windows", "osx", "linux", "playstation", "xbox"][i % 5]),
	].map((platform, i) => entry(START + i * HOUR, `Song ${i % 7}`, "A", 200_000, { platform }));

test("with more devices than the list holds, the page counts all and says which it lists", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off", size: PHONE });
	await trailOf(app, manyDevices());
	const page = app.page;
	await expect(page.locator(".data-trail .stats").first()).toContainText("42 named by model");
	const panel = page.locator("figure", { has: page.locator(".dt-lanes") });
	await expect(panel).toContainText("Only the 40 most used of 47 devices are listed here and in the table.");
	await panel.getByRole("button", { name: "Show the 40 most used" }).click();
	await expect(panel.locator(".dt-lanes .dt-lane")).toHaveCount(40);
});

test("a file that names every model doesn't speak of others", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off" });
	await trailOf(app, plays(10, 0, "DE", { platform: "iOS 17.4 (iPhone14,5)" }));
	const panel = app.page.locator("figure", { has: app.page.locator(".dt-lanes") });
	await expect(panel).toContainText("Your entries name the exact model: iPhone 13, iOS 17.4.");
	await expect(panel).not.toContainText("Others only");
});

for (const size of [
	{ width: 320, height: 568 },
	{ width: 568, height: 320 },
	{ width: 640, height: 360 },
	{ width: 844, height: 390 },
])
	test(`eleven years of lanes keep their gaps at ${size.width} x ${size.height}`, async ({ open }) => {
		const app = await open({ with: "nothing", motion: "off", size });
		// Two months with plays, one without, from January 2015 to December 2025.
		const rows = Array.from({ length: 132 }, (_, m) => m)
			.filter((m) => m % 3 !== 2)
			.map((m) => entry(Date.UTC(2015, m, 15, 12), `Song ${m % 7}`, "A", 200_000, { platform: "osx" }));
		await trailOf(app, rows);
		const seen = await app.page.locator(".dt-lanes .dt-lane").evaluate((lane) => {
			const spans = [...lane.querySelectorAll(".dt-span")].map((s) => s.getBoundingClientRect());
			const years = [...document.querySelectorAll(".dt-lane-ticks > span")].map((s) => s.getBoundingClientRect());
			return {
				pieces: spans.length,
				gap: Math.min(...spans.slice(1).map((s, i) => s.left - spans[i].right)),
				years: years.length,
				apart: Math.min(...years.slice(1).map((y, i) => y.left - years[i].right)),
			};
		});
		expect(seen.pieces).toBe(44);
		expect(seen.gap).toBeGreaterThan(0.5);
		expect(seen.years).toBeGreaterThan(2);
		expect(seen.apart).toBeGreaterThan(4);
	});

test("long country names are there in full", async ({ open }) => {
	const app = await open({ with: "nothing", motion: "off", locale: "de-DE" });
	await trailOf(app, [...plays(30, 0, "AE"), ...plays(20, 4, "BA"), ...plays(10, 8, "DE")]);
	const names = app.page.locator(".dt-place-name");
	await expect(names.first()).toHaveText("Vereinigte Arabische Emirate");
	const cut = await names.evaluateAll((all) => all.filter((n) => n.scrollWidth > n.clientWidth).length);
	expect(cut).toBe(0);
});

test("the map is silent while it is drawn, and a phone ticks at the country with most plays", async ({ open }) => {
	const app = await open({
		with: "nothing",
		motion: "on",
		localStorage: { "soundtrail:sound": "on" },
		before: () => {
			const w = window as unknown as { notes: number; ticks: number };
			w.notes = 0;
			w.ticks = 0;
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...args) {
				w.notes++;
				return start.apply(this, args);
			};
			Object.defineProperty(Navigator.prototype, "vibrate", { value: () => !!++w.ticks });
			// Only a touch screen ticks.
			const ask = window.matchMedia.bind(window);
			window.matchMedia = (query) => ask(query === "(pointer: coarse)" ? "all" : query);
		},
	});
	await trailOf(app, [...plays(30, 0, "DE"), ...plays(5, 4, "EE")]);
	const page = app.page;
	const count = () =>
		page.evaluate(() => {
			const { notes, ticks } = window as unknown as { notes: number; ticks: number };
			return [notes, ticks];
		});
	const [germany, estonia] = [page.locator(".dt-place").nth(0), page.locator(".dt-place").nth(1)];
	await page.locator(".dt-map").evaluate((el) => el.classList.add("fx-in"));
	const before = await count();
	await germany.dispatchEvent("click");
	await expect(germany).toHaveAttribute("aria-pressed", "true");
	expect(await count()).toEqual(before);
	await germany.dispatchEvent("click");

	await page.locator(".dt-map").evaluate((el) => el.classList.remove("fx-in", "fx-wait"));
	await germany.dispatchEvent("click");
	await expect.poll(async () => (await count())[0]).toBeGreaterThan(before[0]);
	const [notes, ticks] = await count();
	expect(ticks).toBe(before[1] + 1);
	await estonia.dispatchEvent("click");
	await expect.poll(async () => (await count())[0]).toBeGreaterThan(notes);
	expect((await count())[1]).toBe(ticks);
});
