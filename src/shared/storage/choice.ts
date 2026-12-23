/**
 * One choice of the user in localStorage. What can't be saved (site data blocked, storage full) still
 * holds until the page is closed: a switch that jumps back, or that says "off" while the app goes on
 * as if it were on, would be worse.
 */
const unsaved = new Map<string, { value: string | null; over: string | null }>();

function stored(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function readChoiceAt(key: string): string | null {
	const now = stored(key);
	const mine = unsaved.get(key);
	if (!mine) return now;
	if (now === mine.over) return mine.value;
	// Something newer was saved since, here or in another tab.
	unsaved.delete(key);
	return now;
}

/** null removes the key. */
export function writeChoiceAt(key: string, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
		unsaved.delete(key);
	} catch {
		unsaved.set(key, { value, over: stored(key) });
	}
}
