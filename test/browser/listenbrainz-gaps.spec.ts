/**
 * More than 10,000 plays on ListenBrainz, and its statistics don't fit the plays there are: imported ones are
 * missing, or deleted ones still count. Every page with such numbers has to say so, and a compare link too.
 */
import type { BrowserContext, Page, Route } from "@playwright/test";
import { expect, openPage, settled, test } from "./app";

const NOW = Date.UTC(2026, 11, 23, 11);
/** Counted up to midnight UTC. */
const COUNTED = Date.UTC(2026, 11, 23) / 1000;
const headers = { "access-control-allow-origin": "*" };
const connected = {
	"listening-stats:listenbrainz": JSON.stringify({ username: "tester" }),
	"listening-stats:active-provider": "listenbrainz",
};

interface Account {
	/** Plays there are: this year's and older ones. */
	year: number;
	older: number;
	/** Plays of the statistics: too few after an import, too many after a deletion. */
	off: number;
	/** The older ones are those that are off. */
	inOlder?: boolean;
	fails?: (what: string) => boolean;
	/** Every request, with its range. */
	asked?: string[];
}

/** One play every half hour back from now for the last four weeks; the rest is only a number. */
function listenBrainz({ year, older, off, inOlder, fails, asked }: Account) {
	const recent = Array.from({ length: 28 * 48 }, (_, i) => NOW / 1000 - 60 - i * 1800);
	const today = recent.filter((s) => s >= COUNTED).length;
	const all = year <= 10_000 ? Array.from({ length: year }, (_, i) => NOW / 1000 - 60 - i * 1800) : recent;
	return (route: Route) => {
		const url = new URL(route.request().url());
		const q = url.searchParams;
		const what = url.pathname.split("/").pop() ?? "";
		asked?.push(`${what} ${q.get("range") ?? ""}`.trim());
		if (fails?.(what)) return route.fulfill({ status: 502, headers });
		const range = q.get("range");
		const forever = range === "all_time";
		const ofYear = year - today + (inOlder ? 0 : off);
		const n = ofYear + (forever ? older + (inOlder ? off : 0) : 0);
		const base = {
			from_ts: Date.UTC(forever ? 2002 : 2026, 0, 1) / 1000,
			to_ts: forever ? COUNTED : Date.UTC(2027, 0, 1) / 1000,
			last_updated: COUNTED + 3600,
		};
		const answers: Record<string, unknown> = {
			"listen-count": { count: year + older },
			listens: {
				oldest_listen_ts: Date.UTC(2024, 0, 5) / 1000,
				listens: all
					.filter((s) => s < Number(q.get("max_ts") ?? Number.POSITIVE_INFINITY))
					.slice(0, Number(q.get("count") ?? 25))
					.map((s) => ({
						listened_at: s,
						track_metadata: { track_name: "Song", artist_name: "Band", release_name: "Album" },
					})),
			},
		};
		if (forever || range === "this_year")
			Object.assign(answers, {
				artists: { ...base, artists: [{ artist_name: "Band", listen_count: n }], total_artist_count: 1 },
				recordings: {
					...base,
					recordings: [{ track_name: "Song", artist_name: "Band", listen_count: n }],
					total_recording_count: 1,
				},
				"release-groups": {
					...base,
					release_groups: [{ release_group_name: "Album", artist_name: "Band", listen_count: n }],
				},
				"daily-activity": { ...base, daily_activity: { Monday: [{ hour: 12, listen_count: n }] } },
				"listening-activity": {
					...base,
					listening_activity: forever
						? [
								{ from_ts: Date.UTC(2024, 0, 1) / 1000, listen_count: n - ofYear },
								{ from_ts: Date.UTC(2026, 0, 1) / 1000, listen_count: ofYear },
							]
						: Array.from({ length: 12 }, (_, m) => ({
								from_ts: Date.UTC(2026, m, 1) / 1000,
								listen_count: m ? Math.floor(n / 12) : n - 11 * Math.floor(n / 12),
							})),
				},
			});
		const payload = answers[what];
		return payload ? route.fulfill({ headers, json: { payload } }) : route.fulfill({ status: 204, headers });
	};
}

const IMPORT = { year: 13_000, older: 7000, off: -600 };
const DELETION = { year: 13_000, older: 7000, off: 400 };

async function start(app: { page: Page; context: BrowserContext }, account: Account): Promise<void> {
	await app.context.route(/api\.listenbrainz\.org/, listenBrainz(account));
	await app.page.clock.install({ time: NOW });
	await app.page.reload();
}
const noteOf = (page: Page) => page.locator("#main p.status-line");

const DETAILS = ["artist?name=Band", "track?name=Song&artist=Band", "album?name=Album&artist=Band"];
const LISTS = ["", "tracks", "artists", "albums", "times", "share", "compare", "year"];
const NONE = ["history", "genres", "datatrail", "sources", "settings"];
const withPeriod = (name: string, period: string) => `${name}${name.includes("?") ? "&" : "?"}period=${period}`;

for (const [name, account, says] of [
	// 600 less than there are; up to three days of 48 plays can be newer than the statistics.
	["an import", IMPORT, /At least \d{3} of your plays aren't in there yet\./],
	["a deletion", DELETION, /At least 400 deleted plays are still in there\./],
] as const)
	test(`after ${name} every page with ListenBrainz's own numbers says so, also after a reload`, async ({ open }) => {
		const app = await open({ with: "nothing", motion: "off", localStorage: connected });
		const { page } = app;
		await start(app, account);
		const note = noteOf(page);
		for (const period of ["this-year", "all-time"])
			for (const name of [...LISTS, ...DETAILS]) {
				await openPage(page, withPeriod(name, period));
				await expect(note, `${name}, ${period}`).toHaveCount(1);
				await expect(note, `${name}, ${period}`).toContainText(says);
				await expect(note).toContainText("Imports and deletions from the last two weeks may not be counted yet.");
			}
		for (const name of DETAILS) {
			await openPage(page, withPeriod(name, "all-time"));
			await page.reload();
			await settled(page);
			await expect(note, `${name}, reloaded`).toContainText(says);
		}
		for (const name of NONE) {
			await openPage(page, name);
			await expect(note, name).toHaveCount(0);
		}
		// Counted from the plays themselves.
		await openPage(page, "artists?period=last-4-weeks");
		await expect(note).toHaveCount(0);
	});

test("8,000 plays and 4,000 deleted ones: this year and all time are counted right, without a note", async ({
	open,
}) => {
	const app = await open({ with: "nothing", motion: "off", localStorage: connected });
	await start(app, { year: 8000, older: 0, off: 4000 });
	for (const period of ["this-year", "all-time"]) {
		await openPage(app.page, `artists?period=${period}`);
		await expect(app.page.locator("#main")).toContainText(/8,000/);
		await expect(noteOf(app.page)).toHaveCount(0);
	}
});

for (const what of ["artists", "recordings", "release-groups", "daily-activity"])
	test(`${what} fails: the lists that are there still say what is missing`, async ({ open }) => {
		const app = await open({ with: "nothing", motion: "off", localStorage: connected });
		await start(app, { ...IMPORT, fails: (w) => w === what });
		for (const name of ["artists", "tracks", "albums"].filter(
			(l) => l !== { artists: "artists", recordings: "tracks", "release-groups": "albums" }[what],
		)) {
			await openPage(app.page, `${name}?period=all-time`);
			await expect(app.page.locator("#main"), name).toContainText(/Band/);
			await expect(noteOf(app.page), name).toContainText(/of your plays aren't in there yet/);
		}
	});

test("you against you: the note is there once, whatever period is in the bar", async ({ open }) => {
	const app = await open({
		with: "nothing",
		motion: "off",
		localStorage: { ...connected, "soundtrail:compare-with": "me:today~all-time" },
	});
	const { page } = app;
	await start(app, IMPORT);
	const says = /At least \d{3} of your plays aren't in there yet/;
	const note = page.locator("#main p").filter({ hasText: says });
	await openPage(page, "compare?period=today");
	await expect(page.locator(".cmp-pct")).toBeVisible();
	await expect(note).toHaveCount(1);
	await expect(page.locator(".cmp-result .note").filter({ hasText: says })).toHaveCount(1);
	await openPage(page, "compare?period=this-year");
	await expect(page.locator(".cmp-pct")).toBeVisible();
	await expect(note).toHaveCount(1);
	await expect(noteOf(page)).toContainText(says);
});

for (const [name, account, says] of [
	["an import", IMPORT, /At least \d{3} of your plays aren't in there yet/],
	["a deletion", DELETION, /At least 400 deleted plays are still in there/],
] as const)
	test(`"To try" reads all time, so after ${name} it says what is wrong with that, in every period`, async ({
		open,
	}) => {
		const app = await open({ with: "nothing", motion: "off", localStorage: connected });
		const { page } = app;
		await start(app, account);
		const note = page.locator("#main p").filter({ hasText: says });
		const link = (artist: string) => {
			const taste = { v: 1, n: "Lena", p: "this-month", f: "2026-12-01", u: "2026-12-23" };
			return Buffer.from(
				JSON.stringify({
					...taste,
					a: [
						["Band", 300],
						[artist, 200],
					],
					g: [],
				}),
			).toString("base64url");
		};
		for (const period of ["this-month", "last-4-weeks", "this-year"]) {
			await openPage(page, `compare?period=${period}&t=${link("Newcomer")}`);
			await expect(page.locator(".cmp-result"), period).toContainText("Newcomer");
			await expect(note, period).toHaveCount(1);
		}
	});

for (const [locale, friend, copy, sample] of [
	[
		"en-US",
		/ListenBrainz wasn't done counting when this link was made: some of Lena's plays/,
		"Copy link",
		"Try it with sample data",
	],
	[
		"de-DE",
		/ListenBrainz war noch nicht fertig mit Zählen, als dieser Link entstand: Einige Plays von Lena/,
		"Link kopieren",
		"Mit Beispieldaten ausprobieren",
	],
] as const)
	test(`a link made while plays are missing says so to whoever opens it, ${locale}`, async ({ open }) => {
		const app = await open({ with: "nothing", motion: "off", locale, localStorage: connected });
		const { page } = app;
		await start(app, IMPORT);
		await openPage(page, "compare?period=all-time");
		await page.locator(".cmp-ways input[autocomplete=nickname]").fill("Lena");
		await page.evaluate(() => {
			navigator.clipboard.writeText = async (text) => {
				document.title = text;
			};
		});
		await page.getByRole("button", { name: copy }).click();
		await expect(page).toHaveTitle(/compare\?t=/);
		const code = (await page.title()).split("t=")[1];

		const other = await open({ with: "nothing", motion: "off", locale });
		await openPage(other.page, `compare?t=${code}`);
		await other.page.getByRole("button", { name: sample }).click();
		await expect(other.page.locator(".cmp-result")).toContainText(friend);
		// A link from before has nothing to say.
		const body = JSON.parse(Buffer.from(code, "base64url").toString());
		expect(body.i).toBe(1);
		const old = Buffer.from(JSON.stringify({ ...body, i: undefined })).toString("base64url");
		await openPage(other.page, `compare?t=${old}`);
		await expect(other.page.locator(".cmp-pct")).toBeVisible();
		await expect(other.page.locator(".cmp-result")).not.toContainText(friend);
	});

for (const closed of [false, true])
	test(`in December an unfinished year is no trouble of the last four weeks, notice ${closed ? "closed" : "open"}`, async ({
		open,
	}) => {
		const app = await open({
			with: "nothing",
			motion: "off",
			localStorage: { ...connected, ...(closed && { "soundtrail:year-dismissed": "2026" }) },
		});
		const { page } = app;
		const asked: string[] = [];
		await page.evaluate(() => {
			location.hash = "#/?period=last-4-weeks";
		});
		// Too much is missing for the year.
		await start(app, { year: 13_000, older: 27_000, off: -2500, asked });
		await openPage(page, "?period=last-4-weeks");
		await expect(page.locator("#main")).toContainText("Band");
		await expect(page.locator("section.status-line")).toHaveCount(0);
		await expect(page.locator("#main")).not.toContainText("still counting");
		// Nobody asks for the year once its notice is closed.
		expect(asked.some((w) => w.endsWith("this_year"))).toBe(!closed);
		await openPage(page, "?period=this-year");
		await expect(page.locator("section.status-line")).toContainText("still counting your plays for this period");
	});
