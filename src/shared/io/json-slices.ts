/**
 * JSON.parse for big history files, in slices. A 100 MB file parsed in one go freezes the page
 * for a second or more, so the long list in it (the file itself, or the "events" of a backup)
 * is cut between its entries and read piece by piece. The result is the same as JSON.parse.
 */
import type { Pacer } from "./pause";

const SLICE_CHARS = 512 * 1024;

export class TooManyEntriesError extends Error {}

const broken = () => new SyntaxError("Invalid JSON");
const isSpace = (c: number) => c === 32 || c === 10 || c === 13 || c === 9;

const skipSpace = (s: string, i: number): number => {
	while (i < s.length && isSpace(s.charCodeAt(i))) i++;
	return i;
};

/** Index after the string that opens at `i`. */
function stringEnd(s: string, i: number): number {
	for (let end = s.indexOf('"', i + 1); end >= 0; end = s.indexOf('"', end + 1)) {
		let slashes = 0;
		while (s.charCodeAt(end - 1 - slashes) === 92) slashes++;
		if (slashes % 2 === 0) return end + 1;
	}
	throw broken();
}

/** The entries of the list that opens at `open`, and the index after its closing bracket. */
async function readList(s: string, open: number, max: number, pause: Pacer): Promise<{ list: unknown[]; end: number }> {
	const list: unknown[] = [];
	let from = open + 1;
	let depth = 0;
	const take = (to: number) => {
		const part = JSON.parse(`[${s.slice(from, to)}]`) as unknown[];
		// Between two commas there has to be an entry; only a list without any is empty.
		if (part.length === 0 && (from !== open + 1 || s[to] !== "]")) throw broken();
		for (const x of part) list.push(x);
		if (list.length > max) throw new TooManyEntriesError();
		from = to + 1;
	};
	let check = open + SLICE_CHARS;
	for (let i = open + 1; i < s.length; i++) {
		// Also inside an entry, or a file made of one endless entry would hold up the page.
		if (i > check) {
			check = i + SLICE_CHARS;
			if (pause.due()) await pause.now();
		}
		const c = s.charCodeAt(i);
		if (c === 34) i = stringEnd(s, i) - 1;
		else if (c === 123 || c === 91) depth++;
		else if (c === 44 && depth === 0) {
			if (i - from < SLICE_CHARS) continue;
			take(i);
		} else if (c === 125 || c === 93) {
			if (depth-- > 0) continue;
			if (c !== 93) throw broken();
			take(i);
			return { list, end: i + 1 };
		}
	}
	throw broken();
}

/** Where the list of a top-level "events" field opens, or -1. */
function eventsAt(s: string, start: number): number {
	let depth = 0;
	for (let i = start; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c === 34) {
			const end = stringEnd(s, i);
			if (depth === 1 && s.slice(i, end) === '"events"') {
				const colon = skipSpace(s, end);
				const value = skipSpace(s, colon + 1);
				if (s[colon] === ":" && s[value] === "[") return value;
			}
			i = end - 1;
		} else if (c === 123 || c === 91) depth++;
		else if (c === 125 || c === 93) depth--;
	}
	return -1;
}

/** Throws a SyntaxError like JSON.parse, or TooManyEntriesError for a list of more than `max` entries. */
export async function parseJson(text: string, max: number, pause: Pacer): Promise<unknown> {
	const start = skipSpace(text, 0);
	const open = text[start] === "[" ? start : text[start] === "{" ? eventsAt(text, start) : -1;
	if (open < 0) return JSON.parse(text);
	const { list, end } = await readList(text, open, max, pause);
	if (open === start) {
		if (skipSpace(text, end) < text.length) throw broken();
		return list;
	}
	const rest = JSON.parse(`${text.slice(0, open)}[]${text.slice(end)}`) as Record<string, unknown>;
	rest.events = list;
	return rest;
}
