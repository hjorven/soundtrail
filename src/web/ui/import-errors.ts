/** What goes wrong with an import, in words that say what to do next. */
import { t, tn } from "../../shared/i18n/i18n";
import { ImportFormatError, type LeftOut } from "../../shared/io/formats";
import { ImportStoppedError, NothingImportedError } from "../../shared/io/import";
import { num } from "./components/format";

/** Why an import was stopped on purpose. */
export class StopRequest extends Error {
	constructor(readonly by: "user" | "delete") {
		super(`Import stopped by ${by}`);
		this.name = "StopRequest";
	}
}

/**
 * full: no room left. blocked: cookies and site data are switched off for this page.
 * unreadable: the browser has a database for us but can't open or use it.
 */
export type StorageProblem = "full" | "blocked" | "unreadable";

/** With site data blocked, even looking at localStorage throws (Chrome, Firefox and Safari). */
function siteDataBlocked(): boolean {
	try {
		return !window.localStorage;
	} catch {
		return true;
	}
}

/** Browsers name the same failure differently, so this goes by the name first and the words second. */
export function storageProblem(err: unknown): StorageProblem | null {
	const { name = "", message = "" } = (err ?? {}) as { name?: string; message?: string };
	if (/quota/i.test(name) || /quota|disk is full|not enough space/i.test(message)) return "full";
	if (name === "SecurityError" || siteDataBlocked()) return "blocked";
	if (err instanceof DOMException || /blocked by another connection/.test(message)) return "unreadable";
	return null;
}

export function storageProblemText(kind: StorageProblem): string {
	switch (kind) {
		case "full":
			return t("This browser has no storage space left. Free up some space, then import the file again.");
		case "blocked":
			return t(
				"This browser doesn't let Soundtrail save anything. Allow cookies and site data for this page, then reload it.",
			);
		case "unreadable":
			return t(
				"The browser can't open its storage right now. Close other Soundtrail tabs and reload the page. If that doesn't help, restart the browser.",
			);
	}
}

/** The sentence for an import that failed or ended early, with what was saved until then. */
export function importErrorText(err: unknown): string {
	if (err instanceof ImportFormatError || err instanceof NothingImportedError) return err.message;
	const stopped = err instanceof ImportStoppedError ? err : null;
	const cause = stopped ? stopped.cause : err;
	if (cause instanceof StopRequest && cause.by === "delete")
		return t("The import was stopped because the imported plays were deleted.");
	const problem = storageProblem(cause);
	const why =
		cause instanceof StopRequest
			? t("Import stopped.")
			: problem
				? storageProblemText(problem)
				: t("The import didn't finish. Reload the page and import the file again.");
	const plays = stopped ? stopped.result.imported - stopped.result.skips : 0;
	if (plays === 0) return why;
	const saved = tn(
		plays,
		"{n} play was saved before that. The next import skips it and adds the rest.",
		"{n} plays were saved before that. The next import skips them and adds the rest.",
		num(plays),
	);
	return `${why} ${saved}`;
}

/** "3 podcasts, 100 entries with 0 s": what was left out on purpose, by reason. */
export function leftOutText(left: LeftOut): string {
	const { podcast = 0, audiobook = 0, video = 0, silent = 0, untitled = 0 } = left;
	return [
		podcast && tn(podcast, "{n} podcast", "{n} podcasts", num(podcast)),
		audiobook && tn(audiobook, "{n} from an audiobook", "{n} from audiobooks", num(audiobook)),
		video && tn(video, "{n} video", "{n} videos", num(video)),
		silent && tn(silent, "{n} entry with 0 s", "{n} entries with 0 s", num(silent)),
		untitled && tn(untitled, "{n} entry without a title", "{n} entries without a title", num(untitled)),
	]
		.filter(Boolean)
		.join(", ");
}

/** Why a single entry couldn't be read, from the codes of `cleanEvent`. */
export function entryProblemText(code: string): string {
	if (code.startsWith("start time")) return t("date missing or impossible");
	if (code.startsWith("missing track")) return t("song or artist missing");
	if (code.startsWith("invalid played")) return t("listening time missing or impossible");
	if (code.startsWith("invalid")) return t("unknown song id");
	return t("not a play");
}
