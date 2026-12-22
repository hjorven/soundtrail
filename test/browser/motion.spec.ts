/** Motion (docs/README.md#motion): with it off nothing moves, with it on nothing gets in the way. */
import type { Page } from "@playwright/test";
import { DESKTOP, expect, openPage, PAGES, PHONE, settled, test } from "./app";

/** Notes every animation and transition from the first moment on, by page. */
function watch() {
	const seen = new Set<string>();
	(window as unknown as { seen: Set<string> }).seen = seen;
	// The two exceptions in docs/README.md: colours of controls, and the trail of the connect screen.
	const colour = /color|^fill$|^stroke$|^opacity$|^text-decoration/;
	const look = () => {
		for (const a of document.getAnimations()) {
			const { target, pseudoElement } = a.effect as KeyframeEffect;
			if (target?.closest(".boot, .connect-art")) continue;
			const transition = a instanceof CSSTransition ? a.transitionProperty : "";
			if (colour.test(transition)) continue;
			const what = transition || (a instanceof CSSAnimation ? a.animationName : "element.animate()");
			seen.add(`${location.hash.split("?")[0]} ${what} on ${target?.getAttribute("class")}${pseudoElement ?? ""}`);
		}
		requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}

const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

/** Down the page and up again: many pieces only start once they are in view. */
async function scrollThrough(page: Page): Promise<void> {
	await page.evaluate(async () => {
		const main = document.getElementById("main");
		if (!main) return;
		const inner = main.scrollHeight > main.clientHeight + 1 && getComputedStyle(main).overflowY !== "visible";
		const box = inner ? main : document.documentElement;
		for (let y = 0; y < box.scrollHeight; y += innerHeight * 0.7) {
			box.scrollTo(0, y);
			await new Promise((done) => setTimeout(done, 50));
		}
		box.scrollTo(0, 0);
		await new Promise((done) => setTimeout(done, 50));
	});
}

/** Whether two pictures, a quarter of a second apart, differ by more than a shade (the scrollbar flickers). */
async function changes(page: Page): Promise<boolean> {
	const take = async () => (await page.screenshot({ animations: "allow", caret: "hide" })).toString("base64");
	const first = await take();
	await page.waitForTimeout(250);
	const second = await take();
	return page.evaluate(
		async (pictures) => {
			const [a, b] = await Promise.all(
				pictures.map(async (picture) => {
					const bytes = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0));
					const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
					const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
					ctx?.drawImage(image, 0, 0);
					return ctx?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray();
				}),
			);
			return a.length === 0 || a.length !== b.length || a.some((v, i) => i % 4 !== 3 && Math.abs(v - b[i]) > 16);
		},
		[first, second],
	);
}

const OFF = {
	"the switch in Settings": { motion: "off" },
	"the system's reduced motion": { reducedMotion: "reduce" },
} as const;

for (const [by, off] of Object.entries(OFF))
	for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
		test(`off by ${by}: every page stands still, ${name}`, async ({ open }) => {
			const { page, go } = await open({ ...off, size, before: watch });
			const moved: string[] = [];
			for (const p of PAGES.sample) {
				await go(p);
				await scrollThrough(page);
				// What scripts draw (ink, orbit, rolling numbers) shows no animation, but two pictures differ.
				if (await changes(page)) moved.push(`${p || "home"}: the picture changes`);
			}
			expect([...moved, ...(await seen(page))]).toEqual([]);
		});

test("on: the pages do move, so the tests above can see it", async ({ open }) => {
	const { page, go } = await open({ before: watch });
	for (const p of ["tracks", "times", "genres"]) {
		await go(p);
		await scrollThrough(page);
	}
	const all = await seen(page);
	for (const p of ["tracks", "times"]) expect(all.filter((s) => s.startsWith(`#/${p}`)).length).toBeGreaterThan(0);
	// The other way of looking: the ink of the genres swims in, drawn by a script.
	await openPage(page, "");
	await page.evaluate(() => {
		location.hash = "#/genres";
	});
	await page.locator(".ink, .genres, h1").first().waitFor();
	expect(await changes(page)).toBe(true);
});

test("on: every entrance comes to an end", async ({ open }) => {
	const { page, go } = await open();
	const running: string[] = [];
	for (const p of PAGES.sample) {
		await go(p);
		await page.waitForTimeout(3500);
		running.push(
			...(await page.evaluate(
				(p) =>
					document
						.getAnimations()
						.filter((a) => a.playState === "running")
						.map((a) => `${p || "home"}: ${(a.effect as KeyframeEffect).target?.getAttribute("class")}`),
				p,
			)),
		);
	}
	expect(running).toEqual([]);
});

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
	test(`the time ruler stands still while the page around it changes, ${name}`, async ({ open }) => {
		const { page, go } = await open({ size });
		/** What moves or fades in right after a page change: the parts of the page, by class. */
		const moving = (to: string) =>
			page.evaluate(
				(to) =>
					new Promise<string[]>((done) => {
						const main = document.getElementById("main");
						const look = () => {
							const parts = [...(main?.children ?? [])].filter((el) => el.getAnimations().length > 0);
							if (parts.length) done(parts.map((el) => el.className));
							else requestAnimationFrame(look);
						};
						location.hash = to;
						requestAnimationFrame(look);
					}),
				to,
			);
		await go("tracks");
		expect(await moving("#/albums")).not.toContain("ruler");
		await settled(page);
		// Settings have no ruler: coming from there it is new, and rises in with the rest.
		await go("settings");
		expect(await moving("#/tracks")).toContain("ruler");
	});

/** Presses the middle of an element with the real mouse, wherever it is by now. Playwright's click() would wait until it stands still. */
async function press(page: Page, selector: string): Promise<void> {
	const box = await page.locator(selector).boundingBox();
	if (!box) throw new Error(`${selector} is not on screen`);
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const [name, size, nav] of [
	["desktop", DESKTOP, (p: string) => `.sidebar .nav-item[data-page="${p}"]`],
	["phone", PHONE, (p: string) => `.bottom-nav a[href^="#/${p}"]`],
] as const)
	for (const wait of [30, 100, 200])
		test(`a click ${wait} ms after a page change counts, ${name}`, async ({ open }) => {
			const { page } = await open({ size });
			for (let i = 0; i < 4; i++) {
				await openPage(page, "");
				await press(page, nav("tracks"));
				await page.waitForTimeout(wait);
				await press(page, nav("artists"));
				await expect(page, `round ${i + 1}`).toHaveURL(/#\/artists/, { timeout: 1000 });
				await settled(page);
				await page.evaluate(() => document.querySelector(".card-link")?.scrollIntoView({ block: "center" }));
				// And on the page itself, while its picture is still flying.
				await press(page, ".card-link >> nth=0");
				await expect(page).toHaveURL(/#\/artist\?/, { timeout: 1000 });
				await page.waitForTimeout(wait);
				await press(page, nav("tracks"));
				await expect(page, `round ${i + 1}, from an artist`).toHaveURL(/#\/tracks/, { timeout: 1000 });
			}
		});
