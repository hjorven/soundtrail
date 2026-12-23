/**
 * The demo source: the same computations as an imported Spotify export,
 * run over the generated sample history in `demo-store.ts`. It is switched
 * on from the connect screen and only lives for this browser tab
 * (sessionStorage), so a real source always wins on the next visit. A browser
 * that stores nothing keeps it until the page is reloaded.
 */
import { EVENTS, emit } from "../../constants/events";
import { t } from "../../i18n/i18n";
import { getSetting } from "../../settings/registry";
import { makeHistoryProvider } from "../local/local-provider";
import { demoStore, restartDemo } from "./demo-store";

export const DEMO_KEY = "soundtrail:demo";

export const demoProvider = makeHistoryProvider(demoStore, "demo", t("Sample data"));

/** On, but the browser wouldn't note it down. */
let unsaved = false;

/** Answers of the last minute are shown again without asking (cache.ts), so until then the plays must stay the same. */
const KEPT_MS = 60_000;
let leftAt = 0;

export function isDemoOn(): boolean {
	if (unsaved) return true;
	try {
		return sessionStorage.getItem(DEMO_KEY) === "1";
	} catch {
		return false;
	}
}

export function setDemo(on: boolean): void {
	const was = isDemoOn();
	if (on && !was && Date.now() - leftAt >= KEPT_MS) restartDemo();
	if (!on && was) leftAt = Date.now();
	unsaved = false;
	try {
		if (on) sessionStorage.setItem(DEMO_KEY, "1");
		else sessionStorage.removeItem(DEMO_KEY);
	} catch {
		unsaved = on;
	}
	// Same shape as a settings write, so every listener (useSetting, app state) re-reads.
	emit(EVENTS.SETTINGS_CHANGED, { name: "activeProvider", value: on ? "demo" : getSetting("activeProvider") });
}
