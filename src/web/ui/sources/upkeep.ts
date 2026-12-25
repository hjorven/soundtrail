/**
 * What one tab changes, every open tab shows: new plays after an import, and nothing left behind after
 * deleting or disconnecting. Those clear what is stored; other tabs still hold it in memory and would
 * write it back, so they are told to let go of it too.
 */
import { forgetPictures, forgetSource, stopSaving } from "../../../app/query/cache";
import { EVENTS, emit } from "../../../shared/constants/events";
import { forgetArtWants } from "../../../shared/enrichment/art";
import { clearLookupResult, lookupState, shareLookups, stopLookup } from "../../../shared/enrichment/artists";
import { CHOICES } from "../../../shared/io/web-choices";
import { disconnect, fallbackSource, refreshStatsFm } from "../../../shared/providers/connections";
import { setDemo } from "../../../shared/providers/demo/demo-provider";
import { forgetListens } from "../../../shared/providers/local/listens";
import { markPrivatePlays } from "../../../shared/providers/local/private-plays";
import {
	getSetting,
	onSettingChange,
	type ProviderId,
	setSetting,
	settingsChangedElsewhere,
} from "../../../shared/settings/registry";
import { openChannel } from "../../../shared/storage/channel";
import { clearImported, clearLookups, clearPictures, wipeEverything } from "../../../shared/storage/wipe";
import { startLookup } from "../components/genre-lookup";
import { refreshAll } from "../data";
import { dropOutcome, onImported, withoutImport } from "../import-store";
import { forgetPlaces } from "../route";

type Account = Exclude<ProviderId, "local" | "demo">;
type News =
	| { what: "imported" }
	| { what: "deleted" }
	| { what: "disconnected"; id: Account }
	| { what: "reset" }
	| { what: "lookups" }
	| { what: "joined" };

const channel = openChannel("soundtrail-data");
const tell = (news: News) => channel?.postMessage(news);

/** Accounts or plays have changed. A tab that shows the source that is `gone` moves on, any other keeps its own. */
const sourcesChanged = (gone: ProviderId | null) => emit(EVENTS.SETTINGS_CHANGED, { name: "connections", value: gone });

/** Deletes the imported history and everything made from it. */
export async function deleteImport(): Promise<void> {
	await stopLookup();
	clearLookupResult();
	await withoutImport(async () => {
		await clearImported();
		await forgetSource("local");
	});
	forgetPlaces();
	// The saved choice, not what is on screen: while the sample data is on, the export can still be the source behind it.
	if (getSetting("activeProvider") === "local") setSetting("activeProvider", fallbackSource());
	sourcesChanged("local");
	refreshAll();
	tell({ what: "deleted" });
}

/** Disconnects an account and drops what was saved from it. */
export async function leaveAccount(id: Account): Promise<void> {
	disconnect(id);
	if (id === "listenbrainz") {
		await forgetListens();
		await forgetSource("local");
	}
	await forgetSource(id);
	await clearPictures();
	forgetPlaces();
	refreshAll();
	tell({ what: "disconnected", id });
}

/** The plays from ListenBrainz were added to the export, or taken out again. */
export function sourcesJoined(): void {
	sourcesChanged(null);
	refreshAll();
	tell({ what: "joined" });
}

/** Forgets genres and pictures found so far; the plays stay. */
export async function deleteLookups(): Promise<void> {
	await stopLookup();
	await dropLookups();
	tell({ what: "lookups" });
}

async function dropLookups(): Promise<void> {
	await stopLookup("here");
	clearLookupResult();
	await clearLookups();
	// Finished lists name the pictures too, those of connected accounts as well.
	await forgetSource("local");
	await forgetPictures();
	refreshAll();
}

/** Counts plays from private sessions or leaves them out, in all tabs. */
export function countPrivateSessions(on: boolean): void {
	setSetting("countPrivate", on);
}

/** After every change of that setting, a restored backup included. Lookups under way may hold names that don't count any more: they start over from the plays that do. */
async function recountPrivate(): Promise<void> {
	const looking = lookupState().running;
	// Only here: the other tabs do the same, and one of them may have started over already.
	await stopLookup("here");
	if (!getSetting("countPrivate")) await forgetArtWants();
	// Out of memory too, so no page starts with the old numbers.
	await forgetSource("local").catch(() => {});
	refreshAll();
	if (looking) startLookup();
}

/** Everything, in all tabs, back to the first visit. */
export async function resetAll(): Promise<void> {
	await stopLookup();
	stopSaving();
	await withoutImport(wipeEverything);
	tell({ what: "reset" });
	startOver();
}

function startOver(): void {
	forgetPlaces();
	history.replaceState(null, "", `${location.pathname}${location.search}`);
	location.reload();
}

async function hear(news: News): Promise<void> {
	if (news.what === "reset") {
		stopSaving();
		setDemo(false);
		return startOver();
	}
	if (news.what === "imported") {
		// Where the time of the last write couldn't be saved, only this says that there is something new.
		emit(EVENTS.PLAY_RECORDED);
		sourcesChanged(null);
		return refreshAll();
	}
	if (news.what === "lookups") return dropLookups();
	if (news.what === "joined") {
		sourcesChanged(null);
		return refreshAll();
	}
	if (news.what === "deleted") {
		// This tab may have been looking up genres and covers for the plays: once more, now that it stopped.
		await stopLookup("here");
		clearLookupResult();
		await clearLookups();
		await forgetSource("local");
		dropOutcome();
	} else {
		await forgetSource(news.id);
		await clearPictures();
	}
	forgetPlaces();
	sourcesChanged(news.what === "deleted" ? "local" : news.id);
	refreshAll();
}

/** A switch used in another tab, by hand or by taking it over from a backup, counts here at once. */
function followSwitches(): void {
	window.addEventListener("storage", ({ key }) => {
		settingsChangedElsewhere(key);
		for (const own of [CHOICES.motion.key, CHOICES.sound.key])
			if (key === own || key === null) window.dispatchEvent(new Event(own));
	});
	onSettingChange("coverLookup", (on) => on && refreshAll());
}

const LOOK_UP_KEY = "soundtrail:look-up-genres";

/** Loads the page again; a lookup that was just switched on starts after it. */
export function reloadPage(lookUp: boolean): void {
	try {
		if (lookUp) sessionStorage.setItem(LOOK_UP_KEY, "1");
	} catch {
		// Settings and Genres have a button for it.
	}
	location.reload();
}

function lookUpAfterReload(): void {
	try {
		if (!sessionStorage.getItem(LOOK_UP_KEY)) return;
		sessionStorage.removeItem(LOOK_UP_KEY);
	} catch {
		return;
	}
	startLookup();
}

/** Once per page load. */
export function startUpkeep(): void {
	followSwitches();
	lookUpAfterReload();
	channel?.addEventListener("message", (e: MessageEvent<News>) => void hear(e.data).catch(() => {}));
	onImported(() => tell({ what: "imported" }));
	shareLookups(refreshAll);
	onSettingChange("countPrivate", () => void recountPrivate().catch(() => {}));
	void checkPlus(86_400_000);
	void markPrivatePlays().then(
		(n) => n > 0 && refreshAll(),
		() => {},
	);
}

/** stats.fm Plus can begin or end at any time; asks when the last answer is older than `age`. */
export async function checkPlus(age: number): Promise<void> {
	if (await refreshStatsFm(age)) refreshAll();
}
