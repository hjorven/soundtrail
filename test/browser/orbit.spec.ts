/** The orbit on Artists: what it says fits the list below, and Back finds it as it was left. */
import type { Page } from "@playwright/test";
import { DESKTOP, expect, PHONE, settled, test } from "./app";

const picked = (page: Page) => page.locator(".orbit-ring.is-picked");
const aside = (page: Page) => page.locator(".orbit-panel .panel-aside");
/** Where each artist stands on the stage. */
const places = (page: Page) =>
	page.locator(".orbit-node").evaluateAll((all) => all.map((n) => n.getAttribute("transform")));

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
	test(`Back from an artist opened with Enter finds the pick, the turn and the focus (${name})`, async ({ open }) => {
		const { page, go } = await open({ with: "export", motion: "off", size });
		await go("artists");
		await page.locator(".orbit-node").first().focus();
		await page.keyboard.press("ArrowRight");
		await page.keyboard.press("ArrowRight");
		const third = page.locator(".orbit-node").nth(2);
		await expect(third).toBeFocused();
		const [label, text, before] = [
			await third.getAttribute("aria-label"),
			await aside(page).innerText(),
			await places(page),
		];
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/#\/artist\?name=/);
		await settled(page);
		await page.goBack();
		await expect(third).toBeFocused();
		await expect(third).toHaveAttribute("aria-label", label ?? "");
		await expect(picked(page)).toHaveCount(1);
		expect(await aside(page).innerText()).toBe(text);
		expect(await places(page)).toEqual(before);
	});

test("Back from an artist opened with the link finds that link, and a card finds its card", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("artists");
	await page.locator(".orbit-node").nth(3).focus();
	await aside(page).locator("a").click();
	await expect(page).toHaveURL(/#\/artist\?name=/);
	await settled(page);
	await page.goBack();
	await expect(aside(page).locator("a")).toBeFocused();
	// The same artist's card has the same address.
	const card = page.locator(".grid .card-link").nth(3);
	await card.click();
	await expect(page).toHaveURL(/#\/artist\?name=/);
	await settled(page);
	await page.goBack();
	await expect(card).toBeFocused();
	await expect(picked(page)).toHaveCount(1);
});

test("a new visit starts without a pick", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("artists");
	await page.locator(".orbit-node").nth(1).focus();
	await expect(picked(page)).toHaveCount(1);
	await go("albums");
	await go("artists");
	await expect(page.locator(".orbit-node")).toHaveCount(10);
	await expect(picked(page)).toHaveCount(0);
});

test("from plays to time: rank and value belong together in every frame", async ({ open }) => {
	const { page, context } = await open({ with: "export" });
	let wait = 0;
	const COUNT = 30;
	await context.route("https://api.stats.fm/**", async (route) => {
		const { pathname, search } = new URL(route.request().url());
		let json: unknown = { items: [] };
		if (pathname.endsWith("/top/artists")) {
			const byTime = /TIME|playedMs/i.test(search);
			const items = Array.from({ length: COUNT }, (_, id) => ({
				streams: 200 - id * 5,
				playedMs: (COUNT - ((id * 13) % COUNT)) * 6_000_000,
				artist: { id, name: `Artist ${id}`, image: null, genres: ["pop"], externalIds: {} },
			})).sort((a, b) => (byTime ? b.playedMs - a.playedMs : b.streams - a.streams));
			json = { items: items.map((item, i) => ({ ...item, position: i + 1 })) };
			await new Promise((done) => setTimeout(done, wait));
		} else if (/\/users\/[^/]+$/.test(pathname)) json = { item: { id: "1", customId: "tester", isPlus: true } };
		await route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
	});
	await page.evaluate(() => {
		localStorage.setItem("listening-stats:statsfm", JSON.stringify({ username: "tester", isPlus: true }));
		localStorage.setItem("listening-stats:active-provider", "statsfm");
		location.hash = "#/artists";
	});
	await page.reload();
	await expect(page.locator(".orbit-node")).toHaveCount(10);
	await page.locator(".orbit-node").nth(2).focus();
	wait = 600;
	const seen = await page.evaluate(async () => {
		const frames = new Set<string>();
		const until = performance.now() + 2500;
		document.querySelector<HTMLInputElement>("input[value=minutes]")?.click();
		while (performance.now() < until) {
			await new Promise(requestAnimationFrame);
			const labels = [...document.querySelectorAll(".orbit-node")].map((n) => n.getAttribute("aria-label"));
			frames.add(labels.join(" | "));
		}
		return [...frames];
	});
	// Two states and nothing between them: the order by plays with plays, the order by time with time.
	expect(seen).toHaveLength(2);
	expect(seen[0]).toMatch(/^Number 1: Artist 0, 200 plays \| Number 2: Artist 1, 195 plays/);
	expect(seen[1]).toMatch(/^Number 1: Artist 0, 2 days 2 hr, 200 plays \| Number 2: Artist 7, 2 days, 165 plays/);
});

for (const colorScheme of ["light", "dark"] as const)
	test(`a contrast theme gives the orbit its own colours (${colorScheme})`, async ({ open }) => {
		const { page, go } = await open({ with: "export" });
		await page.emulateMedia({ forcedColors: "active", colorScheme });
		await go("artists");
		await page.locator(".orbit-node").nth(2).focus();
		const wrong = await page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement("i"));
			const system = (name: string) => {
				probe.style.cssText = `forced-color-adjust: none; color: ${name}`;
				return getComputedStyle(probe).color;
			};
			const want: [string, "fill" | "stroke", string][] = [
				[".orbit-label", "fill", "CanvasText"],
				[".orbit-you", "fill", "Highlight"],
				[".orbit-hole", "fill", "Canvas"],
				[".orbit-path:not(.is-picked)", "stroke", "CanvasText"],
				[".orbit-path.is-picked", "stroke", "Highlight"],
				[".orbit-ring.is-picked", "stroke", "Highlight"],
				[".orbit-disc", "stroke", "CanvasText"],
			];
			return want.flatMap(([el, prop, name]) => {
				const node = document.querySelector(el);
				const is = node ? getComputedStyle(node)[prop] : "missing";
				return is === system(name) ? [] : [`${el} ${prop}: ${is}, not ${name}`];
			});
		});
		expect(wrong).toEqual([]);
	});
