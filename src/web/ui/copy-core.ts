/** A list as plain text, to paste into a message or a note. */

export interface CopyLine {
	rank: number;
	name: string;
	artist?: string;
	/** "123 plays", "4 hr" or a share, as the page shows it. */
	value?: string | null;
}

/** `head`: what the list is; `foot`: where its numbers come from, and what is wrong with them. */
export function listText(head: (string | undefined)[], lines: CopyLine[], foot: (string | undefined)[]): string {
	const one = (s: string) => s.replace(/\s+/g, " ").trim();
	const rows = lines.map(({ rank, name, artist, value }) => {
		const by = artist && one(artist);
		return `${rank}. ${one(name)}${by ? ` – ${by}` : ""}${value ? ` (${one(value)})` : ""}`;
	});
	const line = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");
	return [line(head), "", ...rows, "", line(foot)].join("\n");
}
