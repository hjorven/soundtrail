/** Which "What's new" was seen last. Only the date of the newest entry is needed outside of Settings. */
const KEY = "soundtrail:news-seen";

/** The day of the newest entry in sources/news.tsx; test/news.test.ts compares them. */
export const NEWEST = "2026-12-26";

export function markNewsSeen(): void {
	try {
		localStorage.setItem(KEY, NEWEST);
	} catch {
		// Without storage the mark is simply there again next time.
	}
}

/** Whether something came in since the last look. Whoever is here for the first time has missed nothing. */
export function hasNews(): boolean {
	try {
		const seen = localStorage.getItem(KEY);
		if (seen !== null) return seen < NEWEST;
		markNewsSeen();
	} catch {
		// Not known: no mark.
	}
	return false;
}
