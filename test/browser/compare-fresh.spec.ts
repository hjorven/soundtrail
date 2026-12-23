/** Compare: what is on the page and in the link belongs together, and names the days that were counted. */
import type { Page, Route } from "@playwright/test";
import { entry } from "../helpers";
import { DESKTOP, expect, importFile, openPage, PHONE, settled, test } from "./app";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 23, 9);
const sec = (ms: number) => Math.floor(ms / 1000);
const headers = { "access-control-allow-origin": "*" };

const link = (body: object) =>
	Buffer.from(JSON.stringify({ v: 1, n: "Lena", p: "all-time", ...body })).toString("base64url");
const sentBy = (url: string) => JSON.parse(Buffer.from(url.split("t=")[1], "base64url").toString());

/** Presses "Copy link" and reads what was copied. */
async function copied(page: Page) {
	await page.evaluate(() => {
		navigator.clipboard.writeText = async (text) => {
			document.title = text;
		};
	});
	await page.getByRole("button", { name: "Copy link" }).click();
	await expect(page).toHaveTitle(/compare\?t=/);
	return sentBy(await page.title());
}

test("right after an import neither the match nor the link holds the numbers from before", async ({ open }) => {
	const plays = (artist: string, n: number, minutes = 0) =>
		JSON.stringify(
			Array.from({ length: n }, (_, i) => entry(Date.now() - (i + 1) * HOUR - minutes * MIN, `Song ${i}`, artist)),
		);
	const { page } = await open({ with: "nothing", motion: "off" });
	await importFile(page, "Streaming_History_Audio_2025_0.json", plays("Old Name", 200));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	// Lena only plays New Name: no match before the import, 300 of 500 plays after it.
	await openPage(page, `compare?period=all-time&t=${link({ a: [["New Name", 10]] })}`);
	await expect(page.locator(".cmp-words")).toHaveText("Two different trails");

	// From here on reading takes a while, as with a large history.
	await page.evaluate(() => {
		const { get, getAll } = IDBObjectStore.prototype;
		const slow = (real: (...a: never[]) => IDBRequest) =>
			function (this: IDBObjectStore, ...a: never[]) {
				const end = performance.now() + 60;
				while (performance.now() < end);
				return real.apply(this, a);
			};
		IDBObjectStore.prototype.get = slow(get as never) as never;
		IDBObjectStore.prototype.getAll = slow(getAll as never) as never;
		// Every frame: the words on screen, and the link that could be copied right now.
		const words: string[] = [];
		const links: string[] = [];
		Object.assign(window, { words, links });
		navigator.clipboard.writeText = async (text) => void links.push(text);
		const look = () => {
			const says = document.querySelector(".cmp-words")?.textContent;
			if (says && words.at(-1) !== says) words.push(says);
			const button = [...document.querySelectorAll<HTMLButtonElement>(".cmp-ways button")].find(
				(b) => b.textContent === "Copy link",
			);
			if (button && !button.disabled && links.length < 500) button.click();
			requestAnimationFrame(look);
		};
		Object.assign(window, { look });
	});
	await openPage(page, "sources?add=import");
	await page.evaluate(() => (window as unknown as { look: () => void }).look());
	await page.locator(".drop-zone input[type=file]").setInputFiles({
		name: "Streaming_History_Audio_2025_1.json",
		mimeType: "application/json",
		buffer: Buffer.from(plays("New Name", 300, 20).replaceAll("Song ", "Tune ")),
	});
	await expect(page.locator("#main")).toContainText(/plays added/i);
	await page.evaluate(() => {
		location.hash = "#/compare?period=all-time";
	});
	await expect(page.locator(".cmp-words")).toHaveText("Very close");
	const read = () =>
		page.evaluate(() => {
			const { words, links } = window as unknown as { words: string[]; links: string[] };
			return { words, links };
		});
	await expect.poll(async () => (await read()).links.length).toBeGreaterThan(0);
	const seen = await read();
	expect(seen.words).toEqual(["Very close"]);
	for (const url of seen.links)
		expect(sentBy(url).a).toEqual([
			["New Name", 300],
			["Old Name", 200],
		]);
});

test("more than 10,000 plays on ListenBrainz: page and link name the day its statistics end", async ({ open }) => {
	const { page, context } = await open({
		with: "nothing",
		reducedMotion: "reduce",
		localStorage: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "tester" }),
			"listening-stats:active-provider": "listenbrainz",
			"soundtrail:compare-with": "me:this-year~all-time",
		},
	});
	// 12,000 plays this year, last counted two days ago.
	const last_updated = Date.UTC(2026, 11, 21, 2) / 1000;
	await context.route(/api\.listenbrainz\.org/, (route) => {
		const url = new URL(route.request().url());
		const what = url.pathname.split("/").pop();
		const all = url.searchParams.get("range") === "all_time";
		const base = {
			from_ts: Date.UTC(all ? 2002 : 2026, 0, 1) / 1000,
			to_ts: Date.UTC(2027, 0, 1) / 1000,
			last_updated,
		};
		const answers: Record<string, unknown> = {
			"listen-count": { count: 12_000 },
			artists: { ...base, artists: [{ artist_name: "Band", listen_count: 9000 }], total_artist_count: 1 },
			recordings: { ...base, recordings: [], total_recording_count: 1 },
			"listening-activity": {
				...base,
				listening_activity: Array.from({ length: 12 }, (_, m) => ({
					from_ts: Date.UTC(2026, m, 1) / 1000,
					listen_count: 1000,
				})),
			},
			listens: { count: 0, listens: [], oldest_listen_ts: Date.UTC(2020, 0, 1) / 1000 },
		};
		const payload = answers[what ?? ""];
		return payload ? route.fulfill({ headers, json: { payload } }) : route.fulfill({ status: 204, headers });
	});
	await page.clock.install({ time: NOW });
	await page.reload();
	await openPage(page, "compare?period=this-year");
	await expect(page.locator(".cmp-score")).toContainText(
		"Jan 1 to Dec 21, 2026, compared with All time up to Dec 21, 2026",
	);
	expect(await copied(page)).toMatchObject({ p: "this-year", f: "2026-01-01", u: "2026-12-21" });
	await openPage(page, "compare?period=all-time");
	expect(await copied(page)).toMatchObject({ p: "all-time", u: "2026-12-21" });
});

/** Last.fm with 30 plays of Band last month and 30 this month; from NOW on Newcomer plays every five minutes. */
const plays = [
	...Array.from({ length: 30 }, (_, i) => ["Band", NOW - (35 * 24 + i) * HOUR] as const),
	...Array.from({ length: 30 }, (_, i) => ["Band", NOW - (24 + i) * HOUR] as const),
	...Array.from({ length: 30 }, (_, i) => ["Newcomer", NOW + (i * 5 + 1) * MIN] as const),
];
const lastFm = (route: Route) => {
	const q = new URL(route.request().url()).searchParams;
	const [from, to] = [Number(q.get("from")), Number(q.get("to")) || Number.POSITIVE_INFINITY];
	const hit = plays.filter(([, at]) => sec(at) >= from && sec(at) <= to);
	const artist = ["Band", "Newcomer"]
		.map((name) => ({ name, playcount: `${hit.filter(([n]) => n === name).length}` }))
		.filter((a) => a.playcount !== "0")
		.sort((a, b) => Number(b.playcount) - Number(a.playcount));
	const body: Record<string, unknown> = {
		"user.getinfo": { user: { artist_count: "2", registered: { unixtime: `${sec(Date.UTC(2020, 0, 1))}` } } },
		"user.getrecenttracks": { recenttracks: { track: [], "@attr": { total: `${hit.length}`, totalPages: "1" } } },
		"user.getweeklyartistchart": { weeklyartistchart: { artist } },
	};
	const json = body[(q.get("method") ?? "").toLowerCase()];
	return json ? route.fulfill({ headers, json }) : route.fulfill({ status: 404, headers, json: {} });
};
const connected = (pair: string) => ({
	"listening-stats:lastfm-provider": JSON.stringify({ username: "tester", apiKey: "a".repeat(32) }),
	"listening-stats:active-provider": "lastfm",
	"soundtrail:compare-with": pair,
});

test("you against you counts on while the page stays open, as after a reload", async ({ open }) => {
	const { page, context } = await open({
		with: "nothing",
		reducedMotion: "reduce",
		localStorage: connected("me:this-month~last-month"),
	});
	await context.route(/ws\.audioscrobbler\.com/, lastFm);
	await page.clock.install({ time: NOW });
	await page.reload();
	await openPage(page, "compare?period=last-month");
	const match = page.locator(".cmp-words");
	await expect(match).toHaveText("Practically the same playlist");
	// 12 of 42 plays are Newcomer's after an hour, so 71 % are shared.
	await expect(async () => {
		await page.clock.runFor(MIN);
		expect(await match.textContent()).toBe("Very close");
	}).toPass({ intervals: [30], timeout: 30_000 });
	const open60 = await page.locator(".cmp-only").innerText();
	expect(open60).toContain("Newcomer");
	await page.reload();
	await settled(page);
	await expect(match).toHaveText("Very close");
	expect(await page.locator(".cmp-only").innerText()).toBe(open60);
});

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
	test(`"Close this comparison" comes with the result and stays where it is, ${name}`, async ({ open }) => {
		const { page, context } = await open({
			with: "nothing",
			size,
			reducedMotion: "reduce",
			localStorage: connected("me:this-month~last-month"),
		});
		await context.route(/ws\.audioscrobbler\.com/, async (route) => {
			await new Promise((r) => setTimeout(r, 300));
			await lastFm(route);
		});
		await page.clock.setFixedTime(NOW);
		await page.reload();
		await openPage(page, "settings");
		await page.evaluate(() => {
			const tops = new Set<number>();
			Object.assign(window, { tops });
			const look = () => {
				const button = document.querySelector(".cmp-result > .btn-outline");
				if (button) tops.add(Math.round(button.getBoundingClientRect().top + scrollY));
				requestAnimationFrame(look);
			};
			look();
			location.hash = "#/compare?period=last-month";
		});
		await expect(page.locator(".cmp-words")).toBeVisible();
		await settled(page);
		const places = () => page.evaluate(() => (window as unknown as { tops: Set<number> }).tops.size);
		// The first place is noted one frame after it is there.
		await expect.poll(places).toBeGreaterThan(0);
		expect(await places()).toBe(1);
	});

test("the link leaves genres out until every artist has been looked up, and says so", async ({ open }) => {
	const { page } = await open({
		with: "nothing",
		reducedMotion: "reduce",
		localStorage: { "listening-stats:v3:cover-lookup": "false" },
	});
	// Artist 0 has the most plays and is found first; the lookup is stopped before the last one.
	const list = Array.from({ length: 12 }, (_, a) =>
		Array.from({ length: 20 - a }, (_, i) => entry(Date.now() - (a * 24 + i + 1) * HOUR, `Song ${i}`, `Artist ${a}`)),
	).flat();
	await importFile(page, "Streaming_History_Audio_2025_0.json", JSON.stringify(list));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	let wait = 700;
	await page.route("https://api.stats.fm/**", async (route) => {
		await new Promise((done) => setTimeout(done, wait));
		const name = new URL(route.request().url()).searchParams.get("query");
		await route.fulfill({ headers, json: { items: { artists: [{ name, genres: ["pop"], image: null }] } } });
	});
	const main = page.locator("#main");
	await openPage(page, "genres?period=all-time");
	await page.getByRole("button", { name: /^Look up/ }).click();
	await expect(main).toContainText(/[1-9]\d* of 12 artists looked up/);
	await page.getByRole("button", { name: "Stop", exact: true }).click();
	await expect(page.getByRole("button", { name: "Look up the rest" })).toBeVisible();

	await openPage(page, "compare?period=all-time");
	await expect(main).toContainText("Your top genres stay out of the link");
	expect((await copied(page)).g).toEqual([]);

	await main.getByRole("link", { name: "Open Genres" }).click();
	wait = 0;
	await page.getByRole("button", { name: "Look up the rest" }).click();
	await expect(main).toContainText(/Found genres for \d+ artists/);
	await openPage(page, "compare?period=all-time");
	await expect(main).not.toContainText("stay out of the link");
	expect((await copied(page)).g).toEqual([["pop", 1000]]);
});
