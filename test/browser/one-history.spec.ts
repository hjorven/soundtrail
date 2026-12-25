/** The switch on Sources that adds the plays from ListenBrainz to an imported Spotify export. */
import { expect, test } from "./app";

test("export and ListenBrainz become one history and come apart again", async ({ open }) => {
	const { page, go, sent, blocked } = await open({ with: "export" });
	const plays = page.locator(".stats").getByText("Plays", { exact: true }).locator("..");
	await go("?period=all-time");
	await expect(page.locator(".stats")).toContainText("Listening time");
	const before = await plays.innerText();

	await go("sources");
	await page.getByLabel("ListenBrainz username").fill("tester");
	await page.getByLabel("ListenBrainz username").press("Enter");
	await expect(page.getByText("Connected as tester.")).toBeAttached();
	const card = page.locator("section", { has: page.getByRole("heading", { name: "One history from both" }) });
	const toggle = card.getByRole("switch");
	await toggle.click();
	// The two are made up apart, so a few can be at the same moment by chance.
	await expect(card.getByRole("status").last()).toContainText(/(2[89]\d|300) plays come from ListenBrainz alone\./);
	await expect(toggle).toBeChecked();

	await go("?period=all-time");
	await expect(page.locator(".source-btn-name, .radio-name").first()).toBeAttached();
	await expect(page.locator(".stats")).not.toContainText("Listening time");
	expect(await plays.innerText()).not.toBe(before);
	await go("tracks");
	await expect(page.getByText("ListenBrainz doesn't record time")).toBeVisible();

	// Still there after a reload, and only ever asked with the name.
	await page.reload();
	await go("sources");
	await expect(toggle).toBeChecked();
	const listens = sent.filter((x) => x.url.includes("/listens"));
	expect(listens.length).toBeGreaterThan(0);
	for (const s of listens) expect(s.url).toContain("api.listenbrainz.org/1/user/tester/listens?count=");
	expect(blocked).toEqual([]);

	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await go("?period=all-time");
	await expect(page.locator(".stats")).toContainText("Listening time");
	expect(await plays.innerText()).toBe(before);
});

test("the switch says what is missing", async ({ open }) => {
	const { page, go } = await open({ with: "export" });
	await go("sources");
	await expect(page.getByText("Connect ListenBrainz first.")).toBeVisible();
	await expect(page.getByRole("switch", { name: /Add plays from ListenBrainz/ })).toBeDisabled();
});
