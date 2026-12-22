/** Never fewer letters than this before or after a hyphen. */
const MIN_PART = 3;
/**
 * Shorter words fit into a line of the narrowest card, the first one beside its rank. They go to
 * the next line whole ("Tyler, The / Creator"), which reads better than a hyphen.
 */
const NAME = { first: 7, later: 10 };
/** Titles are read as they are written: only a word that is wider than an album card gets hyphens. */
const TITLE = { first: 13, later: 15 };
/** Letters in a row without a syllable to break at ("Zzzzzzzzzz"). */
const MAX_RUN = 6;
const SOFT_HYPHEN = "\u00ad";

const WORD = /[\p{Script=Latin}\p{Script=Cyrillic}\p{M}]+/gu;
// Letters that make one sound stay together.
const SOUND = /sch|ch|ck|ph|sh|th|qu|\p{L}\p{M}*/giu;
const isVowel = (s: string) => /^[aeiouyæœøıаеиоуыэюя]/i.test(s.normalize("NFD"));
const isUpper = (s: string) => /^\p{Lu}/u.test(s);

function softWord(word: string, at: number, min: typeof NAME): string {
	if (word.length < (at === 0 ? min.first : min.later)) return word;
	const sounds = word.match(SOUND) ?? [word];
	let out = "";
	let done = 0;
	let run = 0;
	let vowelBefore = false;
	sounds.forEach((s, i) => {
		const next = sounds[i + 1];
		const syllable = vowelBefore && !isVowel(s) && next !== undefined && isVowel(next);
		const inner = i > 0 && isUpper(s) && !isUpper(sounds[i - 1]);
		if (done >= MIN_PART && word.length - done >= MIN_PART && (syllable || inner || run >= MAX_RUN)) {
			out += SOFT_HYPHEN;
			run = 0;
		}
		out += s;
		done += s.length;
		run += s.length;
		vowelBefore ||= isVowel(s);
	});
	return out;
}

/**
 * A name that may break inside its long words, with a hyphen and never next to a single letter:
 * "AnnenMayKantereit" can end a line after "Annen", "May" or "Kan". Browsers only hyphenate
 * languages they have a dictionary for, and cut names at any letter otherwise. A last word of
 * one or two letters stays with the word before it.
 */
export const softName = (name: string): string => soft(name, NAME).replace(/ (\S{1,2})$/u, "\u00a0$1");

/** The same for an album title, where a hyphen is the last resort. */
export const softTitle = (title: string): string => soft(title, TITLE);

const soft = (text: string, min: typeof NAME): string =>
	text.replace(WORD, (word, at: number) => softWord(word, at, min));
