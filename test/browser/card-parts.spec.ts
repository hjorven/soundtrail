/**
 * What leaves the page as a picture never says something for which a part of the numbers is missing: no
 * other listening type, no guessed last day, no top genre from half the artists, and a note where the
 * service itself hasn't counted right.
 */
import type { Page, Route } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

const HOUR = 3_600_000;
const NOON = new Date("2026-12-23T12:00:00+01:00").getTime();
const headers = { "access-control-allow-origin": "*" };
const NO_COVERS = { "listening-stats:v3:cover-lookup": "false" };
const card = (page: Page) => page.locator(".share-canvas[role=img]");
const words = (page: Page) => page.locator(".share-preview");

interface Account {
	stored: Record<string, string>;
	hosts: RegExp;
	/** The request for the top artists. */
	artists: RegExp;
	answer: (url: URL) => unknown;
}

/** 1,000 plays spread evenly over the day, 330 of them by one artist: a Loyalist. */
const ARTISTS = [330, ...Array(10).fill(67)].map((n, i) => ({ name: `Band ${i}`, n }));
const HOURS = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, { count: 40, durationMs: 40 }]));

const statsFm: Account = {
	stored: {
		"listening-stats:statsfm": JSON.stringify({ username: "mo", isPlus: true }),
		"listening-stats:active-provider": "statsfm",
	},
	hosts: /api\.stats\.fm/,
	artists: /\/top\/artists/,
	answer: ({ pathname: path }) => {
		if (path.endsWith("/users/mo")) return { item: { id: "mo", customId: "mo", isPlus: true } };
		if (path.endsWith("/streams/stats"))
			return { items: { count: 1000, durationMs: 180_000_000, cardinality: { tracks: 400, artists: 11 } } };
		if (path.endsWith("/dates")) return { items: { hours: HOURS, weekDays: {}, monthDays: {} } };
		if (path.endsWith("/top/artists"))
			return {
				items: ARTISTS.map((a, i) => ({
					position: i + 1,
					streams: a.n,
					playedMs: a.n * 180_000,
					artist: { id: i + 1, name: a.name, genres: [] },
				})),
			};
		return { items: [] };
	},
};

const lastFm: Account = {
	stored: {
		"listening-stats:lastfm-provider": JSON.stringify({ username: "mo", apiKey: "a".repeat(32) }),
		"listening-stats:active-provider": "lastfm",
	},
	hosts: /ws\.audioscrobbler\.com/,
	artists: /method=user\.gettopartists/i,
	answer: ({ searchParams: q }) => {
		const method = (q.get("method") ?? "").toLowerCase();
		const artist = ARTISTS.map((a) => ({ name: a.name, playcount: `${a.n}` }));
		if (method === "user.getinfo")
			return { user: { name: "mo", artist_count: "11", playcount: "1000", registered: { unixtime: "1600000000" } } };
		if (method === "user.gettopartists") return { topartists: { artist, "@attr": { total: "11" } } };
		if (method === "user.getrecenttracks") {
			const [limit, page] = [Number(q.get("limit")), Number(q.get("page") ?? 1)];
			// One every hour, so no part of the day is ahead.
			const all = Array.from({ length: 1000 }, (_, i) => NOON / 1000 - 60 - i * 3600).filter(
				(at) => at >= Number(q.get("from") ?? 0) && at <= Number(q.get("to") ?? 1e12),
			);
			const track = all.slice((page - 1) * limit, page * limit).map((at) => ({
				name: "Song",
				artist: { "#text": "Band 0" },
				date: { uts: `${at}` },
			}));
			return {
				recenttracks: {
					track,
					"@attr": { total: `${all.length}`, totalPages: `${Math.ceil(all.length / limit)}` },
				},
			};
		}
		return { toptracks: { track: [] }, topalbums: { album: [] } };
	},
};

/** The app with an account at noon; what matches `net.fails` gets a 502. */
async function start(open: (s?: object) => Promise<App>, account: Account, locale = "en-US") {
	const net = { fails: /^$/ };
	const { page, context } = await open({
		with: "nothing",
		motion: "off",
		locale,
		localStorage: { ...NO_COVERS, ...account.stored },
	});
	await context.route(account.hosts, (route: Route) => {
		const url = route.request().url();
		if (net.fails.test(url)) return route.fulfill({ status: 502, headers, json: {} });
		const json = account.answer(new URL(url));
		return json === undefined ? route.fulfill({ status: 204, headers }) : route.fulfill({ headers, json });
	});
	await page.clock.install({ time: NOON });
	await page.reload();
	return { page, net };
}

/** The clock goes on a second at a time, so a retry after a pause gets its answer. */
async function until(page: Page, done: () => Promise<void>): Promise<void> {
	await expect(async () => {
		await page.clock.runFor(5000);
		await done();
	}).toPass({ timeout: 60_000 });
}

for (const [name, account] of [
	["stats.fm", statsFm],
	["Last.fm", lastFm],
] as const) {
	test(`${name}: without the artists there is no listening type, on Home and on the card`, async ({ open }) => {
		const { page, net } = await start(open, account);
		net.fails = account.artists;
		await openPage(page, "?period=all-time");
		await until(page, () => expect(page.locator(".insights.is-waiting")).toHaveCount(0, { timeout: 100 }));
		await expect(page.locator("#main")).not.toContainText("Your type:");
		await page.evaluate(() => {
			location.hash = "#/share?what=persona&period=all-time";
		});
		const retry = words(page).getByRole("button", { name: "Retry" });
		await until(page, () => expect(retry).toBeVisible({ timeout: 100 }));
		await expect(card(page)).toHaveCount(0);
		await expect(page.locator(".share-actions")).toHaveCount(0);
		net.fails = /^$/;
		await retry.click();
		await until(page, () =>
			expect(card(page)).toHaveAttribute("aria-label", /The Loyalist\. Band 0 is your constant/, { timeout: 100 }),
		);
		await openPage(page, "?period=all-time");
		await expect(page.locator("#main")).toContainText("Your type: The Loyalist");
	});

	test(`${name}: asleep for six hours, then no artists: Home and card agree`, async ({ open }) => {
		const { page, net } = await start(open, account);
		const go = (hash: string) =>
			page.evaluate((to) => {
				location.hash = to;
			}, hash);
		const home = page.locator("#main");
		await openPage(page, "share?what=persona&period=all-time");
		await expect(card(page)).toHaveAttribute("aria-label", /The Loyalist/);
		await openPage(page, "?period=all-time");
		await expect(home).toContainText("Your type: The Loyalist");
		net.fails = account.artists;
		await page.clock.fastForward(6 * HOUR);
		// The summary is from now and the artists are from noon.
		await until(page, () => expect(home).not.toContainText("Your type:", { timeout: 100 }));
		await go("#/share?what=persona&period=all-time");
		await until(page, () => expect(words(page)).toContainText("from different times right now", { timeout: 100 }));
		await expect(card(page)).toHaveCount(0);
		net.fails = /^$/;
		await until(page, async () => {
			await page.clock.runFor(60_000);
			await expect(card(page)).toHaveAttribute("aria-label", /The Loyalist/, { timeout: 100 });
		});
		await go("#/?period=all-time");
		await until(page, () => expect(home).toContainText("Your type: The Loyalist", { timeout: 100 }));
	});
}

test("stats.fm sorted by time: a genre with a third of the plays is no genre hopping", async ({ open }) => {
	// Plays of 1,000, seconds per play: ambient has the most time, pop the most plays.
	const GENRES: [string, number, number][] = [
		["ambient", 140, 600],
		["pop", 340, 150],
		...["rock", "jazz", "folk", "soul", "punk", "house"].map((g): [string, number, number] => [g, 80, 150]),
	];
	const account: Account = {
		...statsFm,
		answer: (url) => {
			const byTime = url.searchParams.get("orderBy") === "TIME";
			const items = url.pathname.endsWith("/top/genres")
				? [...GENRES]
						.sort((a, b) => (byTime ? b[1] * b[2] - a[1] * a[2] : b[1] - a[1]))
						.map(([tag, n, s], i) => ({
							position: i + 1,
							streams: n,
							playedMs: n * s * 1000,
							genre: { tag },
						}))
				: url.pathname.endsWith("/top/artists")
					? Array.from({ length: 20 }, (_, i) => ({
							position: i + 1,
							streams: 50 - i,
							playedMs: 50_000 - i,
							artist: { id: i + 1, name: `Band ${i}`, genres: [] },
						}))
					: undefined;
			return items ? { items } : statsFm.answer(url);
		},
	};
	const { page } = await start(open, account);
	const styles = new Set<string>();
	for (const by of ["Plays", "Time"]) {
		await openPage(page, "artists?period=all-time");
		await page.locator("#main").getByRole("radio", { name: by, exact: true }).check({ force: true });
		await openPage(page, "?period=all-time");
		await expect(page.locator(".insights")).toContainText("Your type: ");
		await expect(page.locator(".insights")).not.toContainText("Genre Hopper");
		styles.add((await page.locator(".insights").textContent()) ?? "");
		await openPage(page, "share?what=persona&period=all-time");
		await expect(card(page)).not.toHaveAttribute("aria-label", /Genre Hopper/);
	}
	// The order of the lists doesn't change who you are.
	expect(styles.size).toBe(1);
});

/* ---------------- ListenBrainz's own statistics ---------------- */

const day = (m: number, d: number, y = 2026) => Date.UTC(y, m - 1, d) / 1000;

/** 12,000 plays this year, counted until 22 December; `total` is how many there really are. */
function listenBrainz(total = 12_000): Account {
	return {
		stored: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "mo" }),
			"listening-stats:active-provider": "listenbrainz",
		},
		hosts: /api\.listenbrainz\.org/,
		artists: /\/artists\?/,
		answer: (url) => {
			const what = url.pathname.split("/").pop() ?? "";
			const all = url.searchParams.get("range") === "all_time";
			if (!all && !["this_year", null].includes(url.searchParams.get("range"))) return undefined;
			const base = {
				from_ts: all ? day(1, 1, 2002) : day(1, 1),
				to_ts: day(1, 1, 2027),
				last_updated: day(12, 22) + 7200,
			};
			const [artist_name, listen_count] = ["Nova", 9000];
			const row = { artist_name, listen_count };
			const answers: Record<string, unknown> = {
				"listen-count": { count: total },
				artists: { ...base, artists: [row], total_artist_count: 1 },
				recordings: { ...base, recordings: [{ ...row, track_name: "Glow" }], total_recording_count: 1 },
				"release-groups": { ...base, release_groups: [{ ...row, release_group_name: "Lamps" }] },
				"listening-activity": {
					...base,
					listening_activity: all
						? [{ from_ts: day(1, 1), listen_count: 12_000 }]
						: Array.from({ length: 12 }, (_, m) => ({ from_ts: day(m + 1, 1), listen_count: 1000 })),
				},
				"daily-activity": { ...base, daily_activity: { Monday: [{ hour: 12, listen_count: 500 }] } },
				listens: { count: 0, listens: [], oldest_listen_ts: day(1, 1) },
			};
			return answers[what] && { payload: answers[what] };
		},
	};
}

test("ListenBrainz: a card never names a day that wasn't counted, also when an answer is missing", async ({ open }) => {
	const { page, net } = await start(open, listenBrainz());
	await openPage(page, "share?what=artists&period=this-year");
	await expect(card(page)).toHaveAttribute("aria-label", /Jan.1.to.Dec.22,.2026/);
	// Eight hours later, and a quarter of an hour after midnight.
	for (const [sleep, fails] of [
		[8 * HOUR, /recordings/],
		[4.25 * HOUR, /listening-activity/],
	] as const) {
		net.fails = fails;
		await page.clock.fastForward(sleep);
		for (let i = 0; i < 12; i++) {
			await page.clock.runFor(10_000);
			const label =
				(await card(page)
					.getAttribute("aria-label", { timeout: 200 })
					.catch(() => null)) ?? "";
			expect(label).not.toMatch(/Dec\s2[34]/);
		}
	}
	net.fails = /^$/;
	await until(page, async () => {
		await page.clock.runFor(60_000);
		await expect(card(page)).toHaveAttribute("aria-label", /to.Dec.22,.2026/, { timeout: 100 });
	});
});

for (const [locale, missing, removed] of [
	["en-US", "ListenBrainz hasn't counted all plays yet", "ListenBrainz still counts deleted plays"],
	["de-DE", "ListenBrainz hat noch nicht alle Plays gezählt", "ListenBrainz zählt gelöschte Plays noch mit"],
] as const)
	test(`every card from ListenBrainz's statistics says what is wrong with them, ${locale}`, async ({ open }) => {
		// 4% too few and 2% too many in the statistics.
		for (const [total, note] of [
			[12_480, missing],
			[11_760, removed],
		] as const) {
			const { page } = await start(open, listenBrainz(total), locale);
			for (const what of ["artists", "glance", "lineup", "receipt", "tracks", "albums", "numbers"]) {
				await openPage(page, `share?what=${what}&period=all-time`);
				await expect(card(page)).toHaveAttribute("aria-label", new RegExp(`${note} · soundtrail`));
				await expect(page.locator(".share-caption p")).toContainText(`${note}. soundtrail`);
			}
		}
		const { page } = await start(open, listenBrainz(), locale);
		await openPage(page, "share?what=artists&period=all-time");
		await expect(card(page)).toHaveAttribute("aria-label", /ListenBrainz · soundtrail/);
	});

/* ---------------- genres while artists are looked up ---------------- */

test("with half the artists looked up no picture names the top genre as if it were sure", async ({ open }) => {
	const { page } = await open({ with: "nothing", motion: "off", locale: "en-US", localStorage: NO_COVERS });
	// Four artists with 40 plays each are Metal (160 plays), twenty-four with 15 each are Pop (360).
	const plays = Array.from({ length: 28 }, (_, a) => Array(a < 4 ? 40 : 15).fill(a)).flat();
	const text = JSON.stringify(
		plays.map((a, i) => entry(Date.now() - (i + 1) * 1.7 * HOUR, `Song ${i % 4}`, `Act ${a}`)),
	);
	let answers = 0;
	await page.route("https://api.stats.fm/**", async (route) => {
		// The first ones answer, the others wait until the lookup is stopped.
		if (answers++ >= 6) return;
		const name = new URL(route.request().url()).searchParams.get("query") ?? "";
		const genre = Number(name.split(" ")[1]) < 4 ? "metal" : "pop";
		await route.fulfill({ headers, json: { items: { artists: [{ name, genres: [genre], image: null }] } } });
	});
	await importFile(page, "Streaming_History_Audio_2025_0.json", text);
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	await openPage(page, "share?what=numbers&period=all-time");
	const before = await card(page).getAttribute("aria-label");
	await openPage(page, "genres?period=all-time");
	await page
		.getByRole("button", { name: /^Look up/ })
		.first()
		.click();
	await expect(page.locator("#main")).toContainText(/[4-6] of 28/);
	await page.getByRole("button", { name: "Stop", exact: true }).click();
	await expect(page.getByRole("button", { name: "Look up the rest" }).first()).toBeVisible();
	await openPage(page, "share?what=numbers&period=all-time");
	await expect(page.locator(".share-controls")).toContainText(/[4-6] of 28 artists looked up/);
	expect(await card(page).getAttribute("aria-label")).toBe(before);
	expect(before).not.toContain("Top genre");
});
