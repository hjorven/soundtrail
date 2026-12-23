/** Share card: the festival lineup. */
import { softName } from "../components/soft-name";
import { characters, endLine, fit, font, type Palette } from "./canvas";

/** Width of a text at a weight and size, in px. */
export type Measure = (text: string, weight: number, size: number) => number;

/** One line of the bill: a name, several names with a dot between them, or a part of a long name. */
interface BillLine {
	names: string[];
	/** Baseline. */
	y: number;
	size: number;
	/** 0 is the headliner. */
	tier: number;
}

export interface Bill {
	lines: BillLine[];
	/** One strip per line of names, top to bottom; a name over several lines is one strip. */
	bands: [number, number][];
	/** How many names are on the bill. */
	shown: number;
}

const WEIGHTS = [900, 800, 700];
/** Each tier is at most this much of the one above, so the size always tells the rank. */
const STEP = 0.75;
/** The smallest type on the bill, on a card 1080 px wide: about 13 px on a phone. */
const SMALLEST = 36;
/** Space around the dot between two names, in em. */
const DOT_GAP = 0.9;
/** Line distances in em: close within one name, wider between names, so a wrapped name reads as one act. */
const INSIDE = 0.98;
const BETWEEN = 0.26;
/** A name shorter than this share of the line shouldn't stand alone. */
const LONELY = 0.45;
const ASCENT = 0.82;
const BLOCK = 1.04;

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** From this many letters on a word may be divided to be set larger. */
const LONG_WORD = 10;
/** Without a capital inside it takes more letters: a syllable is a worse place to divide a name. */
const VERY_LONG_WORD = 16;

/** The parts a long word may be divided into: "AnnenMay" and "Kantereit", or its syllables. */
function partsOf(word: string): { parts: string[]; syllables: boolean } {
	const whole = { parts: [word], syllables: false };
	if (word.length < LONG_WORD) return whole;
	const parts = word.split(/(?<=\p{Ll}{2})(?=\p{Lu}\p{Ll}{2})/u);
	if (parts.length > 1) return { parts, syllables: false };
	return word.length < VERY_LONG_WORD ? whole : { parts: softName(word).split("\u00ad"), syllables: true };
}

/** Where a word that doesn't fit into its line may be divided: after a hyphen of its own as well. */
const piecesOf = (word: string) => partsOf(word).parts.flatMap((part) => part.split(/(?<=-)/));

/** Words to lines of at most `max` px. Only a single word wider than that is divided, with a hyphen. */
function breakAt(name: string, max: number, width: (text: string) => number): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of name.split(" ")) {
		const next = line ? `${line} ${word}` : word;
		if (width(next) <= max) {
			line = next;
			continue;
		}
		if (line) lines.push(line);
		line = word;
		if (width(word) <= max) continue;
		const hyphen = CJK.test(word) ? "" : "-";
		line = "";
		const add = (piece: string, last: boolean) => {
			if (line && width(last ? line + piece : endLine(line + piece, hyphen)) > max) {
				lines.push(endLine(line, hyphen));
				line = "";
			}
			line += piece;
		};
		const parts = piecesOf(word);
		parts.forEach((part, i) => {
			const last = i === parts.length - 1;
			if (width(last ? part : endLine(part, hyphen)) <= max) add(part, last);
			else for (const c of characters(part)) add(c, false);
		});
	}
	if (line) lines.push(line);
	return lines;
}

/** A name in as few lines as fit, about equally long ("Godspeed You! / Black Emperor"). */
function breakName(name: string, max: number, width: (text: string) => number): string[] {
	let best = breakAt(name, max, width);
	if (best.length === 1) return best;
	const words = name.split(" ");
	const longest = Math.max(...words.map(width));
	// Narrower than its parts a word would be divided anywhere ("OneRe-" and "public").
	const parts = words.flatMap((word) =>
		piecesOf(word).map((part, i, all) => width(i < all.length - 1 ? endLine(part, "-") : part)),
	);
	const floor = longest <= max ? longest : Math.max(max / 2, ...parts.filter((w) => w <= max));
	for (let w = max * 0.96; w >= floor; w -= max * 0.04) {
		const lines = breakAt(name, w, width);
		if (lines.length > best.length) break;
		best = lines;
	}
	return best;
}

/** Names in their order on lines of similar length; a name wider than the line is its own block. */
function setTier(names: string[], size: number, bw: number, width: (text: string) => number): string[][][] {
	const gap = size * DOT_GAP;
	const widths = names.map(width);
	// best[i]: the cheapest way to set the first i names; empty space costs by its square.
	const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
	for (let i = 1; i <= names.length; i++) {
		best[i] = { cost: best[i - 1].cost + (widths[i - 1] > bw ? 0 : (1 - widths[i - 1] / bw) ** 2), from: i - 1 };
		let line = widths[i - 1];
		for (let j = i - 2; j >= 0; j--) {
			line += gap + widths[j];
			if (line > bw) break;
			const cost = best[j].cost + (1 - line / bw) ** 2;
			if (cost < best[i].cost) best[i] = { cost, from: j };
		}
	}
	const blocks: string[][][] = [];
	for (let i = names.length; i > 0; i = best[i].from) {
		const line = names.slice(best[i].from, i);
		blocks.unshift(line.length === 1 ? breakName(line[0], bw, width).map((part) => [part]) : [line]);
	}
	return blocks;
}

/**
 * The headliner's largest size: on more lines only where that makes it clearly larger. With `divide`
 * a line may also end inside a long word, so one word doesn't keep the whole bill small.
 */
function headSize(name: string, bw: number, cap: number, divide: boolean, width: (text: string) => number): number {
	const pieces = name.split(" ").flatMap((word) => {
		const { parts, syllables } = divide ? partsOf(word) : { parts: [word], syllables: false };
		// What follows the piece on its line, what it takes to end the line there, and how good a place that is.
		return parts.map((text, i) =>
			i < parts.length - 1
				? { text, after: "", end: "-", worth: syllables ? 0.8 : 1 }
				: { text, after: " ", end: "", worth: 1 },
		);
	});
	let size = 0;
	let score = 0;
	const at100 = (from: number, to: number) => {
		const line = pieces.slice(from, to - 1).reduce((text, x) => text + x.text + x.after, "");
		return width(line + pieces[to - 1].text + pieces[to - 1].end) || 1;
	};
	const visit = (from: number, lines: number, widest: number, worth: number) => {
		if (from === pieces.length) {
			const s = Math.min(cap, (bw / widest) * 100);
			const value = s * 0.8 ** (lines - 1) * worth;
			if (value > score) [score, size] = [value, s];
			return;
		}
		if (lines === 3) return;
		for (let to = from + 1; to <= pieces.length; to++)
			visit(to, lines + 1, Math.max(widest, at100(from, to)), worth * pieces[to - 1].worth);
	};
	visit(0, 0, 0, 1);
	return size;
}

/**
 * The bill for a box: the headliner fills the width, every tier below is at
 * most three quarters of the one above, and rows are balanced. If it is too
 * tall, all tiers shrink towards their smallest size; if that isn't enough,
 * names drop off the end. Up to five artists make two tiers, more make three.
 */
export function layoutLineup(all: string[], by: number, bw: number, bh: number, u: number, measure: Measure): Bill {
	const names = all.slice(0, 16);
	for (let shown = names.length; shown > 0; shown--) {
		const tiers = (
			shown <= 5
				? [names.slice(0, 1), names.slice(1, shown)]
				: [names.slice(0, 1), names.slice(1, 4), names.slice(4, shown)]
		).filter((tier) => tier.length);
		const caps = tiers.length === 3 ? [0.36, 0.16, 0.1] : [0.36, 0.2];
		const least = tiers.map((_, i) => (SMALLEST * u) / STEP ** (tiers.length - 1 - i));
		const most: number[] = [];
		tiers.forEach((tier, i) => {
			const width = (x: string) => measure(x, WEIGHTS[i], 100);
			const cap = i ? Math.min(caps[i] * bw, most[i - 1] * STEP) : caps[0] * bw;
			// A long word makes its tier smaller, but never smaller than the tier below may be.
			const word = Math.max(...tier.flatMap((x) => x.split(" ")).map(width), 1);
			const size = i ? Math.min(cap, (bw / word) * 100) : headSize(tier[0], bw, cap, bh > bw, width);
			most.push(Math.max(least[i], size));
		});
		for (let q = 1; q >= 0; q = q > 0 ? Math.max(0, q - 0.04) : -1) {
			const sizes = most.map((m, i) => Math.floor(least[i] + (m - least[i]) * q));
			const set = tiers.map((tier, i) => {
				const at = (size: number) => setTier(tier, size, bw, (x) => measure(x, WEIGHTS[i], size));
				if (i) sizes[i] = Math.min(sizes[i], Math.floor(sizes[i - 1] * STEP));
				const full = at(sizes[i]);
				if (tier.length === 1) return full;
				// A short name alone on its line: a little smaller it often has company.
				const alone = (blocks: string[][][]) =>
					blocks.filter(
						(b) =>
							b.length === 1 && b[0].length === 1 && measure(b[0][0], WEIGHTS[i], 100) < bw * LONELY * (100 / sizes[i]),
					).length;
				for (let k = 1; k >= 0.76; k -= 0.04) {
					const size = Math.floor(sizes[i] * k);
					if (size < Math.floor(least[i])) break;
					const blocks = at(size);
					if (alone(blocks)) continue;
					sizes[i] = size;
					return blocks;
				}
				return full;
			});
			const blockH = (block: string[][], size: number) => size * (BLOCK + (block.length - 1) * INSIDE);
			let height = 0;
			set.forEach((blocks, i) => {
				height += blocks.reduce((h, block) => h + blockH(block, sizes[i]), 0);
				height += (blocks.length - 1) * sizes[i] * BETWEEN + (i ? sizes[i] * 0.7 : 0);
			});
			if (height > bh && !(q === 0 && shown === 1)) continue;
			// Room to spare goes between the tiers first, then above and below.
			const spare = Math.max(0, bh - height);
			const extra = Math.min(spare / (tiers.length + 1), 80 * u);
			let y = by + (spare - extra * (tiers.length - 1)) / 2;
			const lines: BillLine[] = [];
			const edges: [number, number][] = [];
			set.forEach((blocks, i) => {
				const size = sizes[i];
				if (i) y += size * 0.7 + extra;
				blocks.forEach((block, b) => {
					if (b) y += size * BETWEEN;
					block.forEach((line, n) => {
						lines.push({ names: line, y: y + size * (ASCENT + n * INSIDE), size, tier: i });
					});
					edges.push([y, y + blockH(block, size)]);
					y += blockH(block, size);
				});
			});
			// The strips meet halfway between two blocks and reach a little past the box.
			const bands = edges.map(([top, bottom], i): [number, number] => [
				i ? (edges[i - 1][1] + top) / 2 : Math.min(by, top) - 24 * u,
				i < edges.length - 1 ? (bottom + edges[i + 1][0]) / 2 : Math.max(by + bh, bottom) + 24 * u,
			]);
			return { lines, bands, shown };
		}
	}
	return { lines: [], bands: [], shown: 0 };
}

/**
 * Draws the bill, centred like a festival poster, the trail's dots in the
 * accent between names. Returns its strips from the bottom up: that is the
 * order the names arrive in, the headliner last.
 */
export function drawLineup(
	ctx: CanvasRenderingContext2D,
	names: string[],
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	p: Palette,
): [number, number][] {
	const bill = layoutLineup(names, by, bw, bh, u, (text, weight, size) => {
		ctx.font = font(weight, size);
		return ctx.measureText(text).width;
	});
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	for (const { names: line, y, size, tier } of bill.lines) {
		ctx.font = font(WEIGHTS[tier], size);
		const gap = size * DOT_GAP;
		const widths = line.map((n) => Math.min(ctx.measureText(n).width, bw));
		let x = bx + (bw - widths.reduce((a, b) => a + b, 0) - gap * (line.length - 1)) / 2;
		line.forEach((n, i) => {
			ctx.fillStyle = tier ? p.fg : p.accent;
			ctx.fillText(fit(ctx, n, bw), x, y);
			x += widths[i];
			if (i === line.length - 1) return;
			ctx.fillStyle = p.accent;
			ctx.beginPath();
			ctx.arc(x + gap / 2, y - size * 0.33, Math.max(3, size * 0.08), 0, Math.PI * 2);
			ctx.fill();
			x += gap;
		});
	}
	return bill.bands.reverse();
}
