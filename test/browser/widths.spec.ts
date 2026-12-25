/**
 * Every page at every width: nothing sticks out of the page or its card, no gap where a tile is missing,
 * the share preview stays readable. Other widths: WIDTHS=901,1100 pnpm test:browser widths
 */
import { expect, PAGES, test } from "./app";

/** Around every breakpoint, and between 900 and 1200 px, where the sidebar takes its room. */
const WIDTHS = process.env.WIDTHS?.split(",").map(Number) ?? [
	320, 332, 344, 360, 375, 390, 430, 480, 560, 561, 600, 601, 680, 744, 768, 820, 860, 900, 901, 912, 940, 960, 1000,
	1024, 1060, 1100, 1101, 1133, 1180, 1199, 1200, 1280, 1366, 1440, 1536, 1920, 2560,
];
/** The other languages get the narrow ones and one of each layout: only the length of their words differs. */
const FEW = process.env.WIDTHS ? WIDTHS : [320, 390, 561, 768, 901, 1024, 1200, 1440];
const HEIGHT = 800;
/** The preview may only get narrower where the window is too low for it. */
const PREVIEW = 260;

/** Runs in the page: what doesn't fit, each with its class and by how many pixels. */
function misfits(preview: number): string[] {
	const out = new Set<string>();
	const seen = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
	const name = (el: Element) =>
		`${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").trim().replace(/\s+/g, ".")} "${(el.textContent ?? "").trim().slice(0, 20)}"`;
	const main = document.getElementById("main");
	if (!main) return ["no page"];
	/** Inside something that scrolls sideways or cuts on purpose. */
	const contained = (el: Element) => {
		for (let up = el.parentElement; up && up !== main; up = up.parentElement)
			if (getComputedStyle(up).overflowX !== "visible") return true;
		return false;
	};
	const page = main.getBoundingClientRect();
	if (document.documentElement.scrollWidth > innerWidth + 1) out.add("the window scrolls sideways");
	for (const el of main.querySelectorAll("*")) {
		// Drawings and the slides of the year have their own edges.
		if (el.closest(".sr-only, .year, canvas") || (el.closest("svg") && !el.matches("svg"))) continue;
		const box = el.getBoundingClientRect();
		if (!box.width || !box.height || !seen(el)) continue;
		const style = getComputedStyle(el);
		if (style.position === "fixed" || contained(el)) continue;
		const over = Math.round(Math.max(box.right - page.right, page.left - box.left));
		if (over > 1) out.add(`${name(el)} is ${over} px outside the page`);
		// Controls and panels keep to the padding of the card they are in. The rows of the data trail reach out on purpose.
		if (
			style.position === "absolute" ||
			!el.matches("button, .btn, .btn-outline, .btn-danger, .choice-options, input, .panel, .badge") ||
			el.matches(".dt-place, .dt-journey")
		)
			continue;
		let card = el.parentElement;
		while (card && card !== main) {
			const c = getComputedStyle(card);
			const drawn = c.borderLeftWidth !== "0px" || c.backgroundColor !== "rgba(0, 0, 0, 0)";
			if (drawn && !card.matches("button, label")) break;
			card = card.parentElement;
		}
		if (!card || card === main) continue;
		const c = getComputedStyle(card);
		const edge =
			card.getBoundingClientRect().right - Number.parseFloat(c.paddingRight) - Number.parseFloat(c.borderRightWidth);
		if (box.right > edge + 1.5) out.add(`${name(el)} is ${Math.round(box.right - edge)} px over the edge of its card`);
	}
	for (const tiles of main.querySelectorAll(".stats")) {
		const last = [...tiles.children].filter(seen);
		if (last.length < 3) continue;
		const gap = tiles.getBoundingClientRect().right - (last.at(-1)?.getBoundingClientRect().right ?? 0);
		if (gap > 2) out.add(`${name(tiles)} leaves a gap of ${Math.round(gap)} px`);
	}
	// A quiet line belongs to what is above it, but not glued to it.
	for (const note of main.querySelectorAll(".note")) {
		const above = note.previousElementSibling;
		if (!above || !seen(note) || !seen(above) || above.matches(".sr-only") || note.closest(".sr-only")) continue;
		const a = above.getBoundingClientRect();
		const gap = note.getBoundingClientRect().top - a.bottom;
		if (a.height && gap >= -1 && gap < 7.5 && getComputedStyle(above).display !== "inline")
			out.add(`${name(note)} sits ${Math.round(gap)} px under ${name(above)}`);
	}
	const card = main.querySelector(".share-canvas");
	if (card && innerWidth >= 600 && card.getBoundingClientRect().width < preview - 0.5)
		out.add(`the share preview is only ${Math.round(card.getBoundingClientRect().width)} px wide`);
	return [...out];
}

for (const from of ["sample", "export"] as const)
	for (const locale of ["en-US", "de-DE", "es-ES", "fr-FR", "it-IT", "nl-NL", "pl-PL", "pt-BR"])
		test(`${from}, ${locale}`, async ({ open }) => {
			test.setTimeout(180_000);
			const { page, go } = await open({ with: from, locale, reducedMotion: "reduce" });
			const found = new Map<string, number[]>();
			for (const p of PAGES[from]) {
				await page.setViewportSize({ width: 1280, height: HEIGHT });
				await go(p);
				for (const width of /^(en|de)/.test(locale) ? WIDTHS : FEW) {
					await page.setViewportSize({ width, height: HEIGHT });
					// Sizes that a script measures follow in the next frames.
					await page.evaluate(
						() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))),
					);
					for (const what of await page.evaluate(misfits, PREVIEW)) {
						const key = `${p.split("?")[0] || "home"}: ${what.replace(/\d+ px/, "N px")}`;
						found.set(key, [...(found.get(key) ?? []), width]);
					}
				}
			}
			expect([...found].map(([what, at]) => `${what} at ${at.join(", ")}`)).toEqual([]);
		});
