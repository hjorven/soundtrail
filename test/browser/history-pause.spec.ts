/**
 * What stands between two plays of the history: a silence where the source knows when a play ended, otherwise
 * only how far apart the two began.
 */
import { entry } from "../helpers";
import { expect, importFile, openPage, test } from "./app";

const MIN = 60_000;
const NOON = new Date("2026-12-23T12:00:00+01:00").getTime();
const gaps = "#main .ht-gap";
const dots = "#main .ht-line.is-up.is-dots";

test("an export: mixes without a break are one line, and a pause begins where the song ended", async ({ open }) => {
	const { page } = await open({ with: "nothing", motion: "off" });
	await page.clock.install({ time: NOON });
	await page.reload();
	const played: [start: number, length: number][] = [
		[-400, 62],
		[-338, 74],
		[-264, 58],
		[-161, 3],
	];
	const rows = played.map(([start, length], i) => entry(NOON + start * MIN, `Mix ${i}`, "A", length * MIN));
	await importFile(page, "Streaming_History_Audio_2026_0.json", JSON.stringify(rows));
	await page.locator(".connect-landed .btn").click();
	await openPage(page, "history");
	await expect(page.locator("#main .row.is-recent")).toHaveCount(4);
	await expect(page.locator(gaps)).toHaveText(["45 min in between"]);
	await expect(page.locator(dots)).toHaveCount(1);
});

for (const [locale, says] of [
	["en-US", "1 hr 14 min earlier"],
	["de-DE", "1 Std. 14 Min. früher"],
] as const)
	test(`an account that only knows when a play began names no pause, ${locale}`, async ({ open }) => {
		const { page, context } = await open({
			with: "nothing",
			motion: "off",
			locale,
			localStorage: {
				"listening-stats:lastfm-provider": JSON.stringify({ username: "mo", apiKey: "a".repeat(32) }),
				"listening-stats:active-provider": "lastfm",
			},
		});
		const track = [10, 84].map((ago) => ({
			name: `Mix ${ago}`,
			artist: { "#text": "A" },
			date: { uts: `${(NOON - ago * MIN) / 1000}` },
		}));
		await context.route(/ws\.audioscrobbler\.com/, (route) =>
			route.fulfill({
				headers: { "access-control-allow-origin": "*" },
				json: { recenttracks: { track, "@attr": { total: "2", totalPages: "1" } } },
			}),
		);
		await page.clock.install({ time: NOON });
		await page.reload();
		await openPage(page, "history");
		await expect(page.locator(gaps)).toHaveText([says]);
	});
