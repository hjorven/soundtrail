/** Browsers that store nothing, copies that got damaged, and several tabs that share one history. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

/** What a browser with cookies and site data blocked does: every way to store something throws. */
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

test("starts where the browser stores nothing, and says so", async ({ open }) => {
	const { page } = await open({ with: "nothing", before: blockStorage });
	await expect(page.locator(".storage-problem")).toContainText("Saving is switched off.");
	await expect(page.locator(".boot")).toHaveCount(0);
	await importFile(page, "Streaming_History_Audio_2025_0.json", JSON.stringify([entry(Date.now() - 9e7, "One")]));
	await expect(page.locator(".drop-zone")).toContainText("doesn't let Soundtrail save anything");
});

for (const [locale, words] of [
	["en-US", "Soundtrail couldn't start."],
	["de-DE", "Soundtrail konnte nicht starten."],
])
	test(`a start that fails says so instead of showing the logo, ${locale}`, async ({ browser, site }) => {
		const page = await browser.newPage({ locale, serviceWorkers: "block" });
		await page.route(/part-start-/, (route) => route.abort());
		await page.goto(site.url);
		await expect(page.getByRole("alert")).toContainText(words);
		await page.unroute(/part-start-/);
		await page.getByRole("alert").getByRole("button").click();
		await expect(page.locator("#main h1")).toBeVisible();
		await page.close();
	});

/** A second tab beside the first. */
async function tab({ context, page }: App, name = ""): Promise<Page> {
	const other = await context.newPage();
	await other.goto(`${page.url().split("#")[0]}#/${name}`);
	return other;
}

test("an import shows in the other tabs, which leave the connect screen", async ({ open }) => {
	const app = await open({ with: "nothing" });
	const other = await tab(app);
	const trail = await tab(app, "datatrail");
	await expect(other.locator(".connect-form").first()).toBeVisible();
	const day = 86_400_000;
	const file = (from: number, n: number) =>
		JSON.stringify(Array.from({ length: n }, (_, i) => entry(Date.now() - (from + i) * day, `Song ${from + i}`)));
	await importFile(app.page, "Streaming_History_Audio_2025_0.json", file(1, 5));
	await expect(other.locator("#main .stat").first()).toBeVisible();
	await expect(other.locator(".sidebar")).toContainText("5 plays imported");
	await expect(trail.locator("#main .stat").first()).toContainText("5");

	await app.page.locator(".connect-landed .btn").click();
	await openPage(app.page, "sources?add=import");
	await app.page
		.locator("input[type=file]")
		.first()
		.setInputFiles({
			name: "Streaming_History_Audio_2025_1.json",
			mimeType: "application/json",
			buffer: Buffer.from(file(6, 3)),
		});
	await expect(other.locator(".sidebar")).toContainText("8 plays imported");
	await expect(trail.locator("#main .stat").first()).toContainText("8");
});

/** The artists stats.fm was asked for, in order. */
const asked = ({ sent }: App) =>
	sent.flatMap((s) => (s.host === "api.stats.fm" ? [new URL(s.url).searchParams.get("query") ?? ""] : []));
const start = (page: Page) => page.getByRole("button", { name: /^Look up/ }).click();
/** Opens the genres in two tabs. Covers are off: they would ask stats.fm for photos. */
async function twoTabs(open: (start: object) => Promise<App>): Promise<[App, Page]> {
	const app = await open({ with: "export", localStorage: { "listening-stats:v3:cover-lookup": "false" } });
	await app.go("genres?period=all-time");
	const other = await tab(app, "genres?period=all-time");
	await settled(other);
	return [app, other];
}

test("two tabs look up every artist once and both show it", async ({ open }) => {
	const [app, other] = await twoTabs(open);
	await start(app.page);
	// Nobody pressed anything here.
	await expect(other.getByRole("progressbar", { name: "Looking up…" })).toBeVisible();
	for (const page of [app.page, other])
		await expect(page.locator("#main")).toContainText(/Found genres for \d+ artists/);
	const names = asked(app);
	expect(names.length).toBeGreaterThan(20);
	expect(new Set(names).size).toBe(names.length);
	// Neither tab starts over because the other one ended.
	await app.page.waitForTimeout(1500);
	expect(asked(app).length).toBe(names.length);
});

test("a lookup goes on in the other tab when its own is closed", async ({ open }) => {
	const [app, other] = await twoTabs(open);
	await start(app.page);
	await expect(other.getByRole("progressbar", { name: "Looking up…" })).toBeVisible();
	const before = asked(app).length;
	await app.page.close();
	await expect(other.locator("#main")).toContainText(/Found genres for \d+ artists/);
	const names = asked(app);
	expect(names.length).toBeGreaterThan(before);
	// Only what was on its way when the tab closed may be asked again: one packet.
	expect(names.length - new Set(names).size).toBeLessThanOrEqual(6);
	await expect(other.getByRole("button", { name: /^Look up/ })).toHaveCount(0);
});

test("Stop in one tab ends the lookup in both", async ({ open }) => {
	const [app, other] = await twoTabs(open);
	await start(app.page);
	await other.getByRole("button", { name: "Stop", exact: true }).click();
	for (const page of [app.page, other])
		await expect(page.getByRole("button", { name: "Look up the rest" })).toBeVisible();
	const n = asked(app).length;
	await app.page.waitForTimeout(1000);
	expect(asked(app).length).toBe(n);
});

type Damage = "none" | "lists missing" | "wrong numbers" | "no names";

/** Damages the saved copy of the history, if there is one, and returns how many songs it named before. */
const damageCopy = (page: Page, damage: Damage) =>
	page.evaluate(async (how) => {
		const done = <T>(r: IDBRequest<T>) =>
			new Promise<T>((ok, no) => {
				r.onsuccess = () => ok(r.result);
				r.onerror = () => no(r.error);
			});
		const db = await done(indexedDB.open("listening-stats-v3"));
		const store = db.transaction("meta", "readwrite").objectStore("meta");
		const copy = await done(store.get("fast-history"));
		const { version, stamp, start } = copy ?? {};
		if (copy && how === "lists missing") await done(store.put({ version, stamp, start }, "fast-history"));
		if (copy && how === "wrong numbers") await done(store.put({ ...copy, of: copy.of.map(() => 9e6) }, "fast-history"));
		if (copy && how === "no names")
			await done(store.put({ ...copy, shared: copy.shared.map(() => ({})) }, "fast-history"));
		db.close();
		return ((copy?.shared ?? []) as { trackName?: string }[]).filter((song) => song.trackName).length;
	}, damage);

for (const damage of ["lists missing", "wrong numbers", "no names"] as const)
	test(`a damaged copy of the history is made again: ${damage}`, async ({ open }) => {
		const { page, go } = await open({ with: "export" });
		await go("?period=all-time");
		const plays = () => page.locator("#main .stat").first().innerText();
		const right = await plays();
		await expect.poll(() => damageCopy(page, "none")).toBeGreaterThan(0);
		await damageCopy(page, damage);
		await page.reload();
		await settled(page);
		await expect.poll(plays).toBe(right);
		// Not just read around: the next visit has a good copy again.
		await expect.poll(() => damageCopy(page, "none")).toBeGreaterThan(0);
	});
