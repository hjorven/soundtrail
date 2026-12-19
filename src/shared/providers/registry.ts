/** All providers, and which ones the user has connected. */
import { IS_WEB } from "../constants/env";
import { withArt } from "../enrichment/with-art";
import type { ProviderId } from "../settings/registry";
import { getSetting } from "../settings/registry";
import { demoProvider, isDemoOn } from "./demo/demo-provider";
import { readLastFmConfig } from "./lastfm/client";
import { lastFmProvider } from "./lastfm/lastfm-provider";
import { readListenBrainzConfig } from "./listenbrainz/client";
import { listenBrainzProvider } from "./listenbrainz/listenbrainz-provider";
import { localProvider } from "./local/local-provider";
import { readStatsFmConfig } from "./statsfm/client";
import { statsFmProvider } from "./statsfm/statsfm-provider";
import type { Provider } from "./types";

export const PROVIDERS: Record<ProviderId, Provider> = {
	// The web app looks up covers the source didn't bring (see enrichment/art).
	local: IS_WEB ? withArt(localProvider) : localProvider,
	statsfm: statsFmProvider,
	lastfm: IS_WEB ? withArt(lastFmProvider) : lastFmProvider,
	listenbrainz: IS_WEB ? withArt(listenBrainzProvider) : listenBrainzProvider,
	demo: demoProvider,
};

export function isConnected(id: ProviderId): boolean {
	if (id === "statsfm") return readStatsFmConfig() !== null;
	if (id === "lastfm") return readLastFmConfig() !== null;
	if (id === "listenbrainz") return readListenBrainzConfig() !== null;
	if (id === "demo") return isDemoOn();
	return true;
}

/** The chosen provider, or local when the chosen one isn't connected any more. */
export function activeProviderId(): ProviderId {
	// The demo is a look around before connecting: while it's on, it's what you see.
	if (isDemoOn()) return "demo";
	const id = getSetting("activeProvider");
	return isConnected(id) ? id : "local";
}
