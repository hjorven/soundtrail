/**
 * The one character that stands for a name without a picture: its first letter or digit, so
 * "(I Can't Get No)" gives I and "🔥 Band" gives B. A name without any ("!!!", an emoji) gives
 * its first whole character, never half of one.
 */
export function initial(name: string): string {
	const text = name.normalize("NFC").trim();
	const first = /[\p{L}\p{N}]\p{M}*/u.exec(text)?.[0];
	if (!first) return firstWhole(text);
	const upper = first.toLocaleUpperCase();
	// "ß" would become "SS".
	return [...upper].length > [...first].length ? first : upper;
}

function firstWhole(text: string): string {
	// A flag or a family is several code points, but one character to the eye.
	if (typeof Intl.Segmenter === "function")
		for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) return segment;
	return [...text][0] ?? "";
}
