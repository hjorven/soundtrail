/** Compare: a line per shared artist, right for the eye, the mouse, the keyboard and screen readers. */
import axe from "axe-core";
import { entry } from "../helpers";
import { DESKTOP, expect, importFile, openPage, PHONE, settled, test } from "./app";

const HOUR = 3_600_000;
/** Artist 1 has the most plays, Artist 6 the fewest. */
const plays = [12, 10, 8, 6, 4, 2].flatMap((n, a) =>
	Array.from({ length: n }, (_, i) => entry(Date.now() - (30 + a * 24 + i) * HOUR, `Song ${i}`, `Artist ${a + 1}`)),
);
const link = Buffer.from(
	JSON.stringify({
		v: 1,
		n: "Lena",
		p: "all-time",
		a: [
			["Artist 3", 9],
			["Artist 2", 8],
			["Someone Else", 7],
			["Artist 1", 2],
		],
	}),
).toString("base64url");

for (const [name, size] of Object.entries({ desktop: DESKTOP, phone: PHONE }))
	test(`places as lines, ${name}`, async ({ open }) => {
		const { page } = await open({ with: "nothing", size, reducedMotion: "reduce" });
		await importFile(page, "Streaming_History_Audio_2025_0.json", JSON.stringify(plays));
		// The import ends on its own screen; an address opened before that is lost.
		await page.locator(".connect-landed .btn").click();
		await settled(page);
		await openPage(page, `compare?period=all-time&t=${link}`);
		const lines = page.locator(".cmp-lines");
		await expect(lines.getByRole("link")).toHaveText([
			/Artist 1, your #1 · Lena's #4/,
			/Artist 2, your #2 · Lena's #2/,
			/Artist 3, your #3 · Lena's #1/,
		]);
		// Of 42 plays and of 26: Artist 2 has min(10/42, 8/26), the largest of the three.
		await expect(lines.locator(".is-top")).toHaveCount(1);
		await expect(lines.locator(".is-top a").first()).toContainText("Artist 2");

		const ends = await lines.locator("li").evaluateAll((items) =>
			items.map((li) => {
				const middle = (sel: string) => {
					const r = li.querySelector(sel)?.getBoundingClientRect();
					return r ? r.top + r.height / 2 : Number.NaN;
				};
				const path = li.querySelector("path") as SVGPathElement;
				const at = (length: number) => path.getPointAtLength(length).matrixTransform(path.getScreenCTM() ?? undefined);
				const [from, to] = [at(0), at(path.getTotalLength())];
				return {
					off: Math.max(Math.abs(from.y - middle(".is-mine")), Math.abs(to.y - middle(".is-theirs"))),
					slope: Math.sign(Math.round(to.y - from.y)),
				};
			}),
		);
		// Down to #4, level at #2, up to #1; each line ends at its numbers.
		expect(ends.map((e) => e.slope)).toEqual([1, 0, -1]);
		for (const e of ends) expect(e.off).toBeLessThan(1);

		await page.evaluate(axe.source);
		const found = await page.evaluate(async () => {
			const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(".cmp-both");
			return violations.map((v) => v.id);
		});
		expect(found).toEqual([]);

		await lines.getByRole("link").first().focus();
		await page.keyboard.press("Tab");
		await expect(lines.getByRole("link").nth(1)).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("heading", { level: 1 })).toContainText("Artist 2");
	});
