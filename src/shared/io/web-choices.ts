/**
 * What the web app remembers outside the settings registry and a backup carries too: animations,
 * sound and who you last compared with. The pages own these keys (fx/motion.tsx, sound.ts,
 * compare.tsx); each is a plain string.
 */
export const CHOICES = {
	motion: { key: "soundtrail:motion", standard: "on", ok: /^(on|off)$/ },
	sound: { key: "soundtrail:sound", standard: "off", ok: /^(on|off)$/ },
	/** "lb:name", "me:period~period" or the code of a link (readPartner in compare-core.ts reads it). */
	compareWith: {
		key: "soundtrail:compare-with",
		standard: "",
		ok: /^(lb:[^\s/?#]{1,100}|me:[^~\s]{1,60}~[^~\s]{1,60}|[\w-]{1,20000})$/,
	},
} as const;

export type ChoiceName = keyof typeof CHOICES;
export const CHOICE_NAMES = Object.keys(CHOICES) as ChoiceName[];
export const isChoice = (name: string): name is ChoiceName => Object.hasOwn(CHOICES, name);

/** What is stored here, or null when nothing was chosen. */
export function readChoice(name: ChoiceName): string | null {
	try {
		return localStorage.getItem(CHOICES[name].key);
	} catch {
		return null;
	}
}

export function writeChoice(name: ChoiceName, value: string): void {
	const { key } = CHOICES[name];
	try {
		localStorage.setItem(key, value);
	} catch {
		// Storage full: it stays as it was.
	}
	// The switches listen for an event with the name of their key.
	window.dispatchEvent(new Event(key));
}

/** Opening Compare asks ListenBrainz about this name. */
export const asksListenBrainz = (partner: unknown): partner is string =>
	typeof partner === "string" && partner.startsWith("lb:");
