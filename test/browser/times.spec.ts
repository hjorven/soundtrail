/** Listening times: the time before at the push of a button, the dial in a tie, and when it sounds. */
import type { Page } from "@playwright/test";
import { entry } from "../helpers";
import { type App, expect, importFile, openPage, settled, test } from "./app";

/** On each of these days (counted back from today) one play at each of these hours. */
interface Habit {
	from: number;
	to: number;
	hours: number[];
}

const start = async (page: Page, habits: Habit[], period = "last-4-weeks") => {
	// By the clock of the browser, which is in another time zone than the test, and across the end of summer time.
	const times = await page.evaluate((all) => {
		const now = new Date();
		return all.flatMap(({ from, to, hours }) =>
			Array.from({ length: from - to + 1 }, (_, i) =>
				hours.map((h) =>
					new Date(now.getFullYear(), now.getMonth(), now.getDate() - from + i, h, (h % 1) * 60).getTime(),
				),
			).flat(),
		);
	}, habits);
	const rows = times.map((at, i) => entry(at, `Song ${i % 7}`, "Someone", 200_000));
	await importFile(page, "Streaming_History_Audio_2026_0.json", JSON.stringify(rows));
	await page.locator(".connect-landed .btn").click();
	await settled(page);
	await openPage(page, `times?period=${period}`);
};

const button = (page: Page) => page.getByRole("button", { name: "Show the time before" });
const middle = (page: Page) => page.locator(".hr-mid");
/** Evenings now; mornings with a few evenings in the 28 days before. */
const CHANGED = [
	{ from: 80, to: 29, hours: [8, 9, 8.2, 20] },
	{ from: 27, to: 1, hours: [20, 21, 20.2] },
];

test("holding shows the time before, letting go the chosen one", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await start(page, CHANGED);
	// 27 days with two plays from 8 to 9 pm and one an hour later.
	await expect(middle(page)).toContainText("54 plays");
	await expect(middle(page)).toContainText("67% of all plays");
	await expect(page.locator(".hr-mark, .hbar-mark")).toHaveCount(0);
	await button(page).hover();
	await page.mouse.down();
	await expect(middle(page)).toContainText("8 am");
	await expect(middle(page)).toContainText("50% of all plays");
	// The chosen time stays as marks: two hours, seven weekdays.
	await expect(page.locator(".hr-mark")).toHaveCount(2);
	await expect(page.locator(".hbar-mark")).toHaveCount(7);
	await page.waitForTimeout(350);
	// Also when the pointer has left the button.
	await page.mouse.move(5, 5);
	await page.mouse.up();
	await expect(middle(page)).toContainText("54 plays");
	await expect(page.locator(".hr-mark, .hbar-mark")).toHaveCount(0);
});

test("a tap, Enter and Escape switch, and another period starts with itself", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await start(page, CHANGED);
	const on = (is: boolean) => expect(button(page)).toHaveAttribute("aria-pressed", String(is));
	await button(page).click();
	await on(true);
	await button(page).click();
	await on(false);
	await page.keyboard.press("Enter");
	await on(true);
	await expect(middle(page)).toContainText("8 am");
	await page.keyboard.press("Escape");
	await on(false);
	await page.keyboard.press("Space");
	await on(true);
	await openPage(page, "times?period=today");
	await on(false);
});

test("a screen reader hears which days are on show, and the page says that today still runs", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await start(page, [...CHANGED, { from: 0, to: 0, hours: [0] }]);
	await expect(page.getByText("Average plays per day. Today is still running.")).toBeVisible();
	const said = page.locator("#announcer");
	await button(page).focus();
	await page.keyboard.press("Enter");
	await expect(said).toHaveText(/^Before: .+\d{4}\.$/);
	await page.keyboard.press("Enter");
	await expect(said).toHaveText("Last 4 weeks");
});

test("nothing below moves, and all of it is over within a second", async ({ open }) => {
	const { page, go } = await open({ size: { width: 390, height: 844 } });
	await go("times?period=last-4-weeks");
	await expect(page.locator(".hr-dial.fx-done")).toHaveCount(1);
	const place = () => page.locator(".two-col").evaluate((el) => [el.getBoundingClientRect().top, el.clientHeight]);
	const before = await place();
	await button(page).click();
	const longest = await page.evaluate(() =>
		Math.max(
			...document
				.getAnimations()
				.filter((a) => (a.effect as KeyframeEffect).target?.closest(".two-col"))
				.map((a) => Number(a.effect?.getComputedTiming().endTime)),
		),
	);
	expect(longest).toBeGreaterThan(0);
	expect(longest).toBeLessThan(1000);
	expect(await place()).toEqual(before);
});

test("no button where the data doesn't reach back, and none for all time", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await start(page, [{ from: 40, to: 1, hours: [8, 20] }]);
	await expect(middle(page)).toBeVisible();
	await page.waitForTimeout(500);
	await expect(button(page)).toHaveCount(0);
	await openPage(page, "times?period=all-time");
	await page.waitForTimeout(500);
	await expect(button(page)).toHaveCount(0);
});

test("a tie has no Mint on the dial until an hour is picked", async ({ open }) => {
	const { page } = await open({ with: "nothing" });
	await start(page, [{ from: 26, to: 1, hours: [11, 17] }]);
	const colours = () =>
		page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement("i"));
			probe.style.color = "var(--accent)";
			const mint = getComputedStyle(probe).color;
			probe.remove();
			const grip = document.querySelector(".hr-grip") as Element;
			const dot = document.querySelector(".hr-dot.is-on") as Element;
			return [getComputedStyle(grip, "::before").borderTopColor, getComputedStyle(dot).fill].map((c) => c === mint);
		});
	expect(await colours()).toEqual([false, false]);
	await page.locator(".hour-ring").focus();
	await page.keyboard.press("ArrowRight");
	expect(await colours()).toEqual([true, true]);
});

test.describe("with the sound on", () => {
	const listen = async (open: (o: object) => Promise<App>) => {
		const app = await open({
			localStorage: { "soundtrail:sound": "on" },
			before: () => {
				const w = window as unknown as { notes: number };
				w.notes = 0;
				const start = AudioBufferSourceNode.prototype.start;
				AudioBufferSourceNode.prototype.start = function (...a) {
					w.notes++;
					return start.apply(this, a);
				};
			},
		});
		const notes = () => app.page.evaluate(() => (window as unknown as { notes: number }).notes);
		return { ...app, notes };
	};
	/** The ring on the strongest hour, on the screen. */
	const grip = async (page: Page) => {
		await page.locator(".hour-ring").scrollIntoViewIfNeeded();
		const r = await page.locator(".hr-grip").boundingBox();
		if (!r) throw new Error("no ring");
		return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
	};

	test("the strongest hour sounds when it is the first one pointed at", async ({ open }) => {
		const { page, go, notes } = await listen(open);
		await go("times?period=last-4-weeks");
		await expect(page.locator(".hr-dial.fx-done")).toHaveCount(1);
		const to = await grip(page);
		await page.mouse.move(to.x + 200, to.y);
		const before = await notes();
		await page.mouse.move(to.x + 1, to.y);
		await page.mouse.move(to.x, to.y);
		// The note and the quiet fifth of the highest one, once.
		await expect.poll(notes).toBe(before + 2);
	});

	test("the dial is silent while it is drawn", async ({ open }) => {
		const { page, notes } = await listen(open);
		const before = await notes();
		await page.evaluate(() => {
			location.hash = "#/times?period=last-4-weeks";
		});
		await page.locator(".hr-dial.fx-in").waitFor();
		const box = await page.locator(".hour-ring").boundingBox();
		if (!box) throw new Error("no dial");
		for (let i = 0; i < 6; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.08), box.y + box.height * 0.1);
		await expect(page.locator(".hr-dial.fx-in")).toHaveCount(1);
		expect(await notes()).toBe(before);
	});
});
