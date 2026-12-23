/** Two tabs show the same switches, browsers that save nothing still obey them, and a question about a backup is asked once. */
import type { Page } from "@playwright/test";
import { type App, expect, openPage, settled, test } from "./app";
import { history } from "./history";

const row = (page: Page, name: RegExp) => page.getByRole("switch", { name });
const COVERS = /^Load covers and artist photos/;
const GENRES = /^Look up genres/;
const PRIVATE = /^Count private sessions/;
const OFF = { "listening-stats:v3:cover-lookup": "false", "listening-stats:v3:count-private": "true" };

async function tab({ context, page }: App, name: string): Promise<Page> {
	const other = await context.newPage();
	await other.goto(`${page.url().split("#")[0]}#/${name}`);
	await settled(other);
	return other;
}
const state = (page: Page, name: RegExp) =>
	page
		.locator(".out li")
		.filter({ has: page.locator("strong", { hasText: name }) })
		.locator(".out-name .muted");
/** The number of plays on Home, without the reels of digits an animation leaves behind. */
const plays = async (page: Page) => {
	const text = await page.locator("#main .stat", { hasText: /^Plays/ }).innerText();
	return Number(/[\d,]+/.exec(text)?.[0].replace(/,/g, ""));
};

test("what is switched in one tab shows in the other, which keeps its own source", async ({ open }) => {
	const app = await open({ with: "export", localStorage: OFF });
	const { page } = app;
	await app.go("settings");
	const other = await tab(app, "settings");
	await expect(state(other, /^Spotify/)).toHaveText("Off");
	const start = await tab(app, "?period=all-time");
	const counted = await plays(start);

	await row(page, COVERS).click();
	await expect(row(other, COVERS)).toBeChecked();
	await expect(state(other, /^Spotify/)).toHaveText(/^On/);
	await row(page, GENRES).click();
	await expect(row(other, GENRES)).toBeChecked();
	await expect(state(other, /^stats.fm/)).toHaveText(/^On/);
	await row(page, COVERS).click();
	await expect(state(other, /^Spotify/)).toHaveText(/^Off/);

	await row(page, /^Sound/).click();
	await expect(row(other, /^Sound/)).toBeChecked();
	await row(page, /^Animations/).click();
	await expect(row(other, /^Animations/)).not.toBeChecked();
	await expect(other.locator("html")).toHaveAttribute("data-motion", "off");
	await page.locator(".choice-opt", { hasText: "Sunday" }).click();
	await expect(other.getByRole("radio", { name: "Sunday" })).toBeChecked();

	await row(page, PRIVATE).click();
	await expect(row(other, PRIVATE)).not.toBeChecked();
	// 60 private plays in the made-up export.
	await expect.poll(() => plays(start)).toBe(counted - 60);

	// Another account picked there is not a reason to change what this tab looks at.
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: "some_listener" }));
		localStorage.setItem("listening-stats:active-provider", "listenbrainz");
	});
	await row(page, COVERS).click();
	await expect(row(other, COVERS)).toBeChecked();
	await expect(state(other, /^ListenBrainz/)).toHaveText(/^On/);
	expect(await plays(start)).toBe(counted - 60);
	await expect(start.locator(".sidebar")).toContainText("plays imported");
});

/** A backup whose settings differ from the ones in use. */
const backup = (settings: Record<string, string>) => {
	const plays = JSON.parse(history(20)) as { ts: string; ms_played: number }[];
	const events = plays.slice(0, 3).map((p, i) => ({
		trackUri: "",
		trackName: `Backup song ${i}`,
		artistName: "Someone",
		artistUri: "",
		albumName: "Album",
		albumUri: "",
		durationMs: 200_000,
		playedMs: 200_000,
		startedAt: Date.parse(p.ts) - 200_000,
		endedAt: Date.parse(p.ts),
		type: "play",
	}));
	return {
		name: "backup.json",
		mimeType: "application/json",
		buffer: Buffer.from(JSON.stringify({ format: "listening-stats", version: 3, count: 3, settings, events })),
	};
};

test("private sessions taken over from a backup count the same in both tabs, and it is asked once", async ({
	open,
}) => {
	const app = await open({ with: "export", localStorage: OFF });
	const { page } = app;
	await app.go("?period=all-time");
	const start = await tab(app, "?period=all-time");
	const before = await plays(start);
	await app.go("sources?add=import");
	await page
		.locator("input[type=file]")
		.first()
		.setInputFiles(backup({ "listening-stats:v3:count-private": "false" }));
	const ask = page.locator(".import-settings");
	await expect(ask).toContainText("Now: On. In the backup: Off.");
	await expect.poll(() => plays(start)).toBe(before + 3);
	await ask.getByRole("button", { name: "Take over" }).click();
	await expect.poll(() => plays(start)).toBe(before + 3 - 60);
	await app.go("");
	await expect.poll(() => plays(page)).toBe(before + 3 - 60);

	await app.go("sources?add=import");
	await expect(page.locator(".import-report")).toBeVisible();
	await expect(page.getByText("1 setting taken from the backup.")).toBeVisible();
	await expect(ask).toHaveCount(0);
});

test("genres taken over together with the language are looked up after the reload", async ({ open }) => {
	const app = await open({
		with: "export",
		localStorage: {
			...OFF,
			"listening-stats:v3:language": '"en"',
			"listening-stats:v3:genres-via-statsfm": "false",
		},
	});
	const { page } = app;
	await app.go("sources?add=import");
	await page
		.locator("input[type=file]")
		.first()
		.setInputFiles(backup({ "listening-stats:v3:language": '"de"', "listening-stats:v3:genres-via-statsfm": "true" }));
	const ask = page.locator(".import-settings");
	await expect(ask.getByRole("checkbox", { name: /^Language/ })).toBeChecked();
	await ask.getByRole("checkbox", { name: GENRES }).check();
	await ask.getByRole("button", { name: "Take over" }).click();
	await expect(page.locator("html")).toHaveAttribute("lang", "de");
	await expect.poll(() => app.sent.filter((s) => s.host === "api.stats.fm").length).toBeGreaterThan(20);
});

test("where the browser saves nothing, the switches hold for the visit", async ({ open }) => {
	const app = await open({
		with: "nothing",
		before: () => {
			const refuse = () => {
				throw new DOMException("The operation is insecure.", "SecurityError");
			};
			for (const name of ["localStorage", "sessionStorage"])
				Object.defineProperty(window, name, { get: refuse, configurable: true });
		},
	});
	await openPage(app.page, "settings");
	for (const [name, on] of [
		[/^Sound/, true],
		[/^Animations/, false],
		[COVERS, false],
	] as const) {
		await row(app.page, name).click();
		await expect(row(app.page, name)).toBeChecked({ checked: on });
	}
	await openPage(app.page, "sources");
	await openPage(app.page, "settings");
	await expect(row(app.page, /^Sound/)).toBeChecked();
	await expect(row(app.page, /^Animations/)).not.toBeChecked();
	await expect(row(app.page, COVERS)).not.toBeChecked();
});

test("deleted pictures don't come back from the copies of ListenBrainz", async ({ open }) => {
	const app = await open({ with: "nothing" });
	const { page, context } = app;
	await page.getByLabel(/username/i).fill("some_listener");
	await page.keyboard.press("Enter");
	await expect(page.locator(".topbar")).toBeVisible();
	await settled(page);
	// One list stays open in the other tab, the copy of the other one is all there is of it.
	await app.go("artists?period=this-year");
	await expect(page.locator("#main img").first()).toBeVisible({ timeout: 15_000 });
	await app.go("artists?period=all-time");
	await expect(page.locator("#main img").first()).toBeVisible();
	await app.go("artists?period=this-year");
	const other = await tab(app, "artists?period=all-time");
	await expect(other.locator("#main img").first()).toBeVisible();
	await app.go("settings");
	await row(page, COVERS).click();
	const zone = page.locator(".source-card", { hasText: "What leaves this device" }).locator(".danger-zone");
	await zone.getByRole("button", { name: "Delete" }).click();
	await zone.locator(".btn-danger").click();
	await expect(page.getByText("Genres and pictures are deleted from this browser.")).toBeVisible();
	await expect(other.locator("#main img")).toHaveCount(0);

	// Without the service the copies are shown: with their numbers, without pictures.
	await context.route(/api\.listenbrainz\.org/, (route) => route.abort());
	const late = await context.newPage();
	await late.goto(`${page.url().split("#")[0]}#/artists?period=this-year`);
	await expect(late.locator("#main")).toContainText("Artist 3");
	await expect(late.locator("#main img")).toHaveCount(0);
	const kept = await late.evaluate(async () => {
		const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok) => (r.onsuccess = () => ok(r.result)));
		const db = await done(indexedDB.open("listening-stats-v3"));
		return JSON.stringify(await done(db.transaction("cache").objectStore("cache").getAll()));
	});
	expect(kept).toContain("Artist 3");
	expect(kept).not.toMatch(/https:\/\/[^"]*\.(jpg|png)|scdn|archive\.org/);
});

test("stats.fm: the list names all that is sent about you", async ({ open }) => {
	const app = await open({
		with: "nothing",
		localStorage: {
			"listening-stats:active-provider": "statsfm",
			"listening-stats:statsfm": JSON.stringify({ username: "some_listener" }),
		},
	});
	for (const p of ["", "times", "tracks", "genres", "history", "year"]) {
		await app.page.evaluate((x) => (location.hash = `#/${x}`), p);
		await app.page.waitForTimeout(500);
	}
	const about = app.sent.filter((s) => s.host === "api.stats.fm" && s.url.includes("some_listener"));
	const names = new Set(about.flatMap((s) => [...new URL(s.url).searchParams.keys()]));
	expect([...names].filter((n) => !["after", "before", "range", "limit", "orderBy", "timeZone"].includes(n))).toEqual(
		[],
	);
	expect(names).toContain("timeZone");
	await app.page.evaluate(() => (location.hash = "#/settings"));
	await expect(app.page.locator(".out")).toContainText(
		"Your stats.fm username, the period you look at and your time zone.",
	);
});

test("a choice in one tab doesn't bring the source another tab has picked", async ({ open }) => {
	const app = await open({ with: "export", localStorage: OFF });
	const { page } = app;
	await app.go("artists?period=this-week");
	const other = await tab(app, "sources");
	const source = (p: Page) => p.locator(".sidebar label", { has: p.locator("input[name=active-source]:checked") });
	await expect(source(page)).toContainText("Spotify export");
	// As if ListenBrainz had been connected and chosen there.
	await other.evaluate(() => {
		localStorage.setItem("listening-stats:listenbrainz", JSON.stringify({ username: "some_listener" }));
		localStorage.setItem("listening-stats:active-provider", "listenbrainz");
	});
	await other.reload();
	await settled(other);
	await expect(source(other)).toContainText("ListenBrainz");

	const mine = async () => {
		await settled(page);
		await expect(source(page)).toContainText("Spotify export");
		await expect(page.locator("#main")).toContainText("AC/DC");
	};
	await page.getByRole("radio", { name: "Time", exact: true }).check();
	await mine();
	await app.go("settings");
	await page.locator(".choice-opt", { hasText: "Sunday" }).click();
	await row(page, COVERS).click();
	await app.go("artists?period=this-year");
	await mine();

	// The account goes in the other tab: this one never showed it.
	await openPage(other, "sources");
	await other
		.getByRole("button", { name: /^Disconnect/ })
		.first()
		.click();
	await other
		.getByRole("button", { name: /^Disconnect/ })
		.last()
		.click();
	await expect.poll(() => other.evaluate(() => localStorage.getItem("listening-stats:listenbrainz"))).toBeNull();
	await mine();
});
