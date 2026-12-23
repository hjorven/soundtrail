/**
 * Files dropped anywhere on the page are imported, folders included. One set of listeners on the
 * window, before any page sees the event: without them the browser opens a file that lands next
 * to a drop box, and the app is gone.
 */
import { useEffect, useSyncExternalStore } from "react";
import { t } from "../../shared/i18n/i18n";
import { refuseImport, startImport } from "./import-store";
import { navigate } from "./route";

/** Files are being dragged over the page right now. */
let over = false;
/** An account is being checked: an import would run into it. */
let held = false;
const subs = new Set<() => void>();

function setOver(next: boolean): void {
	if (over === next) return;
	over = next;
	for (const fn of subs) fn();
}

export const useDragOver = (): boolean =>
	useSyncExternalStore(
		(fn) => {
			subs.add(fn);
			return () => subs.delete(fn);
		},
		() => over,
	);

/** Takes no files while `on`. The browser still doesn't open them. */
export function holdDrops(on: boolean): void {
	held = on;
	if (on) setOver(false);
}

const DATA_FILE = /\.(json|csv|zip)(\.txt)?$/i;
/** Some programs save it as ".json.txt", and a copy is called "Copy of ..."; the import reads that, too. */
const HISTORY_FILE = /(Streaming_?History|endsong_)[^/]*\.json[^/]*$/i;
const JSON_FILE = /\.json(\.txt)?$/i;
/** A folder that was dropped by mistake can hold a whole disk. */
const MAX_ENTRIES = 5000;

/**
 * What a folder has to offer: Spotify's history files and every other .json, which may be a renamed
 * one (the report names those that aren't), or else everything that could be a history.
 */
export function historyIn(files: File[]): File[] {
	// macOS puts a "._name.json" beside files on foreign disks.
	const seen = files.filter((f) => !f.name.startsWith("."));
	const data = seen.filter((f) => DATA_FILE.test(f.name));
	const history = seen.filter((f) => HISTORY_FILE.test(f.name) || JSON_FILE.test(f.name));
	return (seen.some((f) => HISTORY_FILE.test(f.name)) ? history : data).sort((a, b) => a.name.localeCompare(b.name));
}

/** Every file in a folder and the folders inside it, or null when there are too many. What can't be opened is left out. */
export async function filesIn(folder: FileSystemDirectoryEntry): Promise<File[] | null> {
	const files: File[] = [];
	const folders = [folder];
	let seen = 0;
	for (let next = folders.shift(); next; next = folders.shift()) {
		const reader = next.createReader();
		for (;;) {
			// A folder comes in parts (Chrome: 100 at a time); an empty part is the end.
			const part = await new Promise<FileSystemEntry[]>((done) => reader.readEntries(done, () => done([])));
			if (part.length === 0) break;
			seen += part.length;
			// What was found so far could be half a history, and nobody would notice.
			if (seen > MAX_ENTRIES) return null;
			for (const entry of part) {
				if (entry.isDirectory) folders.push(entry as FileSystemDirectoryEntry);
				else {
					const file = await new Promise<File | null>((done) =>
						(entry as FileSystemFileEntry).file(done, () => done(null)),
					);
					if (file) files.push(file);
				}
			}
		}
	}
	return files;
}

async function take(data: DataTransfer): Promise<void> {
	// Read before the first pause: the browser empties the list when the event is over.
	const items = [...data.items]
		.filter((i) => i.kind === "file")
		.map((i) => ({ entry: i.webkitGetAsEntry?.() ?? null, file: i.getAsFile() }));
	if (items.length === 0) return;
	// A page with its own import shows how it goes. From everywhere else, open the one that does.
	if (!document.querySelector(".connect, .drop-zone")) navigate("#/sources?add=import");
	const files: File[] = [];
	let empty = "";
	for (const { entry, file } of items) {
		if (entry?.isDirectory) {
			const all = await filesIn(entry as FileSystemDirectoryEntry);
			if (!all)
				return refuseImport(
					t("The folder “{folder}” holds too many files to search. Drop only the folder from Spotify's zip.", {
						folder: entry.name,
					}),
				);
			const found = historyIn(all);
			files.push(...found);
			if (found.length === 0) empty ||= entry.name;
		} else if (file) files.push(file);
	}
	if (files.length > 0) return startImport(files);
	refuseImport(t("There is no zip, JSON or CSV file in the folder “{folder}”.", { folder: empty }));
}

/** Listens for files on the whole window and says that letting go imports them. */
export function DropZone() {
	useEffect(() => {
		// A picture dragged from the page itself also counts as a file.
		let own = false;
		let timer = 0;
		const gone = (ms: number) => {
			clearTimeout(timer);
			timer = window.setTimeout(() => setOver(false), ms);
		};
		const hasFiles = (e: DragEvent) => !own && !!e.dataTransfer?.types.includes("Files");
		const onStart = () => {
			own = true;
		};
		const onEnd = () => {
			own = false;
		};
		// A dragged link that vanishes with its page never says that the drag is over. While something is
		// dragged there are no pointer events, so the next one without a pressed button says it.
		const onPointer = (e: PointerEvent) => {
			if (e.buttons === 0) own = false;
		};
		const onOver = (e: DragEvent) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			e.stopPropagation();
			if (e.dataTransfer) e.dataTransfer.dropEffect = held ? "none" : "copy";
			if (held) return;
			setOver(true);
			// Comes again and again while the files are over the page, even when they rest.
			gone(1000);
		};
		const onLeave = (e: DragEvent) => {
			if (!hasFiles(e)) return;
			e.stopPropagation();
			// Without a next element the pointer left the window. Safari never names one, but goes on with dragover.
			if (!e.relatedTarget) gone(80);
		};
		const onDrop = (e: DragEvent) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			e.stopPropagation();
			clearTimeout(timer);
			setOver(false);
			if (e.dataTransfer && !held) void take(e.dataTransfer);
		};
		const on = { capture: true };
		window.addEventListener("dragstart", onStart, on);
		window.addEventListener("dragend", onEnd, on);
		window.addEventListener("pointermove", onPointer, on);
		window.addEventListener("dragenter", onOver, on);
		window.addEventListener("dragover", onOver, on);
		window.addEventListener("dragleave", onLeave, on);
		window.addEventListener("drop", onDrop, on);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("dragstart", onStart, on);
			window.removeEventListener("dragend", onEnd, on);
			window.removeEventListener("pointermove", onPointer, on);
			window.removeEventListener("dragenter", onOver, on);
			window.removeEventListener("dragover", onOver, on);
			window.removeEventListener("dragleave", onLeave, on);
			window.removeEventListener("drop", onDrop, on);
		};
	}, []);
	if (!useDragOver()) return null;
	return (
		<div className="drop-over" aria-hidden="true">
			<p>{t("Let go to import")}</p>
		</div>
	);
}
