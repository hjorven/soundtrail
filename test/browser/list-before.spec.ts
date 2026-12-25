/** Lists against the period before, from a service that takes its time: what stands there until the answer is in. */
import { type App, expect, importFile, settled, test } from "./app";

const DAY = 86_400_000;
type Rows = { from: number; count?: number; plays?: number; wait?: Promise<void> };

/** stats.fm with 60 songs and artists per period, "No 0" to "No 59"; `list` says which ones and how fast. */
async function statsFm(app: App, list: (days: { ago: number; long: number }) => Rows): Promise<void> {
	const { page, context } = app;
	await context.route("https://api.stats.fm/**", async (route) => {
		const { pathname, searchParams } = new URL(route.request().url());
		let json: unknown = { items: [] };
		const kind = /\/top\/(track|artist)s$/.exec(pathname)?.[1];
		if (kind) {
			const [after, before] = ["after", "before"].map((k) => Number(searchParams.get(k)));
			const {
				from,
				count = 60,
				plays = 300,
				wait,
			} = list({
				ago: (Date.now() - before) / DAY,
				long: (before - after) / DAY,
			});
			await wait;
			const items = Array.from({ length: count }, (_, i) => ({
				position: i + 1,
				streams: plays - i,
				playedMs: (plays - i) * 200_000,
				[kind]: {
					id: from + i,
					name: `No ${from + i}`,
					image: null,
					genres: [],
					artists: [{ id: 1, name: "Band" }],
					albums: [],
					externalIds: { spotify: [`0123456789abcdefg${10_000 + from + i}`] },
				},
			}));
			json = { items };
		} else if (/\/users\/[^/]+$/.test(pathname)) json = { item: { id: "1", customId: "tester", isPlus: true } };
		await route.fulfill({ json, headers: { "access-control-allow-origin": "*" } }).catch(() => {});
	});
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "tester", isPlus: true }));
		localStorage.setItem("listening-stats:active-provider", "statsfm");
	});
	await page.reload();
}

/** An answer that comes when the test says so. */
function later(): { answer: Promise<void>; send: () => void } {
	let send = () => {};
	const answer = new Promise<void>((done) => {
		send = done;
	});
	return { answer, send };
}

/** Last month, which late in a month ended about as long ago as the four weeks before the last four. */
function isLastMonth({ ago, long }: { ago: number; long: number }): boolean {
	const now = new Date();
	const sinceThen = (now.getTime() - new Date(now.getFullYear(), now.getMonth(), 1).getTime()) / DAY;
	return long < 100 && (ago < 24 || (long > 28.5 && Math.abs(ago - sinceThen) < 0.5));
}

/** Changes the period without waiting for the answers. */
const period = (app: App, address: string) =>
	app.page.evaluate((hash) => {
		location.hash = hash;
	}, `#/${address}`);

for (const what of ["tracks", "artists"])
	test(`${what}: from all time to last month there is no mark until the month before is in`, async ({ open }) => {
		const app = await open({ with: "export" });
		const { page } = app;
		const october = later();
		await statsFm(app, (days) => {
			if (days.long > 100 || isLastMonth(days)) return { from: 0 };
			// The four weeks before the last four: half of the songs weren't there.
			if (days.ago < 29.5 && days.long < 28.5) return { from: 30 };
			// The month before last month is the same list, so no mark would be right.
			return { from: 0, wait: october.answer };
		});
		const marks = page.locator("#main .move");
		await app.go(`${what}?period=last-4-weeks`);
		await expect(marks.first()).toBeVisible();
		await app.go(`${what}?period=all-time`);
		await expect(marks).toHaveCount(0);
		await period(app, `${what}?period=last-month`);
		await expect(page.locator(".page-title .kicker")).toContainText("Last month");
		await expect(page.locator(".list-filter label", { hasText: "(" })).toHaveCount(0);
		// Long enough for every frame in between.
		const seen = await page.evaluate(async () => {
			let most = 0;
			for (const end = performance.now() + 700; performance.now() < end; ) {
				await new Promise(requestAnimationFrame);
				most = Math.max(most, document.querySelectorAll("#main .move").length);
			}
			return most;
		});
		expect(seen).toBe(0);
		october.send();
		await settled(page);
		if (what === "tracks") await expect(page.getByRole("radio", { name: "New (0)" })).toBeVisible();
		await expect(marks).toHaveCount(0);
	});

test("a filtered list of the period before is pale and says so until the marks are in", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const slow = later();
	await statsFm(app, (days) => {
		if (days.long > 100) return days.ago < 1 ? { from: 10, plays: 900 } : { from: 0, plays: 900 };
		return isLastMonth(days) ? { from: 10, plays: 90 } : { from: 0, plays: 90, wait: slow.answer };
	});
	await app.go("tracks?period=last-6-months&show=up");
	const list = page.locator(".loaded:has(> .rank-list)");
	const first = page.locator(".rank-list li.row .is-measure").first();
	await expect(first).toContainText("900");
	await expect(list).not.toHaveClass(/is-old/);
	await expect(list).toHaveAttribute("aria-busy", "false");
	await period(app, "tracks?period=last-month&show=up");
	await expect(list).toHaveClass(/is-old/);
	await expect(list).toHaveAttribute("aria-busy", "true");
	await expect(page.locator(".update-note").first()).toContainText("Still showing: Last 6 months");
	await expect(first).toContainText("900");
	slow.send();
	await expect(first).toContainText("90 ");
	await expect(list).not.toHaveClass(/is-old/);
	await expect(list).toHaveAttribute("aria-busy", "false");
});

test("the orbit is as pale as the list while another period loads", async ({ open }) => {
	const app = await open({ with: "export" });
	const { page } = app;
	const slow = later();
	await statsFm(app, ({ ago }) => (ago < 1 ? { from: 0 } : { from: 5, wait: slow.answer }));
	await app.go("artists?period=all-time");
	const old = page.locator(".loaded.is-old");
	await expect(page.locator(".loaded .orbit-panel")).toBeVisible();
	await expect(old).toHaveCount(0);
	await period(app, "artists?period=last-month");
	await expect(old).toHaveCount(2);
	await expect(page.locator(".is-old .orbit-panel")).toHaveCSS("opacity", "1");
	await expect(page.locator(".is-old:has(.orbit-panel)")).toHaveCSS("opacity", "0.4");
	slow.send();
	await expect(old).toHaveCount(0);
	await expect(page.locator(".orbit-node").first()).toHaveAttribute("aria-label", /No 5/);
});

test("songs with as many plays share the first place without Mint, and one play is read as one", async ({ open }) => {
	const now = Date.now();
	const plays = (song: string, count: number, at: number) =>
		Array.from({ length: count }, (_, i) => ({
			ts: new Date(now - at * DAY - i * 600_000).toISOString().replace(/\.\d+Z$/, "Z"),
			ms_played: 200_000,
			master_metadata_track_name: song,
			master_metadata_album_artist_name: "Edda",
			master_metadata_album_album_name: "Eins",
			spotify_track_uri: `spotify:track:${song.padEnd(22, "0")}`,
			reason_end: "trackdone",
			skipped: false,
			incognito_mode: false,
		}));
	const { page, go } = await open({ with: "nothing" });
	const name = "Streaming_History_Audio_2026.json";
	await importFile(
		page,
		name,
		JSON.stringify([...plays("Ast", 6, 2), ...plays("Birke", 6, 3), ...plays("Celle", 1, 4)]),
	);
	await page.locator(".connect-landed .btn").click();
	await go("tracks?period=all-time");
	await expect(page.locator(".rank-list li.row")).toHaveCount(3);
	await expect(page.locator(".row-bar.is-top")).toHaveCount(0);
	await expect(page.locator(".rank-list .is-measure").last()).toHaveText("1 play");
	await expect(page.locator(".rank-list li.row .is-measure").first()).toHaveText("6 plays");
});
