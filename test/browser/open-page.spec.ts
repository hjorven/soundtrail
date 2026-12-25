/**
 * A page that stays open shows the same numbers as one that was just loaded: every source, every period
 * that still runs, an hour open, six hours asleep, and asleep over midnight. The sample data stands still
 * instead until the page is loaded again: there all numbers of one visit have to fit together.
 */
import type { Page, Route } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOON = new Date("2026-12-23T12:00:00+01:00").getTime();
/** 300 plays until noon, one every two hours, then one every ten minutes for two days. */
const PLAYS = [
	...Array.from({ length: 288 }, (_, i) => NOON + (288 - i) * 10 * MIN),
	...Array.from({ length: 300 }, (_, i) => NOON - HOUR - i * 2 * HOUR),
];
const BANDS = ["Nova", "Kite", "Low Tide"];
const headers = { "access-control-allow-origin": "*" };

/** The three services, all with the same plays. What isn't played yet by `clock.now` nobody knows. */
class Services {
	now = NOON;
	/** Paths that get no connection. */
	fails = /^$/;
	/** Paths whose answer is held back until `release`. */
	slow = /^$/;
	waiting: (() => void)[] = [];
	asked: string[] = [];

	release(): void {
		this.slow = /^$/;
		for (const go of this.waiting.splice(0)) go();
	}

	in(from: number, to: number): number[] {
		return PLAYS.filter((p) => p >= from && p < to && p <= this.now);
	}

	async answer(route: Route): Promise<void> {
		const url = new URL(route.request().url());
		const what = `${url.pathname}?${url.searchParams.get("method") ?? ""}`;
		this.asked.push(what);
		if (this.slow.test(what)) await new Promise<void>((go) => this.waiting.push(go));
		if (this.fails.test(what)) return route.abort().catch(() => {});
		const body = url.hostname.includes("audioscrobbler")
			? this.lastFm(url.searchParams)
			: url.hostname === "api.stats.fm"
				? this.statsFm(url)
				: this.listenBrainz(url);
		// The page may be gone by now.
		await (body === undefined ? route.fulfill({ status: 204, headers }) : route.fulfill({ headers, json: body })).catch(
			() => {},
		);
	}

	private lastFm(q: URLSearchParams): unknown {
		const n = (k: string) => Number(q.get(k));
		const hit = this.in(n("from") * 1000, q.get("to") ? n("to") * 1000 + 1000 : Number.POSITIVE_INFINITY);
		const attr = { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / (n("limit") || 50))}` };
		const page = n("page") || 1;
		const rows = tally(hit);
		const artist = rows.map((r) => ({ name: r.name, playcount: `${r.n}` }));
		const track = rows.map((r) => ({
			name: `Song by ${r.name}`,
			artist: { name: r.name, "#text": r.name },
			playcount: `${r.n}`,
		}));
		const method = (q.get("method") ?? "").toLowerCase();
		const answers: Record<string, unknown> = {
			"user.getinfo": {
				user: { name: "mo", artist_count: "3", playcount: attr.total, registered: { unixtime: `${PLAYS.at(-1)}` } },
			},
			"user.getrecenttracks": {
				recenttracks: {
					track: hit.slice((page - 1) * n("limit"), page * n("limit")).map((p) => ({
						name: `Song by ${bandOf(p)}`,
						artist: { "#text": bandOf(p) },
						date: { uts: `${p / 1000}` },
					})),
					"@attr": attr,
				},
			},
			"user.getweeklyartistchart": { weeklyartistchart: { artist } },
			"user.gettopartists": { topartists: { artist, "@attr": attr } },
			"user.getweeklytrackchart": { weeklytrackchart: { track } },
			"user.gettoptracks": { toptracks: { track, "@attr": attr } },
		};
		return answers[method] ?? { weeklyalbumchart: { album: [] }, topalbums: { album: [], "@attr": attr } };
	}

	private statsFm(url: URL): unknown {
		const q = url.searchParams;
		const hit = this.in(Number(q.get("after") ?? 0), Number(q.get("before") ?? Number.POSITIVE_INFINITY));
		const rows = tally(hit).map((r, i) => ({ position: i + 1, streams: r.n, playedMs: r.n * 180_000, name: r.name }));
		const artist = (name: string) => ({ id: BANDS.indexOf(name) + 1, name, genres: ["pop"] });
		const track = (name: string) => ({
			id: BANDS.indexOf(name) + 1,
			name: `Song by ${name}`,
			artists: [artist(name)],
			albums: [],
		});
		const path = url.pathname;
		if (path.endsWith("/users/mo")) return { item: { id: "mo", customId: "mo", isPlus: true } };
		if (path.endsWith("/streams/stats"))
			return {
				items: {
					count: hit.length,
					durationMs: hit.length * 180_000,
					cardinality: { tracks: rows.length, artists: rows.length },
				},
			};
		if (path.endsWith("/dates")) {
			const at = (n: number, from: number, of: (d: Date) => number) =>
				Object.fromEntries(
					Array.from({ length: n }, (_, i) => {
						const count = hit.filter((p) => of(new Date(p)) === i + from).length;
						return [i + from, { count, durationMs: count * 180_000 }];
					}),
				);
			return {
				items: {
					hours: at(24, 0, (d) => d.getHours()),
					weekDays: at(7, 1, (d) => d.getDay() || 7),
					monthDays: at(31, 1, (d) => d.getDate()),
				},
			};
		}
		if (path.endsWith("/top/artists")) return { items: rows.map((r) => ({ ...r, artist: artist(r.name) })) };
		if (path.endsWith("/top/tracks")) return { items: rows.map((r) => ({ ...r, track: track(r.name) })) };
		return { items: [] };
	}

	private listenBrainz(url: URL): unknown {
		const q = url.searchParams;
		if (url.pathname.endsWith("/listen-count")) return { payload: { count: this.in(0, this.now + 1).length } };
		if (!url.pathname.endsWith("/listens")) return undefined;
		const to = q.get("max_ts");
		const hit = this.in(Number(q.get("min_ts") ?? 0) * 1000 + 1, to ? Number(to) * 1000 : Number.POSITIVE_INFINITY);
		const listens = hit.slice(0, Number(q.get("count") ?? 25)).map((p) => ({
			listened_at: p / 1000,
			track_metadata: { track_name: `Song by ${bandOf(p)}`, artist_name: bandOf(p), release_name: "Album" },
		}));
		return { payload: { count: listens.length, listens, oldest_listen_ts: (PLAYS.at(-1) ?? 0) / 1000 } };
	}
}
const bandOf = (p: number) => BANDS[(p / MIN / 10) % 7 < 4 ? 0 : (p / MIN / 10) % 7 < 6 ? 1 : 2];
const tally = (hit: number[]) =>
	BANDS.map((name) => ({ name, n: hit.filter((p) => bandOf(p) === name).length }))
		.filter((r) => r.n > 0)
		.sort((a, b) => b.n - a.n);

const active = (id: string) => ({ "listening-stats:active-provider": id });
const ACCOUNTS: Record<string, Record<string, string>> = {
	lastfm: {
		"listening-stats:lastfm-provider": JSON.stringify({ username: "mo", apiKey: "a".repeat(32) }),
		...active("lastfm"),
	},
	statsfm: { "listening-stats:statsfm": JSON.stringify({ username: "mo", isPlus: true }), ...active("statsfm") },
	listenbrainz: { "listening-stats:listenbrainz": JSON.stringify({ username: "mo" }), ...active("listenbrainz") },
};

/** Covers that come in ask for the lists again: another matter. */
const NO_COVERS = { "listening-stats:v3:cover-lookup": "false" };

/** An export that ends this morning: few plays yesterday morning, many yesterday evening. */
const morning = JSON.stringify(
	[
		...Array.from({ length: 24 }, (_, i) => NOON - 5 * HOUR + i * 7 * MIN),
		...Array.from({ length: 12 }, (_, i) => NOON - 29 * HOUR + i * 7 * MIN),
		...Array.from({ length: 40 }, (_, i) => NOON - 19 * HOUR + i * 5 * MIN),
		...Array.from({ length: 200 }, (_, i) => NOON - 50 * HOUR - i * 5 * HOUR),
	].map((p, i) => entry(p, `Song ${i % 9}`, BANDS[i % 3])),
);

/** The app with a source at noon. From here on its clock only moves when the test says so. */
async function start(open: (s?: object) => Promise<App>, source: string): Promise<{ page: Page; net: Services }> {
	const net = new Services();
	const { page, context } = await open({
		with: "nothing",
		motion: "off",
		localStorage: { ...NO_COVERS, ...ACCOUNTS[source] },
	});
	await context.route(/ws\.audioscrobbler\.com|api\.stats\.fm|api\.listenbrainz\.org/, (r) => net.answer(r));
	await page.clock.install({ time: NOON });
	await page.reload();
	if (source === "export") {
		await importFile(page, "Streaming_History_Audio_2026_0.json", morning);
		await page.locator(".connect-landed .btn").click();
	}
	if (source === "sample") await page.locator(".connect-demo button").click();
	return { page, net };
}

/** Everything Home says about the period, without the list of the latest plays and its "5 min ago". */
const says = (page: Page) =>
	page.evaluate(() => [
		document.querySelector("#main h1")?.parentElement?.textContent,
		...[...document.querySelectorAll("#main .stat")].map((e) => e.textContent),
	]);

/** Awake: the page's clock runs. */
async function awake(page: Page, net: Services, ms: number): Promise<void> {
	for (let left = ms; left > 0; left -= 5 * MIN) {
		net.now += Math.min(left, 5 * MIN);
		await page.clock.runFor(Math.min(left, 5 * MIN));
		await settled(page);
	}
	// The app looks at the clock every five seconds.
	net.now += 6000;
	await page.clock.runFor(6000);
}
/** Asleep: timers that came due meanwhile fire once when it wakes up. Then a few seconds, not five minutes. */
async function asleep(page: Page, net: Services, ms: number): Promise<void> {
	net.now += ms;
	await page.clock.fastForward(ms);
	net.now += 6000;
	await page.clock.runFor(6000);
}

const PERIODS = ["today", "this-week", "this-year", "all-time", "2026-12-20..2026-12-23"];
const FREE = new Set(["lastfm", "export", "sample"]);

for (const source of ["lastfm", "listenbrainz", "statsfm", "export", "sample"])
	for (const period of PERIODS.filter((p) => FREE.has(source) || !p.includes("..")))
		test(`open for hours, the same as just loaded: ${source}, ${period}`, async ({ open }) => {
			const { page, net } = await start(open, source);
			await openPage(page, `?period=${period}`);
			for (const [name, pass] of [
				["an hour open", () => awake(page, net, HOUR)],
				["six hours asleep", () => asleep(page, net, 6 * HOUR)],
				["asleep over midnight", () => asleep(page, net, 9 * HOUR)],
			] as const) {
				const before = await says(page);
				await pass();
				// Read again while answers come in, then once more from a page that knows nothing older.
				await settled(page);
				await page.waitForTimeout(150);
				const open = await says(page);
				if (source === "sample") {
					// Made anew by a reload, so compared with what the same visit says when everything is asked again.
					await openPage(page, "settings");
					await page.clock.runFor(61_000);
					await openPage(page, `?period=${period}`);
					// Time, plays, artists and songs. The days since go on, and the streak then ends yesterday.
					if (period === "all-time") expect(open.slice(1, 5), `${name}: stood still`).toEqual(before.slice(1, 5));
				} else await page.reload();
				await settled(page);
				expect(await says(page), name).toEqual(open);
				if (source in ACCOUNTS && name !== "asleep over midnight")
					expect(open, `${name}: moved on`).not.toEqual(before);
			}
		});

/** The first number of a text: "1,234 plays" is 1234. */
const count = (text: string | null | undefined) => Number(text?.replace(/,/g, "").match(/\d+/)?.[0]);

test("sample data open for hours: every page counts the same plays, until it is loaded again", async ({ open }) => {
	const { page, net } = await start(open, "sample");
	/** A tile as it is read out: its number rolls in as rows of digits that are only drawn. */
	const tile = async (label: string) =>
		count(
			await page
				.locator("#main .stat")
				.filter({ hasText: label })
				.first()
				.evaluate((e, from) => {
					const copy = e.cloneNode(true) as Element;
					for (const x of copy.querySelectorAll("[aria-hidden=true]")) x.remove();
					return copy.textContent?.split(from)[1];
				}, label),
		);
	const numbers = async () => {
		await openPage(page, "?period=all-time");
		const home = await tile("Plays");
		await openPage(page, "track?name=Slow%20Bloom&artist=Mara%20Okafor");
		const song = await tile("Plays, all time");
		await openPage(page, "album?name=Slow%20Bloom&artist=Mara%20Okafor");
		const album = await tile("Plays, all time");
		await openPage(page, "datatrail");
		const entries = await tile("Entries Spotify kept");
		await openPage(page, "history");
		const newest = await page.locator("#main .row.is-recent").first().textContent();
		return { home, song, album, entries, newest };
	};
	const artist = async () => ({
		head: count((await page.locator("#main .hero-meta").textContent())?.match(/[\d,]+ plays/)?.[0]),
		tile: await tile("Last 4 weeks"),
		all: await tile("Plays, all time"),
	});
	const noon = await numbers();
	for (const n of [noon.home, noon.song, noon.album, noon.entries]) expect(n).toBeGreaterThan(0);
	await openPage(page, "artist?name=Night%20Ferry&period=last-4-weeks");
	const { all } = await artist();
	for (const ms of [6 * HOUR + 10 * MIN, 14 * HOUR]) {
		await asleep(page, net, ms);
		await settled(page);
		const now = await artist();
		expect(now.head).toBeGreaterThan(0);
		expect(now).toEqual({ head: now.head, tile: now.head, all });
		expect(await numbers()).toEqual(noon);
		await openPage(page, "artist?name=Night%20Ferry&period=last-4-weeks");
	}
	await page.reload();
	await openPage(page, "?period=today");
	expect(await tile("Plays")).toBeGreaterThan(0);
});

/** What is on screen while time passes: anything that says "wait", pales or empties for the refresh. */
const watch = (page: Page, what: string) =>
	page.evaluate((selector) => {
		const seen = new Set<string>();
		Object.assign(window, { seen });
		const look = () => {
			for (const e of document.querySelectorAll(selector)) seen.add(e.className || e.tagName);
		};
		new MutationObserver(look).observe(document.documentElement, { subtree: true, childList: true, attributes: true });
	}, what);
const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

for (const [source, where] of [
	["export", "?period=today"],
	["export", "artists?period=this-week"],
	["export", "share?what=receipt&period=today"],
	["lastfm", "share?what=receipt&period=today"],
	["statsfm", "share?what=glance&period=today"],
] as const)
	test(`the refresh every five minutes goes unnoticed: ${source}, ${where}`, async ({ open }) => {
		const { page, net } = await start(open, source);
		await openPage(page, where);
		await page.waitForTimeout(200);
		const waits = "#main .is-old, #main .skeleton, #main .shapes, #main .is-waiting, #main .share-empty";
		await watch(page, source === "export" ? `${waits}, #main [aria-busy=true], .load-bar:not([hidden])` : waits);
		await awake(page, net, 30 * MIN);
		expect(await seen(page)).toEqual([]);
	});

for (const [source, where] of [
	["lastfm", "year"],
	["listenbrainz", "year"],
	["statsfm", "artists?period=today"],
	["statsfm", "tracks?period=this-week"],
	["listenbrainz", "share?what=numbers&period=today"],
	["lastfm", "share?what=numbers&period=all-time"],
] as const)
	test(`${where} for hours, the same as just loaded: ${source}`, async ({ open }) => {
		const { page, net } = await start(open, source);
		await openPage(page, where);
		const words = () =>
			page.evaluate(() => [
				document.querySelector("#main")?.textContent,
				document.querySelector(".share-canvas")?.getAttribute("aria-label"),
			]);
		for (const pass of [() => awake(page, net, HOUR), () => asleep(page, net, 4 * HOUR)]) {
			const before = await words();
			await pass();
			await settled(page);
			await page.waitForTimeout(150);
			const open = await words();
			expect(open).not.toEqual(before);
			await page.reload();
			await settled(page);
			await expect.poll(words).toEqual(open);
		}
	});

const card = (page: Page) => page.locator(".share-canvas[role=img]");
const download = (page: Page) => page.getByRole("button", { name: "Download", exact: true });

test("a receipt never has songs from now above totals from this morning", async ({ open }) => {
	const { page, net } = await start(open, "statsfm");
	/** The plays on the receipt: one number for each of the three songs, then the total if there is one. */
	const plays = async () =>
		[...((await card(page).getAttribute("aria-label")) ?? "").matchAll(/Plays: (\d+)/g)].map((m) => Number(m[1]));
	await openPage(page, "share?what=receipt&period=today");
	const noon = await card(page).getAttribute("aria-label");
	await openPage(page, "settings");
	await asleep(page, net, 6 * HOUR);
	// The songs come at once, the totals are slow: nothing to take away until they are there.
	net.slow = /streams\/stats/;
	await page.evaluate(() => {
		location.hash = "#/share?what=receipt&period=today";
	});
	await expect.poll(() => net.waiting.length).toBeGreaterThan(0);
	await page.waitForTimeout(300);
	await expect(download(page)).toBeDisabled();
	net.release();
	await expect(download(page)).toBeEnabled();
	const evening = await card(page).getAttribute("aria-label");
	expect(evening).not.toBe(noon);
	const [a, b, c, total] = await plays();
	// Six until noon, then one every ten minutes.
	expect(total).toBe(6 + 36);
	expect(a + b + c).toBe(total);

	// Now only the totals fail: the songs stand alone, or none of it is new.
	await openPage(page, "settings");
	await asleep(page, net, 2 * HOUR);
	net.fails = /streams\/stats/;
	await openPage(page, "share?what=receipt&period=today");
	await expect(download(page)).toBeEnabled();
	expect(await plays()).toHaveLength(3);
	expect(await card(page).getAttribute("aria-label")).not.toContain("Time: ");
	await openPage(page, "share?what=glance&period=today");
	await expect(page.locator(".share-empty")).toContainText("from different times");
	await expect(download(page)).toHaveCount(0);
});

test("a card that lacks an answer says what went wrong, not that there is nothing", async ({ open }) => {
	const { page, net } = await start(open, "statsfm");
	net.fails = /top\/artists/;
	await openPage(page, "share?what=glance&period=today");
	const says = page.locator(".share-preview");
	await expect(says).toContainText("Retry");
	await expect(says).not.toContainText("Nothing to share");
	net.fails = /^$/;
	await says.getByRole("button", { name: "Retry" }).click();
	await expect(card(page)).toHaveAttribute("aria-label", /Nova/);
	await expect(download(page)).toBeEnabled();
});

for (const [where, ms] of [
	["?period=this-year", 20 * MIN],
	["compare?period=this-year", 8 * HOUR],
] as const)
	test(`Your year is there at once after a sleep on ${where}`, async ({ open }) => {
		const { page, net } = await start(open, "export");
		await openPage(page, where);
		await asleep(page, net, ms);
		await page.locator('a[href*="#/year"]:visible').first().click();
		// The clock stands still here, so nothing that waits for the next minute can come.
		await expect.poll(() => page.locator(".story-seg").count()).toBeGreaterThan(1);
	});

test("an export open for days says where its data ends, as one just loaded does", async ({ open }) => {
	const { page, net } = await start(open, "export");
	for (const where of ["track?name=Song%201&artist=Kite", "artist?name=Kite"]) {
		await openPage(page, where);
		await expect(page.locator("#main")).not.toContainText("Up to December 23");
		await expect(page.locator(".data-end")).toHaveCount(0);
		// Over midnight, and then into the new year.
		for (const days of [1, 9]) {
			await asleep(page, net, days * 24 * HOUR);
			await settled(page);
			const words = () => page.evaluate(() => document.querySelector("#main")?.textContent);
			const open = await words();
			expect(open).toContain("Up to December 23");
			await expect(page.locator(".data-end")).toHaveCount(1);
			await page.reload();
			await settled(page);
			await expect.poll(words).toBe(open);
		}
		await page.clock.setSystemTime(NOON);
		net.now = NOON;
		await page.reload();
		await settled(page);
	}
});
