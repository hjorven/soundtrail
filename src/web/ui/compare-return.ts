/**
 * Someone opened a friend's compare link before their own plays were here. Remembered until they
 * have seen the comparison, so the end of an import can lead back to it, also days later when
 * Spotify's file has arrived. The link itself is kept by the Compare page.
 */
const KEY = "soundtrail:compare-waiting";

/** `name` is empty when the link carries none. */
export function friendWaits(name = ""): void {
	try {
		localStorage.setItem(KEY, name);
	} catch {
		// Private mode: the way back is Compare in the navigation.
	}
}

export function friendMet(): void {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// nothing was kept either
	}
}

/** The name of the friend whose link is waiting ("" without one), or null when none is. */
export function waitingFriend(): string | null {
	try {
		return localStorage.getItem(KEY);
	} catch {
		return null;
	}
}
