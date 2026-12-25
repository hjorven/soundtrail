/** What every browser test starts from: a server, a page of the app, and a record of all it sends. */
import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import { history, TOP_ARTIST } from "./history";
import { type Site, serve } from "./server";
import { answer } from "./services";

export { expect };

export const DESKTOP = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };

/** Every page there is. The detail pages exist in the sample data under these names. */
const LISTS = [
	"",
	"year",
	"tracks",
	"artists",
	"albums",
	"genres",
	"times",
	"history",
	"charts",
	"compare",
	"datatrail",
	"share",
	"sources",
	"settings",
];
const SAMPLE = "?name=Slow%20Bloom&artist=Mara%20Okafor";
export const PAGES = {
	sample: [...LISTS, "genre?name=electronic", "artist?name=Mara%20Okafor", `track${SAMPLE}`, `album${SAMPLE}`],
	export: [...LISTS, `artist?name=${encodeURIComponent(TOP_ARTIST)}`],
};

interface Start {
	/** The connect screen, the sample data or an imported Spotify export. */
	with?: "nothing" | "sample" | "export";
	size?: { width: number; height: number };
	/** The Animations switch in Settings. */
	motion?: "on" | "off";
	reducedMotion?: "reduce" | "no-preference";
	locale?: string;
	/** Allowed only where a test is about them: they answer requests on their own. */
	serviceWorkers?: "allow" | "block";
	/** Runs in the page before the app. */
	before?: () => void;
	localStorage?: Record<string, string>;
	/** Another server than the one all tests of a worker share. */
	site?: Site;
}

/** Everything a page asked for outside its own server. */
export interface Sent {
	host: string;
	url: string;
	headers: Record<string, string>;
	body: string;
}

export interface App {
	page: Page;
	context: BrowserContext;
	sent: Sent[];
	/** Blocked by the Content Security Policy. */
	blocked: string[];
	go: (page: string) => Promise<void>;
}

/** The id the app gives each page change (route.ts). Empty while a new address still waits for the code of its page. */
const visit = (page: Page) => page.evaluate(() => (window.history.state as { visit?: string } | null)?.visit ?? "");

/**
 * The page of the address is there and complete: no placeholders, nothing loading, its own fonts.
 * While another period loads, the numbers of the one before stay on screen, marked with aria-busy.
 */
export async function settled(page: Page): Promise<void> {
	await page.waitForFunction(() => {
		// Until then the page before is still on screen, complete as well.
		if (!(window.history.state as { visit?: string } | null)?.visit) return false;
		const main = document.getElementById("main");
		const waits = main?.querySelector('.skeleton, .shapes, .load-bar:not([hidden]), [aria-busy="true"]');
		return !!main?.querySelector("h1") && !waits && document.fonts.status === "loaded";
	});
}

export async function openPage(page: Page, name: string): Promise<void> {
	const before = await visit(page);
	const moves = await page.evaluate((hash) => {
		const from = location.hash;
		location.hash = hash;
		return location.hash !== from;
	}, `#/${name}`);
	if (moves)
		await page.waitForFunction(
			([old, path]) => {
				const now = (window.history.state as { visit?: string } | null)?.visit;
				return !!now && now !== old && location.hash.split("?")[0] === path;
			},
			[before, `#/${name.split("?")[0]}`],
		);
	// What the new page starts to load shows its placeholders within a frame.
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
	await settled(page);
}

export async function importFile(page: Page, name: string, text: string): Promise<void> {
	await page.locator("input[value=import]").click();
	await page
		.locator(".drop-zone input[type=file]")
		.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
}

export const test = base.extend<{ open: (start?: Start) => Promise<App> }, { site: Site }>({
	site: [
		// biome-ignore lint/correctness/noEmptyPattern: Playwright reads the names of the fixtures from it
		async ({}, use) => {
			const site = await serve();
			await use(site);
			await site.stop();
		},
		{ scope: "worker" },
	],
	open: async ({ browser, site }, use) => {
		const errors: string[] = [];
		const opened: BrowserContext[] = [];
		const open = async (start: Start = {}): Promise<App> => {
			const { url: home } = start.site ?? site;
			const context = await browser.newContext({
				viewport: start.size ?? DESKTOP,
				serviceWorkers: start.serviceWorkers ?? "block",
				...(start.locale && { locale: start.locale }),
				reducedMotion: start.reducedMotion ?? "no-preference",
			});
			opened.push(context);
			const sent: Sent[] = [];
			await context.route(
				(url) => url.origin !== new URL(home).origin && /^https?:$/.test(url.protocol),
				async (route) => {
					const r = route.request();
					const url = new URL(r.url());
					sent.push({
						host: url.host,
						url: decodeURIComponent(url.href),
						headers: await r.allHeaders(),
						body: r.postData() ?? "",
					});
					await answer(route);
				},
			);
			await context.addInitScript(
				({ stored }) => {
					for (const [k, v] of Object.entries(stored)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
					// With two cores or fewer the app shows its light version; the tests are about the full one.
					Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { get: () => 8 });
				},
				{ stored: { ...(start.motion && { "soundtrail:motion": start.motion }), ...start.localStorage } },
			);
			if (start.before) await context.addInitScript(start.before);
			const page = await context.newPage();
			const blocked: string[] = [];
			page.on("pageerror", (e) => {
				// A request cut off by a reload. Only WebKit counts it as an error of the page, others just log it.
				if (!e.message.endsWith("due to access control checks.")) errors.push(e.message);
			});
			page.on("console", (m) => {
				if (/Content.Security.Policy/i.test(m.text())) blocked.push(m.text());
			});
			await page.goto(home);
			const from = start.with ?? "sample";
			if (from === "sample") {
				await page.locator(".connect-demo button").click();
				await page.locator(".demo-banner").waitFor();
			}
			if (from === "export") {
				await importFile(page, "Streaming_History_Audio_2025-2026_0.json", history());
				await page.locator(".connect-landed .btn").click();
			}
			if (from !== "nothing") await settled(page);
			return { page, context, sent, blocked, go: (name) => openPage(page, name) };
		};
		await use(open);
		for (const context of opened) await context.close();
		expect(errors, "errors in the page").toEqual([]);
	},
});
