/** Settings: the list of what leaves the device matches the requests, and the switches answer. */
import type { Page } from "@playwright/test";
import { expect, importFile, settled, test } from "./app";
import { history } from "./history";

const COVERS_OFF = { "listening-stats:v3:cover-lookup": "false" };
const stop = (page: Page, name: RegExp) =>
	page.locator(".out li").filter({ has: page.locator("strong", { hasText: name }) });
const state = (page: Page, name: RegExp) => stop(page, name).locator(".out-name .muted");

test("found pictures still load with the search off, and the list says so until they are deleted", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const pictures = () => app.sent.filter((s) => s.host === "i.scdn.co").length;
	await app.go("tracks?period=all-time");
	await expect.poll(pictures).toBeGreaterThan(5);
	await app.go("settings");
	const covers = page.getByRole("switch", { name: /Load covers and artist photos/ });
	await covers.click();
	await expect(covers).not.toBeChecked();

	await page.reload();
	await settled(page);
	app.sent.length = 0;
	await app.go("tracks?period=all-time");
	await expect.poll(pictures).toBeGreaterThan(5);
	expect(app.sent.filter((s) => !/scdn|wikimedia|archive/.test(s.host))).toEqual([]);
	await app.go("settings");
	await expect(state(page, /Picture servers/)).toHaveText(/^On, \d+ requests this visit$/);
	await expect(stop(page, /Picture servers/)).toContainText("still load");
	await expect(state(page, /^Spotify/)).toHaveText("Off");

	const zone = page.locator(".source-card", { hasText: "What leaves this device" }).locator(".danger-zone");
	await zone.getByRole("button", { name: "Delete" }).click();
	await zone.locator(".btn-danger").click();
	await expect(page.getByText("Genres and pictures are deleted from this browser.")).toBeVisible();
	await expect(state(page, /Picture servers/)).toHaveText(/^Off, /);
	app.sent.length = 0;
	for (const p of ["tracks?period=all-time", "", "artists", "albums"]) await app.go(p);
	await page.waitForTimeout(1000);
	expect(app.sent).toEqual([]);
});

test("picture addresses from an imported backup count as well", async ({ open }) => {
	const app = await open({ with: "nothing", localStorage: COVERS_OFF });
	const events = Array.from({ length: 40 }, (_, i) => ({
		trackUri: "",
		trackName: `Song ${i % 8}`,
		artistName: "Someone",
		artistUri: "",
		albumName: `Album ${i % 8}`,
		albumUri: "",
		albumArt: `https://i.scdn.co/image/${i % 8}`,
		durationMs: 200_000,
		playedMs: 200_000,
		startedAt: Date.now() - (i + 1) * 7_200_000,
		endedAt: Date.now() - (i + 1) * 7_200_000 + 200_000,
		type: "play",
	}));
	await importFile(
		app.page,
		"backup.json",
		JSON.stringify({ format: "listening-stats", version: 3, count: events.length, settings: {}, events }),
	);
	await app.page.locator(".connect-landed .btn").click();
	await settled(app.page);
	await app.go("tracks");
	await expect.poll(() => app.sent.length).toBeGreaterThan(0);
	expect([...new Set(app.sent.map((s) => s.host))]).toEqual(["i.scdn.co"]);
	await app.go("settings");
	await expect(state(app.page, /Picture servers/)).toHaveText(/^On, /);
});

test("nothing found, nothing sent: the picture servers are off, ListenBrainz only gets a name on Compare", async ({
	open,
}) => {
	const app = await open({ with: "sample", localStorage: COVERS_OFF });
	await app.go("settings");
	await expect(state(app.page, /Picture servers/)).toHaveText("Off");
	await expect(state(app.page, /ListenBrainz/)).toHaveText("Only on Compare");
	await app.go("compare");
	const name = app.page.getByLabel(/ListenBrainz/).last();
	await name.fill("some_listener");
	await name.press("Enter");
	await expect.poll(() => app.sent.length).toBeGreaterThan(0);
	await app.go("settings");
	await expect(state(app.page, /ListenBrainz/)).toHaveText(/^Only on Compare, \d+ requests? this visit$/);
});

test("a language picked with the arrow keys switches with a click", async ({ open }) => {
	const { page, go } = await open();
	await go("settings");
	await page.getByRole("radio", { name: "Automatic (English)" }).focus();
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	await expect(page.getByRole("radio", { name: "Deutsch" })).toBeChecked();
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await page.locator(".set-language .choice-opt", { hasText: "Deutsch" }).click();
	await expect(page.locator("html")).toHaveAttribute("lang", "de");
});

test("the switch for private sessions is there before the plays are read", async ({ open }) => {
	const { page } = await open({ with: "export" });
	// The history answers late, as a long one does: its rows and the fast copy of them.
	await page.addInitScript(() => {
		const late = (r: IDBRequest) =>
			Object.defineProperty(r, "onsuccess", {
				set: (fn: () => void) => r.addEventListener("success", () => setTimeout(() => fn.call(r), 3000)),
			});
		const { get, getAll } = IDBObjectStore.prototype;
		IDBObjectStore.prototype.get = function (key) {
			const r = get.call(this, key);
			return key === "fast-history" ? late(r) : r;
		};
		IDBObjectStore.prototype.getAll = function (...a) {
			const r = getAll.apply(this, a);
			return this.name === "playEvents" ? late(r) : r;
		};
		const ofIndex = IDBIndex.prototype.getAll;
		IDBIndex.prototype.getAll = function (...a) {
			const r = ofIndex.apply(this, a);
			return this.objectStore.name === "playEvents" ? late(r) : r;
		};
	});
	await page.evaluate(() => {
		location.hash = "#/settings?show=private";
	});
	await page.reload();
	const row = page.getByRole("switch", { name: /Count private sessions/ });
	await expect(row).toBeFocused({ timeout: 2500 });
	await expect(page.getByText(/^Plays from private sessions count/)).toBeVisible();
	const before = await row.boundingBox();
	// Two late answers in a row when the reload came before the fast copy was written: 6 seconds.
	await expect(page.getByText(/^60 plays from private sessions count/)).toBeVisible({ timeout: 15_000 });
	expect((await row.boundingBox())?.y).toBe(before?.y);
});

test("the first note after switching the sound on is played", async ({ open }) => {
	const { page, go } = await open({
		before: () => {
			const w = window as unknown as { notes: number };
			w.notes = 0;
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...a) {
				if (this.context.state === "running") w.notes++;
				return start.apply(this, a);
			};
		},
	});
	await go("settings");
	await page.getByRole("switch", { name: /^Sound/ }).click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { notes: number }).notes)).toBe(1);
});

test("buttons that are off say why", async ({ open }) => {
	const { page, go } = await open();
	await go("settings");
	const card = page.locator(".source-card", { hasText: "Your data" });
	await expect(card.getByRole("button", { name: "Backup (JSON)" })).toBeDisabled();
	await expect(card.getByText("No plays are imported right now, so there is nothing to save.")).toBeVisible();
	await expect(card.getByText("Nothing is imported right now, so there is nothing to delete.")).toBeVisible();
});

test("the clock names an hour of yours only when one is ahead", async ({ open }) => {
	const app = await open({ with: "nothing", localStorage: COVERS_OFF });
	// Two hours a day, the same number of plays in both.
	const tied = JSON.parse(history(20)).filter((_: unknown, i: number) => i % 4 < 2 && i < 80);
	for (const [i, p] of tied.entries()) {
		const d = new Date(Date.now() - (Math.floor(i / 2) + 1) * 86_400_000);
		d.setUTCHours(i % 2 ? 10 : 15, 0, 0, 0);
		p.ts = d.toISOString();
		p.ms_played = 200_000;
	}
	await importFile(app.page, "Streaming_History_Audio_1.json", JSON.stringify(tied));
	await app.page.locator(".connect-landed .btn").click();
	await settled(app.page);
	await app.go("settings");
	await expect(app.page.locator(".set-clock")).toHaveText(/An hour in the evening/);
});
