/**
 * Browser tests (test/browser): the built web app in real browsers. Run: pnpm build:web && pnpm test:browser
 * Everything runs in Chromium, the short run through the app and the way Back and the address also in Firefox and WebKit (Safari's engine).
 */
import { defineConfig, devices } from "@playwright/test";

const EVERYWHERE = ["smoke.spec.ts", "back.spec.ts", "address.spec.ts"];

export default defineConfig({
	testDir: "test/browser",
	outputDir: "node_modules/.cache/soundtrail-browser",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	// A test that only passes the second time is a finding, not a pass.
	retries: 0,
	// The longest one opens every page and waits 3.5 s on each: about a minute.
	timeout: 120_000,
	reporter: process.env.CI ? [["list"], ["github"]] : "list",
	use: {
		locale: "en-US",
		timezoneId: "Europe/Berlin",
		screenshot: "only-on-failure",
		trace: "off",
	},
	projects: [
		{ name: "chromium", use: devices["Desktop Chrome"] },
		{ name: "firefox", use: devices["Desktop Firefox"], testMatch: EVERYWHERE },
		{ name: "webkit", use: devices["Desktop Safari"], testMatch: EVERYWHERE },
	],
});
