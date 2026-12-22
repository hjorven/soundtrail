/**
 * Leaving nothing behind, in every open tab. Deleting and disconnecting clear what is stored; other
 * tabs still hold it in memory and would write it back, so they are told to let go of it too.
 */
import { forgetSource, stopSaving } from "../../../app/query/cache";
import { EVENTS, emit } from "../../../shared/constants/events";
import { forgetArtWants } from "../../../shared/enrichment/art";
import { clearLookupResult, lookupState, stopLookup } from "../../../shared/enrichment/artists";
import { disconnect, fallbackSource, refreshStatsFm } from "../../../shared/providers/connections";
import { setDemo } from "../../../shared/providers/demo/demo-provider";
import { markPrivatePlays } from "../../../shared/providers/local/private-plays";
import { getSetting, onSettingChange, type ProviderId, setSetting } from "../../../shared/settings/registry";
import { clearImported, clearLookups, clearPictures, wipeEverything } from "../../../shared/storage/wipe";
import { startLookup } from "../components/genre-lookup";
import { refreshAll } from "../data";
import { dropOutcome, withoutImport } from "../import-store";
import { forgetPlaces } from "../route";

type Account = Exclude<ProviderId, "local" | "demo">;
type News =
	| { what: "deleted" }
	| { what: "disconnected"; id: Account }
	| { what: "reset" }
	| { what: "lookups" }
	| { what: "private" };

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("soundtrail-data");
// Node's channels keep a test run alive.
(channel as { unref?: () => void } | null)?.unref?.();
const tell = (news: News) => channel?.postMessage(news);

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
	refreshAll();
	tell({ what: "deleted" });
}

/** Disconnects an account and drops what was saved from it. */
export async function leaveAccount(id: Account): Promise<void> {
	disconnect(id);
	await forgetSource(id);
	await clearPictures();
	forgetPlaces();
	refreshAll();
	tell({ what: "disconnected", id });
}

/** Forgets genres and pictures found so far; the plays stay. */
export async function deleteLookups(): Promise<void> {
	await dropLookups();
	tell({ what: "lookups" });
}

async function dropLookups(): Promise<void> {
	await stopLookup();
	clearLookupResult();
	await clearLookups();
	refreshAll();
}

/** Counts plays from private sessions or leaves them out, in all tabs. */
export function countPrivateSessions(on: boolean): void {
	setSetting("countPrivate", on);
	tell({ what: "private" });
}

/** After every change of that setting, a restored backup included. Lookups under way may hold names that don't count any more: they start over from the plays that do. */
async function recountPrivate(): Promise<void> {
	const looking = lookupState().running;
	await stopLookup();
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
	if (news.what === "lookups") return dropLookups();
	if (news.what === "private") {
		emit(EVENTS.SETTINGS_CHANGED, { name: "countPrivate", value: getSetting("countPrivate") });
		return;
	}
	if (news.what === "deleted") {
		// This tab may have been looking up genres and covers for the plays: once more, now that it stopped.
		await stopLookup();
		clearLookupResult();
		await clearLookups();
		await forgetSource("local");
		dropOutcome();
	} else {
		await forgetSource(news.id);
		await clearPictures();
	}
	forgetPlaces();
	emit(EVENTS.SETTINGS_CHANGED, { name: "activeProvider", value: getSetting("activeProvider") });
	refreshAll();
}

/** Once per page load. */
export function startUpkeep(): void {
	channel?.addEventListener("message", (e: MessageEvent<News>) => void hear(e.data).catch(() => {}));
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
