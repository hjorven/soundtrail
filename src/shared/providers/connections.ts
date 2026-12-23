/**
 * Connecting and disconnecting providers. Each connect checks the details
 * against the real API before saving, so a typo is caught here instead of
 * as an error on every widget later.
 */
import { EVENTS, emit } from "../constants/events";
import { t } from "../i18n/i18n";
import { HttpError } from "../net/http";
import { getSetting, type ProviderId, setSetting } from "../settings/registry";
import { mirrorCredentials } from "../storage/credential-mirror";
import { isValidApiKey, isValidLfmUsername, lfmCall, readLastFmConfig, writeLastFmConfig } from "./lastfm/client";
import {
	connectListenBrainz as lbConnect,
	lbGet,
	readListenBrainzConfig,
	userPath,
	writeListenBrainzConfig,
} from "./listenbrainz/client";
import {
	fetchSfmUser,
	isValidUsername,
	readStatsFmConfig,
	type SfmStreamStats,
	sfmItems,
	writeStatsFmConfig,
} from "./statsfm/client";

function changed(): void {
	emit(EVENTS.SETTINGS_CHANGED, { name: "connections", value: null });
	void mirrorCredentials().catch(() => {});
}

type OnlineSource = "listenbrainz" | "statsfm" | "lastfm";

/** Where each service keeps its profiles. The protocol is optional: people copy links without it, and our own hints show them that way. */
const PROFILE_LINKS: [OnlineSource, RegExp][] = [
	["listenbrainz", /^(?:https?:\/\/)?(?:[a-z]+\.)?listenbrainz\.org\/user\/([^/?#\s]+)/i],
	["lastfm", /^(?:https?:\/\/)?(?:www\.)?last\.fm\/(?:[a-z]{2}\/)?user\/([^/?#\s]+)/i],
	["statsfm", /^(?:https?:\/\/)?(?:www\.)?stats\.fm\/user\/([^/?#\s]+)/i],
	// The short form stats.fm/name has nothing after the name; stats.fm/track/12 is a song, not a profile.
	["statsfm", /^(?:https?:\/\/)?(?:www\.)?stats\.fm\/([^/?#\s]+)\/?(?:[?#].*)?$/i],
];

/** Reads a pasted profile link: which source it belongs to and the name in it. Null for anything else. */
export function parseProfileLink(input: string): { source: OnlineSource; name: string } | null {
	for (const [source, link] of PROFILE_LINKS) {
		const name = link.exec(input.trim())?.[1];
		if (!name) continue;
		try {
			return { source, name: decodeURIComponent(name) };
		} catch {
			return { source, name };
		}
	}
	return null;
}

/** The name in whatever was typed: "name", "@name" or a profile link of that source. */
function usernameFrom(source: OnlineSource, input: string): string {
	const link = parseProfileLink(input);
	return link?.source === source ? link.name : input.trim().replace(/^@/, "");
}

/** An account that can't be saved is no account. Says what to do about it. */
function storageText(err: unknown): string {
	return err instanceof DOMException && /quota/i.test(`${err.name} ${err.message}`)
		? t("This browser has no storage space left. Free up some space, then try again.")
		: t(
				"This browser doesn't let Soundtrail save anything. Allow cookies and site data for this page, then reload it.",
			);
}

/** Asked before the name is sent anywhere: without storage the answer would be of no use. */
function needStorage(): void {
	const probe = "soundtrail:probe";
	try {
		localStorage.setItem(probe, "1");
		localStorage.removeItem(probe);
	} catch (err) {
		throw new Error(storageText(err));
	}
}

/**
 * What went wrong while connecting, for a form that is still open. The general
 * texts (errorText) speak about an account that is already connected: they
 * promise a retry and point to Sources, and neither is true here.
 */
export function connectErrorText(err: unknown, source: string): string {
	if (err instanceof DOMException && /quota|security/i.test(err.name)) return storageText(err);
	if (!(err instanceof HttpError)) return err instanceof Error ? err.message : t("Something went wrong.");
	switch (err.kind) {
		case "not-found":
			return t("There's no public {source} profile with that name. Check the spelling.", { source });
		case "offline":
			return t("Couldn't connect. Check your internet connection.");
		case "rate-limited":
		case "circuit-open":
			return t("{source} isn't answering right now. Wait a minute, then try again.", { source });
		case "private":
			// The text says which switch to turn, in that service's own settings.
			return `${err.message} ${t("Then try again.")}`;
		case "auth":
			// Last.fm's own text already says what is wrong with the key.
			return source === "Last.fm"
				? err.message
				: t("{source} refused access. Check that the profile is public, then try again.", { source });
		default:
			return t("{source} isn't answering properly right now. Try again later.", { source });
	}
}

/** Returns the display name on success; throws an Error with a user-facing message. */
export async function connectStatsFm(input: string): Promise<string> {
	const username = usernameFrom("statsfm", input);
	if (!isValidUsername(username))
		throw new Error(t("Use the username from your stats.fm profile link, like stats.fm/your-name."));
	needStorage();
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
	const username = usernameFrom("lastfm", usernameInput);
	const apiKey = keyInput.replace(/\s+/g, "");
	if (!isValidLfmUsername(username)) throw new Error(t("That doesn't look like a Last.fm username."));
	if (!isValidApiKey(apiKey))
		throw new Error(t("A Last.fm API key is 32 letters and numbers. You can create one at last.fm/api."));
	needStorage();
	const res = await lfmCall<{ user?: { name?: string } }>("user.getinfo", {}, { username, apiKey });
	writeLastFmConfig({ apiKey, username: res.user?.name ?? username });
	changed();
	return res.user?.name ?? username;
}

/** ListenBrainz: free, public reads, no key. Validates the name against the API first. */
export async function connectListenBrainz(input: string): Promise<string> {
	needStorage();
	const who = await lbConnect(input);
	changed();
	return who;
}

async function scrobbles(): Promise<unknown> {
	const cfg = readLastFmConfig();
	return cfg && (await lfmCall<{ user?: { playcount?: string } }>("user.getinfo", {}, cfg)).user?.playcount;
}

/** How many plays the connected account has, or null when the service doesn't say. For the moment after connecting. */
export async function playsFound(id: OnlineSource): Promise<number | null> {
	const ask = async (): Promise<unknown> => {
		if (id === "listenbrainz") {
			const name = readListenBrainzConfig()?.username ?? "";
			const r = await lbGet<{ payload?: { count?: number } }>(`${userPath(name)}/listen-count`);
			return r?.payload?.count;
		}
		if (id === "lastfm") return await scrobbles();
		const name = readStatsFmConfig()?.username ?? "";
		return (await sfmItems<SfmStreamStats>(name, "/streams/stats", { after: 0, before: Date.now() }, "object")).count;
	};
	const n = Number.parseInt(String(await ask().catch(() => null)), 10);
	return n >= 0 ? n : null;
}

/**
 * Asks stats.fm again whether the account has Plus, when the last answer is older than `age` (ms).
 * True when that changed.
 */
export async function refreshStatsFm(age: number): Promise<boolean> {
	const cfg = readStatsFmConfig();
	if (!cfg || Date.now() - (cfg.lastValidated ?? 0) < age) return false;
	const user = await fetchSfmUser(cfg.username).catch(() => null);
	const now = readStatsFmConfig();
	// Disconnected or switched while asking.
	if (!user || now?.username !== cfg.username) return false;
	const isPlus = user.isPlus === true;
	writeStatsFmConfig({ ...now, isPlus, lastValidated: Date.now() });
	if (isPlus === now.isPlus) return false;
	changed();
	return true;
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
