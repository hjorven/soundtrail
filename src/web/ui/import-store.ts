/**
 * The one import of the whole app. It runs outside the pages, so changing the page neither
 * stops it nor loses its progress or its result. Only one runs at a time, in all tabs
 * together: the duplicate check reads what is stored before it writes, and two at once
 * would store the same plays twice.
 */
import { useSyncExternalStore } from "react";
import { enrichArtists } from "../../shared/enrichment/artists";
import { t, tn } from "../../shared/i18n/i18n";
import type { LeftOut, LeftOutKind } from "../../shared/io/formats";
import {
	type ImportProgress,
	type ImportResult,
	ImportStoppedError,
	importFiles,
	NothingImportedError,
} from "../../shared/io/import";
import { isDemoOn, setDemo } from "../../shared/providers/demo/demo-provider";
import { markPrivatePlays } from "../../shared/providers/local/private-plays";
import { activeProviderId, isConnected } from "../../shared/providers/registry";
import { getSetting, setSetting } from "../../shared/settings/registry";
import { openChannel } from "../../shared/storage/channel";
import { afterBackup } from "./backup";
import { num } from "./components/format";
import { refreshAll } from "./data";
import { importErrorText, leftOutText, StopRequest } from "./import-errors";
import { followYears, NO_YEARS, type YearsRead } from "./import-years";
import { limitText } from "./play-limit";
import { holdUpdate } from "./shell/hold-update";

export interface ImportOutcome {
	/** Two imports can end with the same words; this tells them apart. */
	id: number;
	/** "part": plays came in, but not everything that was in the files. */
	tone: "ok" | "part" | "error";
	text: string;
	/** `text` without the number of new plays, for where that stands big above it. */
	rest?: string;
	/** Plays this import added. */
	added: number;
	/** The file was a Spotify export, so the Data trail page has something to show. */
	trail: boolean;
	/** What became of each file. Null when the import ended early. */
	result: ImportResult | null;
}

type Ending = Omit<ImportOutcome, "id">;
let endings = 0;
const ended = (how: Ending): ImportOutcome => ({ id: ++endings, ...how });

/** Plays this import added that don't count, because private sessions are left out; "" when all do. */
export function privateText(o: ImportOutcome | null, counts: boolean): string {
	const n = o?.result?.privatePlays ?? 0;
	if (counts || n === 0) return "";
	return tn(
		n,
		"{n} of the new plays is from a private session and doesn't count.",
		"{n} of the new plays are from private sessions and don't count.",
		num(n),
	);
}

export interface ImportState {
	busy: boolean;
	progress: ImportProgress | null;
	years: YearsRead;
	outcome: ImportOutcome | null;
	/** The outcome was on screen, so no other page has to mention it. */
	seen: boolean;
	/** Another file was picked while this import runs. */
	refused: boolean;
}

let state: ImportState = { busy: false, progress: null, years: NO_YEARS, outcome: null, seen: false, refused: false };
const subs = new Set<() => void>();

function set(next: Partial<ImportState>): void {
	state = { ...state, ...next };
	for (const fn of subs) fn();
}

export const importState = (): ImportState => state;
export const useImportState = (): ImportState =>
	useSyncExternalStore((fn) => {
		subs.add(fn);
		return () => subs.delete(fn);
	}, importState);

export function markSeen(): void {
	if (state.outcome && !state.seen) set({ seen: true });
}

const LOCK = "soundtrail-import";
let running: AbortController | null = null;

/** Runs `fn` with the lock all tabs share, or `fn(false)` while another tab has it. */
function withImportLock<T>(fn: (mine: boolean) => Promise<T>): Promise<T> {
	if (typeof navigator === "undefined" || !navigator.locks) return fn(true);
	return navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => fn(lock !== null)) as Promise<T>;
}

/** Every message on it stops a running import. */
const channel = () => openChannel(LOCK);

const listeners = new Set<() => void>();
/** Calls `fn` when an import of this tab has changed what is stored. */
export function onImported(fn: () => void): void {
	listeners.add(fn);
}

/** "history.json", or "history.json (and 11 more)": a list of names would fill a phone. */
const fileNames = (files: File[]): string =>
	files.length === 1 ? files[0].name : t("{file} (and {n} more)", { file: files[0].name, n: num(files.length - 1) });

const failedFiles = (r: ImportResult): number => r.files.filter((f) => f.status === "failed").length;

/** Why entries were left out, over all files. */
function leftOutOf(r: ImportResult): LeftOut {
	const sum: LeftOut = {};
	for (const f of r.files)
		for (const [kind, n] of Object.entries(f.leftOut ?? {}) as [LeftOutKind, number][])
			sum[kind] = (sum[kind] ?? 0) + n;
	return sum;
}

function outcomeOf(r: ImportResult, files: File[]): Ending {
	const plays = r.imported - r.skips;
	const secs = limitText(r.limits);
	const base = { added: plays, trail: r.trail, result: r };
	if (plays === 0 && r.duplicates === 0) {
		const file = fileNames(files);
		if (r.trail && r.skips === 0 && r.ignored === 0)
			// A backup of an export without music.
			return { ...base, tone: "ok", text: t("{file} holds no plays. Its data trail is here now.", { file }) };
		const left = leftOutOf(r);
		const text =
			r.skips > 0
				? // Only very short entries: stored as skips, but there is nothing to show.
					secs
					? t("{file} only has entries under {s} s. Those count as skips, so there are no plays to show.", {
							file,
							s: secs,
						})
					: t("{file} only has skips, so there are no plays to show.", { file })
				: r.ignored > 0
					? // The file was read, but there is nothing to count.
						left.silent || left.untitled
						? t(
								"{file} has nothing that counts as a play: {list}. Pick every Streaming_History_Audio file or the whole zip.",
								{
									file,
									list: leftOutText(left),
								},
							)
						: t(
								"{file} has no music plays, only podcasts, audiobooks or videos. Pick the Streaming_History_Audio files or the whole zip.",
								{ file },
							)
					: t("No plays found in {file}. Pick the zip from Spotify or a backup file.", { file });
		return { ...base, tone: "error", text };
	}
	const parts = [tn(plays, "Added {n} play", "Added {n} plays", num(plays))];
	if (r.skips)
		parts.push(
			!secs
				? tn(r.skips, "{n} skip not counted", "{n} skips not counted", num(r.skips))
				: r.skips === 1
					? t("{n} skip under {s} s not counted", { n: num(r.skips), s: secs })
					: t("{n} skips under {s} s not counted", { n: num(r.skips), s: secs }),
		);
	if (r.duplicates)
		parts.push(tn(r.duplicates, "{n} entry was already there", "{n} entries were already there", num(r.duplicates)));
	const failed = failedFiles(r);
	// A broken file counts as one error in the total, but it can be a whole year.
	const entries = r.files.reduce((sum, f) => sum + f.errors, 0);
	if (failed) parts.push(tn(failed, "{n} file couldn't be read", "{n} files couldn't be read", num(failed)));
	if (entries) parts.push(tn(entries, "{n} entry couldn't be read", "{n} entries couldn't be read", num(entries)));
	if (r.trailFailed) parts.push(t("The data trail couldn't be saved"));
	if (r.trailUnread === "all") parts.push(t("The data trail in the backup couldn't be read"));
	else if (r.trailUnread)
		parts.push(
			tn(
				r.trailUnread,
				"{n} entry of the data trail couldn't be read",
				"{n} entries of the data trail couldn't be read",
				num(r.trailUnread),
			),
		);
	const rest = parts.length > 1 ? `${parts.slice(1).join(". ")}.` : "";
	return {
		...base,
		tone: failed || entries || r.trailFailed || r.trailUnread ? "part" : "ok",
		text: `${parts.join(". ")}.`,
		rest,
	};
}

/** Makes the import the source, unless another one was picked while it ran or an account is in use. */
function showPlays(before: string): void {
	const now = activeProviderId();
	if (now !== before || (now !== "demo" && now !== "local")) return;
	if (isDemoOn()) setDemo(false);
	setSetting("activeProvider", "local");
}

async function run(files: File[], signal: AbortSignal): Promise<Ending> {
	const before = activeProviderId();
	try {
		const r = await importFiles(files, {
			signal,
			onProgress: (p) => set({ progress: p, years: followYears(state.years, p.step, p.file) }),
		});
		// Plays that were here already learn from the new files whether they were private.
		if (r.trail) await markPrivatePlays(true).catch(() => 0);
		if (r.imported > 0 || r.duplicates > 0) showPlays(before);
		if (r.imported > 0 && (getSetting("genresViaStatsFm") || isConnected("statsfm")))
			void enrichArtists().then(refreshAll, () => {});
		return outcomeOf(r, files);
	} catch (err) {
		const r = err instanceof ImportStoppedError ? err.result : null;
		const deleted = signal.reason instanceof StopRequest && signal.reason.by === "delete";
		const added = r && !deleted ? r.imported - r.skips : 0;
		if (added > 0) showPlays(before);
		return {
			tone: "error",
			text: importErrorText(err),
			added,
			trail: false,
			result: err instanceof NothingImportedError ? err.result : null,
		};
	}
}

/**
 * Imports one file or several (Safari unpacks the zip into its JSON files), reported as one.
 * Resolves when it is over; how it went is in the state.
 */
export async function startImport(input: File | FileList | File[] | null | undefined): Promise<void> {
	const files = input instanceof File ? [input] : [...(input ?? [])];
	if (files.length === 0) return;
	if (state.busy) return set({ refused: true });
	set({ busy: true, progress: null, years: NO_YEARS, outcome: null, seen: false, refused: false });
	const failed = (text: string): Ending => ({ tone: "error", text, added: 0, trail: false, result: null });
	const release = holdUpdate();
	const mine = new AbortController();
	running = mine;
	// Deleting the plays in another tab stops this import too.
	const others = channel();
	others?.addEventListener("message", () => mine.abort(new StopRequest("delete")));
	const how = await withImportLock(async (free) =>
		free
			? run(files, mine.signal)
			: failed(t("Another Soundtrail tab is importing right now. Wait until it's done, then pick the file again.")),
	).catch((err) => failed(importErrorText(err)));
	others?.close();
	running = null;
	const outcome = ended(how);
	set({ busy: false, progress: null, outcome, refused: false });
	release();
	refreshAll();
	if (outcome.added > 0 || outcome.tone !== "error") for (const fn of listeners) fn();
}

/** What was dropped holds nothing to import. */
export function refuseImport(text: string): void {
	if (state.busy) {
		set({ refused: true });
		return;
	}
	const outcome = ended({ tone: "error", text, added: 0, trail: false, result: null });
	set({ outcome, seen: false, refused: false });
}

export function stopImport(): void {
	running?.abort(new StopRequest("user"));
}

/**
 * Stops a running import, in whichever tab, and runs `fn` once nothing is being written any
 * more: for deleting the plays. A backup under way is finished first. No import starts until `fn` is done.
 */
export async function withoutImport(work: () => Promise<void>): Promise<void> {
	const fn = () => afterBackup(work);
	running?.abort(new StopRequest("delete"));
	const others = channel();
	others?.postMessage("stop");
	others?.close();
	let started = false;
	const once = () => {
		started = true;
		return fn();
	};
	try {
		if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request(LOCK, once);
		else await once();
	} catch (err) {
		// Where the browser refuses the lock it refuses it to an import as well.
		if (started) throw err;
		await fn();
	}
	// What the last import brought is gone.
	dropOutcome();
}

/** The report of an import whose plays were deleted, here or in another tab. */
export function dropOutcome(): void {
	if (!state.busy && state.outcome?.result) set({ outcome: null });
}

/** Set when the stored plays couldn't be counted, so an unreadable history doesn't pass for an empty one. */
let countError: unknown = null;
export function setCountError(err: unknown): void {
	if (countError === err) return;
	countError = err;
	for (const fn of subs) fn();
}
export const useCountError = (): unknown =>
	useSyncExternalStore(
		(fn) => {
			subs.add(fn);
			return () => subs.delete(fn);
		},
		() => countError,
	);
