/**
 * The demo source: the same computations as an imported Spotify export,
 * run over the generated sample history in `demo-store.ts`. It is switched
 * on from the connect screen and only lives for this browser tab
 * (sessionStorage), so a real source always wins on the next visit.
 */
import { EVENTS, emit } from "../../constants/events";
import { t } from "../../i18n/i18n";
import { getSetting } from "../../settings/registry";
import { makeHistoryProvider } from "../local/local-provider";
import { demoStore } from "./demo-store";

export const DEMO_KEY = "soundtrail:demo";

export const demoProvider = makeHistoryProvider(demoStore, "demo", t("Sample data"));

export function isDemoOn(): boolean {
	try {
		return sessionStorage.getItem(DEMO_KEY) === "1";
	} catch {
		return false;
	}
}

export function setDemo(on: boolean): void {
	try {
		if (on) sessionStorage.setItem(DEMO_KEY, "1");
		else sessionStorage.removeItem(DEMO_KEY);
	} catch {
		// private mode without storage: the demo just won't stick
	}
	// Same shape as a settings write, so every listener (useSetting, app state) re-reads.
	emit(EVENTS.SETTINGS_CHANGED, { name: "activeProvider", value: on ? "demo" : getSetting("activeProvider") });
}
