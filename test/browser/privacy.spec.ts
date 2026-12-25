/**
 * What the app says about privacy, checked against what it does: who gets a request, what is in it,
 * and what stays in the browser. The texts: "What leaves this device" in Settings and docs/README.md#storage.
 */
import type { Page } from "@playwright/test";
import { type App, expect, importFile, openPage, PAGES, settled, test } from "./app";
import { history, SECRET } from "./history";

/** Everything this origin has stored, as one text. */
function stored(page: Page): Promise<string> {
	return page.evaluate(async () => {
		const done = <T>(r: IDBRequest<T>) =>
			new Promise<T>((yes, no) => {
				r.onsuccess = () => yes(r.result);
				r.onerror = () => no(r.error);
			});
		/** Bytes as text too, or an address in the compact copy of the plays would go unseen. */
		const text = (_: string, v: unknown) => {
			if (v instanceof ArrayBuffer) return new TextDecoder().decode(v);
			if (ArrayBuffer.isView(v)) return new TextDecoder().decode(v.buffer);
			if (v instanceof Map) return [...v];
			if (v instanceof Set) return [...v];
			return v;
		};
		const all: unknown[] = [{ ...localStorage }, { ...sessionStorage }, document.cookie];
		for (const { name } of await indexedDB.databases()) {
			const db = await done(indexedDB.open(name ?? ""));
			for (const store of db.objectStoreNames)
				all.push(name, store, await done(db.transaction(store).objectStore(store).getAll()));
			db.close();
		}
		return JSON.stringify(all, text);
	});
}

const hosts = (app: App) => [...new Set(app.sent.map((s) => s.host))].sort();
const text = (app: App) => JSON.stringify(app.sent);

/** World charts ask for a public list by design: checked by itself, so nothing else may ask in its shadow. */
const QUIET = {
	sample: PAGES.sample.filter((p) => p !== "charts"),
	export: PAGES.export.filter((p) => p !== "charts"),
};
/** What World charts add: the open chart and its pictures, with nothing about the plays. */
async function onlyTheChart(app: App): Promise<void> {
	const before = app.sent.length;
	await app.go("charts");
	await app.page.waitForTimeout(1500);
	const sent = app.sent.slice(before);
	expect([...new Set(sent.map((s) => s.host))].sort()).toEqual(["api.stats.fm", "i.scdn.co"]);
	expect(sent.filter((s) => s.host === "api.stats.fm").map((s) => s.url)).toEqual([
		"https://api.stats.fm/api/v1/charts/top/tracks?range=weeks&limit=50",
	]);
}

async function visitAll(app: App, pages: string[]): Promise<void> {
	for (const p of pages) await app.go(p);
}

test("a first visit and the sample data send nothing", async ({ open }) => {
	const app = await open({ with: "nothing" });
	await app.page.locator(".connect-sources input[value=import]").click();
	expect(hosts(app)).toEqual([]);
	await app.page.locator(".connect-demo button").click();
	await app.page.locator(".demo-banner").waitFor();
	await visitAll(app, QUIET.sample);
	await app.page.waitForTimeout(1500);
	expect(hosts(app)).toEqual([]);
	await onlyTheChart(app);
	expect(app.blocked).toEqual([]);
});

test("a Spotify export: only names and ids go to the picture services, and no address is kept", async ({ open }) => {
	const app = await open({ with: "export" });
	await visitAll(app, QUIET.export);
	// MusicBrainz gets one request a second at most, so give it a few.
	await app.page.waitForTimeout(4000);
	const allowed = [
		"commons.wikimedia.org",
		"coverartarchive.org",
		"i.scdn.co",
		"ia801609.us.archive.org",
		"musicbrainz.org",
		"open.spotify.com",
		"thumb.wikimedia.org",
		"upload.wikimedia.org",
		"www.wikidata.org",
	];
	expect(hosts(app).filter((h) => !allowed.includes(h))).toEqual([]);
	expect(hosts(app)).toContain("open.spotify.com");
	expect(app.blocked).toEqual([]);

	const out = text(app);
	for (const s of [SECRET.user, SECRET.agent, SECRET.ip, "cookie"]) expect(out, s).not.toContain(s);
	for (const { headers, body } of app.sent) {
		expect(body).toBe("");
		// The page's own address at most, never which artist is open.
		expect(headers.referer ?? "").not.toContain("#");
	}
	const kept = await stored(app.page);
	expect(kept).toContain("198.51");
	for (const s of [SECRET.user, SECRET.agent, SECRET.ip]) expect(kept, s).not.toContain(s);
});

test("with the picture search off, an export sends nothing", async ({ open }) => {
	const app = await open({ with: "sample" });
	await app.go("settings");
	const covers = app.page.getByRole("switch", { name: /Load covers and artist photos/ });
	await covers.click();
	await expect(covers).not.toBeChecked();
	await app.go("sources?add=import");
	await app.page
		.locator("input[type=file]")
		.first()
		.setInputFiles({
			name: "Streaming_History_Audio_1.json",
			mimeType: "application/json",
			buffer: Buffer.from(history(60)),
		});
	await app.page.locator(".radio-row", { hasText: "Spotify export" }).waitFor({ state: "attached" });
	await app.page.locator(".topbar .source-btn").last().click();
	await app.page.getByRole("menuitemradio", { name: /Spotify export/ }).click();
	await expect(app.page.locator(".demo-banner")).toHaveCount(0);
	await visitAll(app, QUIET.export);
	await app.page.waitForTimeout(1500);
	expect(hosts(app)).toEqual([]);
	await onlyTheChart(app);
});

test("ListenBrainz: the account goes to ListenBrainz and nowhere else", async ({ open }) => {
	const app = await open({ with: "nothing" });
	await app.page.getByLabel(/username/i).fill("some_listener");
	await app.page.keyboard.press("Enter");
	await expect(app.page.locator(".topbar")).toBeVisible();
	await settled(app.page);
	await visitAll(app, ["", "tracks", "artists", "albums", "times", "history", "share"]);
	await app.page.waitForTimeout(1500);
	expect(hosts(app)).toContain("api.listenbrainz.org");
	const others = app.sent.filter((s) => s.host !== "api.listenbrainz.org");
	expect(JSON.stringify(others)).not.toContain("some_listener");
	expect(hosts(app)).not.toContain("api.stats.fm");
	expect(app.blocked).toEqual([]);
});

test("the Content Security Policy stops a request to anyone else", async ({ open }) => {
	const { page, sent, blocked } = await open();
	const got = await page.evaluate(() =>
		fetch("https://elsewhere.example/plays").then(
			() => "sent",
			() => "stopped",
		),
	);
	expect(got).toBe("stopped");
	expect(sent).toEqual([]);
	expect(blocked.length).toBeGreaterThan(0);
});

test("names from a file are shown as text, never run", async ({ open }) => {
	const app = await open({ with: "nothing" });
	const evil = `<img src=x onerror="window.ran=1"><script>window.ran=1</script>`;
	const plays = JSON.parse(history(30)) as Record<string, unknown>[];
	for (const p of plays.slice(0, 80)) {
		p.master_metadata_track_name = `${evil} song`;
		p.master_metadata_album_artist_name = `${evil} artist`;
		p.master_metadata_album_album_name = `${evil} album`;
		p.platform = `${evil} device`;
	}
	await importFile(app.page, "Streaming_History_Audio_1.json", JSON.stringify(plays));
	await app.page.locator(".connect-landed .btn").click();
	await settled(app.page);
	for (const p of PAGES.export) {
		await openPage(app.page, `${p}${p.includes("?") ? "&" : "?"}period=all-time`);
		expect(await app.page.locator("#main img[src=x], #main script").count(), p).toBe(0);
	}
	await openPage(app.page, `artist?name=${encodeURIComponent(`${evil} artist`)}`);
	await expect(app.page.locator("h1")).toContainText("<img src=x");
	expect(await app.page.evaluate(() => "ran" in window)).toBe(false);
	expect(app.blocked).toEqual([]);
});
