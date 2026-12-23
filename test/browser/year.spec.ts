/** Your year: it counts on while it stays open, and never passes old numbers off as new ones. */
import type { Page, Route } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, test } from "./app";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const sec = (ms: number) => Math.floor(ms / 1000);
const headers = { "access-control-allow-origin": "*" };

/** What the slide on screen says, also to screen readers. */
const said = (page: Page) => page.locator(".story > p.sr-only");
const slide = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}, slide`) }).click();

/** Last.fm with these scrobbles (seconds, newest first), for an account made on `registered`. */
function lastFm(list: () => number[], registered: number) {
	return (route: Route) => {
		const q = new URL(route.request().url()).searchParams;
		const n = (k: string) => Number(q.get(k));
		const method = (q.get("method") ?? "").toLowerCase();
		const hit = list().filter((s) => s >= n("from") && s <= (n("to") || Number.POSITIVE_INFINITY));
		const page = n("page") || 1;
		const top = { name: "Song", artist: { name: "Band", "#text": "Band" }, playcount: `${hit.length}` };
		const body: Record<string, unknown> = {
			"user.getinfo": { user: { artist_count: "1", registered: { unixtime: `${registered}` } } },
			"user.getrecenttracks": {
				recenttracks: {
					track: hit
						.slice((page - 1) * n("limit"), page * n("limit"))
						.map((s) => ({ name: "Song", artist: { "#text": "Band" }, date: { uts: `${s}` } })),
					"@attr": { total: `${hit.length}`, totalPages: `${Math.ceil(hit.length / n("limit"))}` },
				},
			},
			"user.getweeklyartistchart": { weeklyartistchart: { artist: [{ name: "Band", playcount: `${hit.length}` }] } },
			"user.getweeklytrackchart": { weeklytrackchart: { track: [top] } },
			"user.gettopartists": { topartists: { artist: [{ name: "Band", playcount: `${hit.length}` }] } },
			"user.gettoptracks": { toptracks: { track: [top] } },
		};
		return route.fulfill({
			headers,
			json: body[method] ?? { weeklyalbumchart: { album: [] }, topalbums: { album: [] } },
		});
	};
}

const connected = {
	"listening-stats:lastfm-provider": JSON.stringify({ username: "tester", apiKey: "a".repeat(32) }),
	"listening-stats:active-provider": "lastfm",
};

/** The app with an account at a fixed time. The clock only moves when the test says so. */
async function account({ page, context }: App, now: number, answer: (route: Route) => unknown): Promise<void> {
	await context.route(/ws\.audioscrobbler\.com/, answer);
	await page.clock.install({ time: now });
	await page.reload();
	await openPage(page, "year");
	await expect(page.locator(".story-seg").nth(3)).toBeAttached();
}

const NOW = new Date(2026, 11, 22, 9).getTime();

for (const where of ["year", "share?year=2026&what=numbers"])
	test(`a running year counts on while the page stays open: ${where}`, async ({ open }) => {
		let now = NOW;
		// One play an hour until the page opens, then four more, one every five minutes.
		const old = Array.from({ length: 400 }, (_, i) => sec(NOW - (i + 1) * HOUR));
		const fresh = Array.from({ length: 4 }, (_, i) => sec(NOW + (i + 1) * 5 * 60_000));
		const list = () => [...fresh.filter((s) => s * 1000 <= now).reverse(), ...old];
		const app = await open({ with: "nothing", localStorage: connected });
		await account(app, NOW, lastFm(list, sec(new Date(2020, 0, 1).getTime())));
		await openPage(app.page, where);
		const plays =
			where === "year" ? app.page.locator(".st-intro .st-lead") : app.page.locator("#main [role=img]").first();
		const text = async () => (await plays.textContent()) + ((await plays.getAttribute("aria-label")) ?? "");
		await expect.poll(text).toContain("400");
		// The page's clock can outrun an answer that is still on its way, so it ticks on until the plays are in.
		await expect(async () => {
			now += 60_000;
			await app.page.clock.runFor(60_000);
			expect(await text()).toContain("404");
		}).toPass({ intervals: [50], timeout: 20_000 });
	});

test("an account with scrobbles from before it was made: every year, and no false beginning", async ({ open }) => {
	// 20 plays a day in 2026, more than the days are loaded for, and a few in 2024.
	const list = Array.from({ length: 356 * 20 }, (_, i) => sec(NOW - HOUR - i * (DAY / 20)));
	list.push(sec(new Date(2024, 1, 10, 9).getTime()));
	const app = await open({ with: "nothing", localStorage: connected });
	await account(
		app,
		NOW,
		lastFm(() => list, sec(new Date(2026, 9, 1).getTime())),
	);
	await expect(app.page.locator(".year-pick")).toContainText("2024");
	await slide(app.page, "Your trail");
	await expect(said(app.page)).toContainText("Your trail");
	await expect(said(app.page)).not.toContainText("Counted from");
});

test("roughly known hours are named as such, without a share", async ({ open }) => {
	const app = await open({
		with: "nothing",
		localStorage: {
			"listening-stats:listenbrainz": JSON.stringify({ username: "tester" }),
			"listening-stats:active-provider": "listenbrainz",
		},
	});
	const from_ts = Date.UTC(2026, 0, 1) / 1000;
	const listens = (n: number, max: number) =>
		Array.from({ length: n }, (_, i) => ({
			listened_at: max - 1 - i * 60,
			track_metadata: { track_name: `Song ${i % 5}`, artist_name: `Artist ${i % 5}` },
		}));
	await app.page.clock.install({ time: NOW });
	await app.context.route(/api\.listenbrainz\.org/, (route) => {
		const url = new URL(route.request().url());
		const what = url.pathname.split("/").pop();
		const all = url.searchParams.get("range") === "all_time";
		const base = { from_ts, to_ts: sec(NOW) };
		const answers: Record<string, unknown> = {
			"listen-count": { count: 60_000 },
			artists: { ...base, artists: [{ artist_name: "Band", listen_count: 9000 }], total_artist_count: 1 },
			recordings: {
				...base,
				recordings: [{ track_name: "Song", artist_name: "Band", listen_count: 9000 }],
				total_recording_count: 1,
			},
			"listening-activity": {
				...base,
				listening_activity: Array.from({ length: 12 }, (_, m) => ({
					from_ts: Date.UTC(2026, m, 1) / 1000,
					listen_count: 4000 + m,
				})),
			},
			"daily-activity": {
				...base,
				daily_activity: {
					Monday: Array.from({ length: 24 }, (_, hour) => ({ hour, listen_count: hour === 12 ? 9000 : 1700 })),
				},
			},
			listens: {
				listens: listens(Number(url.searchParams.get("count")), Number(url.searchParams.get("max_ts")) || sec(NOW)),
				oldest_listen_ts: from_ts,
			},
		};
		// Of all time only the number of plays is known: it holds them all, so nothing is missing from the year.
		if (all && what === "listening-activity")
			answers[what] = { ...base, listening_activity: [{ from_ts, listen_count: 60_000 }] };
		const known = !all || what === "listen-count" || what === "listening-activity";
		const payload = known ? answers[what ?? ""] : undefined;
		return payload ? route.fulfill({ headers, json: { payload } }) : route.fulfill({ status: 204, headers });
	});
	await app.page.reload();
	await openPage(app.page, "year");
	await slide(app.page, "Your hours");
	await expect(app.page.locator(".st-name")).toHaveText(/^around /);
	await expect(said(app.page)).toContainText("These hours are approximate");
	await expect(said(app.page)).not.toContainText("%");
});

test("after an import the numbers on screen are marked until the new ones are counted", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	const plays = (n: number, back: number) =>
		JSON.stringify(
			Array.from({ length: n }, (_, i) => entry(NOW - back * HOUR - i * 240_000, `Song ${i % 40}`, "Band")),
		);
	await page.clock.setFixedTime(NOW);
	await importFile(page, "Streaming_History_Audio_2026_0.json", plays(300, 60));
	await page.locator(".connect-landed .btn").click();
	await openPage(page, "year");
	await expect(page.locator(".st-intro .st-lead")).toContainText("300 plays");
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { seen });
		new MutationObserver(() => {
			const story = document.querySelector('.story[aria-busy="true"]');
			if (story) seen.push(story.querySelector(".st-intro .st-lead")?.textContent ?? "");
		}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] });
	});
	await openPage(page, "sources");
	await page
		.locator("main input[type=file]")
		.first()
		.setInputFiles({
			name: "Streaming_History_Audio_2026_1.json",
			mimeType: "application/json",
			buffer: Buffer.from(plays(200, 30)),
		});
	await expect(page.locator("#main")).toContainText("200 plays");
	await openPage(page, "year");
	await expect(page.locator(".st-intro .st-lead")).toContainText("500 plays");
	const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
	expect(seen.some((s) => s.includes("300 plays"))).toBe(true);
});
