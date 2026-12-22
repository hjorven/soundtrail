/** axe-core on every page: WCAG 2.0 to 2.2 A and AA, and its best practices. */
import type { Page } from "@playwright/test";
import axe from "axe-core";
import { DESKTOP, expect, PAGES, PHONE, test } from "./app";

async function problems(page: Page, where: string): Promise<string[]> {
	await page.evaluate(axe.source);
	return page.evaluate(async (where) => {
		const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(document, {
			runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
		});
		/** Long names carry invisible places to break (soft-name.ts); the label is the same name without them. */
		const sameName = (el: Element) =>
			el.textContent?.replaceAll("\u00ad", "").replaceAll("\u00a0", " ") === el.getAttribute("aria-label");
		/**
		 * axe measures the words of a link. In cards and rows the link covers the whole item (links.css),
		 * so ask the browser: is there a square of 24 px in which every point belongs to the link?
		 */
		const roomy = (el: Element) => {
			if (getComputedStyle(el, "::after").position !== "absolute") return false;
			const item = el.closest("li") ?? el;
			item.scrollIntoView({ block: "center" });
			const box = item.getBoundingClientRect();
			const mine = (x: number, y: number) => document.elementFromPoint(x, y) === el;
			const steps = [0, 6, 12, 18, 24];
			for (let y = box.top + 1; y + 24 < box.bottom; y += 6)
				for (let x = box.left + 1; x + 24 < box.right; x += 6)
					if (steps.every((dy) => steps.every((dx) => mine(x + dx, y + dy)))) return true;
			return false;
		};
		const fine: Record<string, (el: Element) => boolean> = {
			"label-content-name-mismatch": sameName,
			"target-size": roomy,
		};
		return violations.flatMap((v) => {
			const nodes = v.nodes.filter((n) => {
				const el = document.querySelector(n.target.join(" "));
				return !(el && fine[v.id]?.(el));
			});
			return nodes.length ? [`${where}: ${v.id} at ${nodes.map((n) => n.target.join(" ")).join(", ")}`] : [];
		});
	}, where);
}

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE })) {
	// Without motion: colours halfway through an entrance are not the ones to judge.
	const look = { size, reducedMotion: "reduce" } as const;

	test(`connect screen, ${name}`, async ({ open }) => {
		const { page } = await open({ ...look, with: "nothing" });
		const found: string[] = [];
		for (const source of ["listenbrainz", "statsfm", "import", "lastfm"]) {
			await page.locator(`.connect-sources input[value=${source}]`).click();
			found.push(...(await problems(page, source)));
		}
		expect(found).toEqual([]);
	});

	for (const from of ["sample", "export"] as const)
		test(`all pages with the ${from}, ${name}`, async ({ open }) => {
			const { page, go } = await open({ ...look, with: from, locale: from === "export" ? "de-DE" : "en-US" });
			const found: string[] = [];
			for (const p of PAGES[from]) {
				await go(p);
				found.push(...(await problems(page, p || "home")));
			}
			expect(found).toEqual([]);
		});

	test(`open menus, ${name}`, async ({ open }) => {
		const { page } = await open(look);
		const found: string[] = [];
		const buttons = [
			".topbar .source-btn:not(.period-btn)",
			...(size === PHONE ? [".period-btn", ".bottom-nav button"] : []),
		];
		for (const button of buttons) {
			await page.locator(button).click();
			await expect(page.getByRole("dialog")).toBeVisible();
			found.push(...(await problems(page, button)));
			await page.keyboard.press("Escape");
			await expect(page.getByRole("dialog")).toHaveCount(0);
		}
		expect(found).toEqual([]);
	});
}
