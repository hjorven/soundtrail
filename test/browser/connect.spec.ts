/** Connecting an account and what an import leaves behind: every sentence fits what happened. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { expect, importFile, openPage, settled, test } from "./app";

const at = (y: number, i: number) => new Date(y, 5, 1, 12).getTime() + i * 3_600_000;
const plays = (n: number, year = 2024, extra: object = {}) =>
	JSON.stringify(Array.from({ length: n }, (_, i) => entry(at(year, i), `Song ${year}-${i}`, "Ann", 200_000, extra)));
const NAME = "Streaming_History_Audio_2024_0.json";
const CORS = { "access-control-allow-origin": "*" };

async function drop(page: Page, text: string): Promise<void> {
	await page.evaluate(
		([name, text]) => {
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([text], name));
			for (const type of ["dragenter", "dragover", "drop"])
				document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
		},
		[NAME, text],
	);
}

for (const reducedMotion of ["no-preference", "reduce"] as const)
	test(`connecting ends with the name, not with an empty form (${reducedMotion})`, async ({ open }) => {
		const { page } = await open({ with: "nothing", reducedMotion });
		await page.getByLabel("ListenBrainz username").fill("mo-b");
		// What the form shows, frame by frame, until the stats take its place.
		await page.evaluate(() => {
			const seen: string[] = [];
			(window as unknown as { seen: string[] }).seen = seen;
			const look = () => {
				const form = document.querySelector("form.connect-fields");
				if (!form) return;
				const said = document.querySelector(".connect-form > p[role=status]")?.textContent;
				const button = form.querySelector("button")?.textContent;
				const now = `${form.querySelector("input")?.value}|${button}|${said}`;
				if (seen.at(-1) !== now) seen.push(now);
				requestAnimationFrame(look);
			};
			look();
		});
		await page.getByRole("button", { name: "Connect ListenBrainz" }).click();
		await expect(page.locator(".connect")).toHaveCount(0);
		const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
		expect(seen.at(-1)).toBe("mo-b|Connected|Connected as mo-b.");
		expect(seen.filter((s) => s.startsWith("|"))).toEqual([]);
	});

test("a history of private sessions only, left out: Sources opens and says why", async ({ open }) => {
	const { page } = await open({
		with: "nothing",
		localStorage: { "listening-stats:v3:count-private": "false" },
	});
	await importFile(page, NAME, plays(30, 2024, { incognito_mode: true }));
	const said = "30 of the new plays are from private sessions and don't count.";
	await expect(page.locator(".connect-landed")).toContainText(said);
	await page.locator(".connect-landed .btn").click();
	await openPage(page, "sources?add=import");
	await expect(page.locator(".import-landing")).toContainText(said);
	await expect(page.locator(".import-years-trail")).toHaveCount(0);
	// Counted again, the sentence would be wrong.
	await openPage(page, "settings");
	await page.getByRole("switch", { name: "Count private sessions" }).click();
	await openPage(page, "sources?add=import");
	await expect(page.locator(".import-years-trail")).toBeVisible();
	await expect(page.locator(".import-landing")).not.toContainText("don't count");
});

test("a second file with the same numbers brings its own first day", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await importFile(page, NAME, plays(12));
	const facts = page.locator(".connect-landed-facts");
	await expect(facts).toContainText("since June 1, 2024");
	await expect(facts).toContainText("12 songs");
	await drop(page, plays(12, 2022));
	await expect(facts).toContainText("24 songs");
	await expect(facts).toContainText("since June 1, 2022");
});

test("stopping a second file leaves the focus on the way to the stats", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await importFile(page, NAME, plays(12));
	await expect(page.locator(".connect-landed-facts")).toContainText("12 songs");
	await drop(page, plays(60_000, 2010));
	await page.locator(".import-progress button").focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".import-progress")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Go to your stats" })).toBeFocused();
});

test("an account check outlives an import that failed before it", async ({ open }) => {
	const { page, context } = await open({ with: "nothing" });
	let answer = () => {};
	const asked = new Promise<void>((done) => {
		answer = done;
	});
	await context.route(/api\.listenbrainz\.org/, async (route) => {
		await asked;
		await route.fulfill({ status: 404, headers: CORS, body: "{}" });
	});
	await importFile(page, NAME, "not a history");
	await expect(page.locator(".connect-outcome .is-error")).toBeVisible();
	await page.locator("input[value=listenbrainz]").click();
	const name = page.getByLabel("ListenBrainz username");
	await name.fill("someone");
	await page.getByRole("button", { name: "Connect ListenBrainz" }).click();
	await openPage(page, "settings");
	await openPage(page, "");
	await expect(name).toHaveValue("someone");
	await expect(name).toBeDisabled();
	await openPage(page, "settings");
	answer();
	await page.waitForTimeout(500);
	await openPage(page, "");
	await expect(name).toHaveAttribute("aria-invalid", "true");
});

test("an old error is gone once an account was connected elsewhere", async ({ open }) => {
	const { page, context } = await open({ with: "nothing" });
	let missing = true;
	await context.route(/api\.listenbrainz\.org/, (route) =>
		missing ? route.fulfill({ status: 404, headers: CORS, body: "{}" }) : route.fallback(),
	);
	const name = page.getByLabel("ListenBrainz username");
	await name.fill("wrong");
	await page.getByRole("button", { name: "Connect ListenBrainz" }).click();
	await expect(name).toHaveAttribute("aria-invalid", "true");
	missing = false;
	await openPage(page, "sources?add=listenbrainz");
	await name.fill("mo-b");
	await name.press("Enter");
	await page.getByRole("button", { name: "Disconnect", exact: true }).click();
	await page.locator(".confirm .btn-danger").click();
	await expect(page.locator("#main")).toContainText("ListenBrainz is disconnected.");
	await openPage(page, "");
	await expect(page.locator(".connect")).toBeVisible();
	await expect(name).toHaveValue("");
	await expect(name).not.toHaveAttribute("aria-invalid", "true");
});

test("the start page and Sources name a threshold only when the plays were counted by it", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	const row = (i: number, seconds: number, type: string) => {
		const start = Date.now() - (i + 1) * 3_600_000;
		const names = { trackName: `Song ${i}`, artistName: "Ann", albumName: "Album" };
		return { ...names, durationMs: 200_000, playedMs: seconds * 1000, startedAt: start, type };
	};
	const events = Array.from({ length: 20 }, (_, i) => row(i, i < 8 ? 180 : 10, "play"));
	events.push(row(30, 3, "skip"));
	const settings = { "listening-stats:playThreshold": "5000" };
	await importFile(page, "desktop.json", JSON.stringify({ format: "listening-stats", version: 3, events, settings }));
	await expect(page.locator(".connect-landed")).toContainText("1 skip not counted");
	await page.locator(".connect-landed").getByRole("button", { name: "Keep mine" }).click();
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	const tile = page.locator("#main .stat").filter({ hasText: /^Plays/ });
	await expect(tile).toContainText("20");
	await expect(page.locator("#main")).not.toContainText(/(under|each) 30 s/);
	await openPage(page, "sources");
	await expect(page.locator("#main")).toContainText("Plus 1 skip, which doesn't count as a play.");
	await expect(page.locator("#main")).not.toContainText(/(under|each) 30 s/);
});
