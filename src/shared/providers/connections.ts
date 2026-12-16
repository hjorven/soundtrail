/**
 * Connecting and disconnecting providers. Each connect checks the details
 * against the real API before saving, so a typo is caught here instead of
 * as an error on every widget later.
 */
import { EVENTS, emit } from "../constants/events";
import { t } from "../i18n/i18n";
import { getSetting, type ProviderId, setSetting } from "../settings/registry";
import { mirrorCredentials } from "../storage/credential-mirror";
import { isValidApiKey, isValidLfmUsername, lfmCall, readLastFmConfig, writeLastFmConfig } from "./lastfm/client";
import {
	connectListenBrainz as lbConnect,
	readListenBrainzConfig,
	writeListenBrainzConfig,
} from "./listenbrainz/client";
import { fetchSfmUser, isValidUsername, readStatsFmConfig, writeStatsFmConfig } from "./statsfm/client";

function changed(): void {
	emit(EVENTS.SETTINGS_CHANGED, { name: "connections", value: null });
	void mirrorCredentials().catch(() => {});
}

/** Returns the display name on success; throws an Error with a user-facing message. */
export async function connectStatsFm(input: string): Promise<string> {
	const username = input
		.trim()
		.replace(/^https?:\/\/(www\.)?stats\.fm\/(user\/)?/i, "")
		.replace(/\/$/, "");
	if (!isValidUsername(username))
		throw new Error(t("Use the username from your stats.fm profile link, like stats.fm/your-name."));
	const user = await fetchSfmUser(username);
	const privacy = (user as { privacySettings?: Record<string, boolean> }).privacySettings;
	if (privacy && (privacy.streamStats === false || privacy.topArtists === false || privacy.topTracks === false))
		throw new Error(
			t(
				"This stats.fm profile keeps its stats private. In the stats.fm app, open Settings, Privacy and make your stats public, then try again.",
			),
		);
	writeStatsFmConfig({
		username: user.customId || username,
		isPlus: user.isPlus === true,
		connectedAt: Date.now(),
		lastValidated: Date.now(),
	});
	changed();
	return user.displayName;
}

export async function connectLastFm(usernameInput: string, keyInput: string): Promise<string> {
	// People paste the profile link or a key with spaces around it.
	const username = usernameInput
		.trim()
		.replace(/^(https?:\/\/)?(www\.)?last\.fm\/([a-z]{2}\/)?user\//i, "")
		.replace(/[/?#].*$/, "");
	const apiKey = keyInput.replace(/\s+/g, "");
	if (!isValidLfmUsername(username)) throw new Error(t("That doesn't look like a Last.fm username."));
	if (!isValidApiKey(apiKey))
		throw new Error(t("A Last.fm API key is 32 letters and numbers. You can create one at last.fm/api."));
	const res = await lfmCall<{ user?: { name?: string } }>("user.getinfo", {}, { username, apiKey });
	writeLastFmConfig({ apiKey, username: res.user?.name ?? username });
	changed();
	return res.user?.name ?? username;
}

/** ListenBrainz: free, public reads, no key. Validates the name against the API first. */
export async function connectListenBrainz(input: string): Promise<string> {
	const who = await lbConnect(input);
	changed();
	return who;
}

export function disconnect(id: Exclude<ProviderId, "local">): void {
	if (id === "statsfm") writeStatsFmConfig(null);
	else if (id === "listenbrainz") writeListenBrainzConfig(null);
	else writeLastFmConfig(null);
	if (getSetting("activeProvider") === id) setSetting("activeProvider", fallbackSource());
	changed();
}

/**
 * Where to go when the active source goes away: another connected account first, so the
 * pages don't fall back to an empty Spotify export while stats are one click away.
 */
export function fallbackSource(): ProviderId {
	if (readListenBrainzConfig()) return "listenbrainz";
	if (readStatsFmConfig()) return "statsfm";
	if (readLastFmConfig()) return "lastfm";
	return "local";
}
