/** One share card on a canvas: header, title, footer, and the content by kind. */
import { formatShare, genreTitle } from "../../../app/format";
import { t } from "../../../shared/i18n/i18n";
import { toneOf } from "../data";
import type { Persona } from "../insights";
import { periodInside } from "../period-words";
import { characters, clamp, creditOf, fit, font, logo, NIGHT, palette, pictureOf, wrap } from "./canvas";
import { drawGlance, type Glance } from "./card-glance";
import { drawLineup } from "./card-lineup";
import { drawGenres, drawRows } from "./card-lists";
import { drawMemory, type Memory, memoryInWords } from "./card-memory";
import { drawFacts, drawTotal } from "./card-numbers";
import { drawPersona } from "./card-persona";
import { drawReceipt, type Print, type Receipt } from "./card-receipt";
import { drawTour, type Tour } from "./card-tour";
import { type Box, figureKey } from "./persona-figure";

export type Format = "story" | "square" | "wide";
export type Theme = "night" | "mint" | "colour";

export const SIZES: Record<Format, [number, number]> = { story: [1080, 1920], square: [1080, 1080], wide: [1600, 900] };

/** Night is too dark for a slot on the Night card: the app's line colour. */
const SLOT_ON_NIGHT = "#2b312d";

interface Row {
	rank: number;
	name: string;
	sub?: string;
	value?: string;
	image?: string;
	round?: boolean;
}

export interface Card {
	title: string;
	kicker: string;
	footer: string;
	/** Whose colour "Your colour" is: the top artist, track, album or genre. Without it, the first entry. */
	colourOf?: string;
	rows?: Row[];
	/** Without a share only the order is known. */
	genres?: { name: string; share?: number }[];
	/** What the picture and its caption have to say about their numbers: not every artist counted yet. */
	gap?: string;
	numbers?: { big: string; bigLabel: string; facts: [string, string][] };
	/** Festival-bill layout: the top artist headlines, then two smaller tiers. */
	lineup?: string[];
	persona?: Persona;
	/** On an empty card: what is missing, where a longer period wouldn't help. */
	why?: string;
	/** The period on one picture: top artist, three tracks, time and busiest hour. */
	glance?: Glance;
	/** A till receipt: top tracks as line items, totals underneath. */
	receipt?: Receipt;
	/** A calendar year, month by month: the top artist of each. */
	tour?: Tour;
	/** One day of an earlier year: its top song, its hours and its total. */
	memory?: Memory;
}

/** Where one ranked entry stands; `at` is the height of its number. */
export interface Place {
	x: number;
	y: number;
	w: number;
	h: number;
	at: number;
}

/** A ranked list, first place first, so the video can count down to it along a trail. */
export interface Countdown {
	places: Place[];
	dot: string;
	ring: string;
	/** Size unit: 1 on a card 1080 px wide. */
	u: number;
}

/** The strip of one piece: top and bottom, with left and right where pieces stand side by side. */
export type Band = [top: number, bottom: number, left?: number, right?: number];

/** Where the content sits on the card, so the video can bring it in piece by piece. */
export interface CardBox {
	x: number;
	y: number;
	w: number;
	h: number;
	/** How many pieces (rows, bars, items) the content has; the video reveals one band per piece. */
	pieces: number;
	/** The pieces' exact strips (top, bottom) where the layout knows them, in the order they arrive; otherwise equal bands. */
	bands?: Band[];
	/** How far a band rises, as a share of its height, where a longer way would cut into its letters. */
	lift?: number;
	/** The receipt slip, so it can be printed line by line instead of rising in bands. */
	print?: Print;
	/** Ranked lists: the places, for the countdown. */
	countdown?: Countdown;
	/** The listening type's figure, outside the bands: draws as much of itself as `progress` (0..1) says. */
	figure?: (ctx: CanvasRenderingContext2D, progress: number) => void;
	bg: string;
}

/** Every picture on the card. */
export const pictureUrls = (card: Card): (string | undefined)[] =>
	card.glance
		? [card.glance.artist.image]
		: card.memory
			? [card.memory.song.image]
			: (card.rows?.map((r) => r.image) ?? []);

/** Everything the card shows, in words: the preview's text alternative. */
export function describe(card: Card): string {
	const list = (parts: (string | undefined)[]) => parts.filter(Boolean).join(", ");
	const fact = ([label, value]: [string, string]) => `${label}: ${value}`;
	const body: string[] = [];
	for (const r of card.rows ?? []) body.push(`${r.rank}. ${list([r.name, r.sub, r.value])}`);
	card.genres?.forEach((g, i) => {
		body.push(
			g.share === undefined ? `${i + 1}. ${genreTitle(g.name)}` : `${genreTitle(g.name)}: ${formatShare(g.share)}`,
		);
	});
	if (card.lineup) body.push(list(card.lineup));
	if (card.glance) {
		const { artist, tracks, big, bigLabel } = card.glance;
		body.push(fact([t("Top artist"), list([artist.name, artist.value])]));
		body.push(`${t("Top tracks")}: ${tracks.map((x, i) => `${i + 1}. ${list([x.name, x.sub])}`).join("; ")}`);
		body.push(`${big} ${bigLabel}`);
	}
	if (card.memory) body.push(...memoryInWords(card.memory));
	for (const s of card.tour?.stops ?? []) if (!s.open) body.push(fact([s.when, list([s.name, s.value])]));
	if (card.persona) {
		const { name, line, facts, figure } = card.persona;
		body.push(name, line, ...facts.map(fact), ...(figure ? [figureKey(figure)] : []));
	}
	if (card.receipt) {
		const { column, items } = card.receipt;
		items.forEach((it, i) => {
			const count = it.value ? fact([column, it.value]) : undefined;
			body.push(`${i + 1}. ${list([it.name, it.sub, count])}`);
		});
		body.push(...card.receipt.totals.map(fact));
	}
	if (card.numbers) body.push(`${card.numbers.big} ${card.numbers.bigLabel}`, ...card.numbers.facts.map(fact));
	return `${card.title}, ${periodInside(card.kicker)}. ${body.map((x) => (/[.!?…]$/.test(x) ? x : `${x}.`)).join(" ")} ${card.footer}`;
}

/** Longer than this, the name of a photographer is a text of its own. */
const LONGEST_AUTHOR = 80;

/** Who took the photos on the card and under which licence, as Commons asks for it. Empty where nobody has to be named. */
export function photoLine(card: Card): string {
	/** Licence to photographers, in the order of the card. */
	const named = new Map<string, Set<string>>();
	for (const url of pictureUrls(card)) {
		const credit = creditOf(url);
		if (!credit) continue;
		const author = characters(credit.author ?? "Wikimedia Commons");
		const name =
			author.length > LONGEST_AUTHOR ? `${author.slice(0, LONGEST_AUTHOR).join("").trimEnd()}…` : author.join("");
		const licence = credit.license ?? "";
		named.set(licence, (named.get(licence) ?? new Set()).add(name));
	}
	if (!named.size) return "";
	const groups = [...named].map(([licence, names]) => {
		const who = [...names].join(", ");
		// A licence stays on one line.
		return licence ? `${who} (${licence.replace(/ /g, "\u00a0")})` : who;
	});
	const one = named.size === 1 && [...named.values()][0].size === 1;
	return `${one ? t("Photo:") : t("Photos:")} ${groups.join("; ")}`;
}

/** Fine print: as large as three lines allow. Only many long names take more. */
function setCredits(ctx: CanvasRenderingContext2D, text: string, max: number, u: number) {
	for (let size = 24; ; size--) {
		ctx.font = font(600, size * u);
		const lines = text ? wrap(ctx, text, max) : [];
		if (lines.length <= 3 || size === 18) return { size: size * u, lines: clamp(ctx, text, max, 6) };
	}
}

/** The footer on one line. Where it is too long the first part (the username) is cut, never the address at the end. */
export function footerLine(ctx: CanvasRenderingContext2D, footer: string, max: number): string {
	const [first, ...others] = footer.split(" · ");
	const rest = others.map((part) => ` · ${part}`).join("");
	const room = max - ctx.measureText(rest).width;
	return room > 0 ? fit(ctx, first, room) + rest : fit(ctx, footer, max);
}

/** The footer on several lines, broken between its parts; `each`: every part begins a line. */
function footerLines(ctx: CanvasRenderingContext2D, footer: string, max: number, each: boolean): string[] {
	const lines: string[] = [];
	for (const part of footer.split(" · ")) {
		const joined = `${lines.at(-1)} · ${part}`;
		if (!each && lines.length && ctx.measureText(joined).width <= max) lines[lines.length - 1] = joined;
		else lines.push(...wrap(ctx, part, max));
	}
	return lines;
}

/** Pictures that aren't here yet show as letter tiles; `loadPictures` fetches them. */
export async function draw(
	canvas: HTMLCanvasElement,
	card: Card,
	format: Format,
	theme: Theme,
	pictures: boolean,
	withContent = true,
): Promise<CardBox | undefined> {
	const [W, H] = SIZES[format];
	const ctx = canvas.getContext("2d");
	if (!ctx) return undefined;
	// One character from each font file, so names like "Łona" are drawn in Figtree too.
	await document.fonts?.load(font(900, 40), "AŁ").catch(() => {});
	const bitmaps = pictures ? pictureUrls(card).map(pictureOf) : [];
	canvas.width = W;
	canvas.height = H;
	const first = card.colourOf ?? card.rows?.[0]?.name ?? card.genres?.[0]?.name ?? card.title;
	const p = palette(theme, toneOf(first));
	const u = Math.min(W, H) / 1080;
	const P = 72 * u;
	const wide = format === "wide";
	ctx.fillStyle = p.bg;
	ctx.fillRect(0, 0, W, H);
	ctx.textBaseline = "alphabetic";

	// Header: mark and wordmark.
	logo(ctx, P, P, 64 * u, p);
	ctx.fillStyle = p.fg;
	ctx.font = font(800, 40 * u);
	ctx.fillText("soundtrail", P + 82 * u, P + 46 * u);

	// Title block. In the wide format it sits left of the content, otherwise above it.
	// The square receipt stands beside its title too: a slip needs the height.
	const beside = wide || (format === "square" && Boolean(card.receipt));
	const colW = wide ? W * 0.38 : beside ? 340 * u : W - 2 * P;
	// Above its title the square card is short of height: everything stands a little closer there.
	const tight = format === "square" && !beside;
	// Beside the title of the square card stands the figure of the listening type.
	const titleW = tight && card.persona?.figure ? 500 * u : colW;
	let y = P + (beside ? 220 : tight ? 164 : 190) * u;
	ctx.font = font(700, 34 * u);
	ctx.fillStyle = p.sub;
	// A period is a date or two; in a narrow column it takes a second line.
	const when = wrap(ctx, card.kicker, titleW, 2);
	when.forEach((part, i) => {
		ctx.fillText(part, P, y + i * 42 * u);
	});
	y += (when.length - 1) * 42 * u + (tight ? 80 : 84) * u;
	ctx.fillStyle = p.fg;
	let titleSize = (format === "story" ? 92 : 78) * u;
	ctx.font = font(900, titleSize);
	const words = card.title.split(" ");
	const longest = Math.max(...words.map((w) => ctx.measureText(w).width));
	if (longest > titleW) titleSize *= titleW / longest;
	ctx.font = font(900, titleSize);
	let line = "";
	for (const w of words) {
		const next = line ? `${line} ${w}` : w;
		if (ctx.measureText(next).width > titleW && line) {
			ctx.fillText(line, P, y);
			y += titleSize * 1.02;
			line = w;
		} else line = next;
	}
	ctx.fillText(line, P, y);

	// In the wide format the total of the numbers, the glance and the memory card belongs to the title: it fills the column under it.
	const total = card.numbers ?? card.glance ?? card.memory?.total;
	if (wide && total) drawTotal(ctx, total, P, y + 96 * u, colW, 150 * u, u, 1.3, p);

	// Footer.
	ctx.font = font(700, (format === "square" ? 31 : 28) * u);
	ctx.fillStyle = p.sub;
	// In the narrow column its parts stand below each other, and where a gap would be cut.
	const split = (beside && !wide) || (!!card.gap && ctx.measureText(card.footer).width > colW);
	const foot = split ? footerLines(ctx, card.footer, colW, beside && !wide) : [footerLine(ctx, card.footer, colW)];
	foot.forEach((part, i) => {
		ctx.fillText(part, P, H - P - (foot.length - 1 - i) * 42 * u);
	});
	// What stands above it moves up for its other lines.
	const footH = (foot.length - 1) * 42 * u;

	// Above it who took the photos: part of the picture, so it stays with it wherever it is posted.
	const credits = setCredits(ctx, pictures ? photoLine(card) : "", colW, u);
	const creditLead = credits.size * 1.3;
	// They fill part of the gap above the footer.
	const creditH = credits.lines.length ? credits.lines.length * creditLead - 24 * u : 0;
	credits.lines.forEach((part, i) => {
		ctx.fillText(part, P, H - P - footH - 44 * u - (credits.lines.length - 1 - i) * creditLead);
	});

	// Content box.
	const bx = beside ? P + colW + (wide ? 64 : 36) * u : P;
	const by = beside ? P : y + (tight ? 44 : 64) * u;
	const bw = W - bx - P;
	const bh = (beside ? H - P : H - P - 72 * u - footH - creditH) - by;
	// The tall story format has room: rows and type grow to use it instead of leaving the lower half empty.
	const k = format === "story" ? 1.55 : 1;
	const box: CardBox = {
		x: bx,
		y: by,
		w: bw,
		h: bh,
		pieces:
			card.rows?.length ||
			card.genres?.length ||
			(card.receipt ? card.receipt.items.length + 4 : 0) ||
			(card.numbers ? 1 + Math.ceil(card.numbers.facts.length / 2) : 0) ||
			(card.lineup ? 3 : 0) ||
			card.tour?.stops.length ||
			4,
		lift: 0.09,
		bg: p.bg,
	};
	if (!withContent) return box;

	if (card.rows?.length) {
		box.countdown = drawRows(ctx, card.rows, bitmaps, pictures, theme, format, bx, by, bw, bh, u, p);
	} else if (card.genres?.length) {
		box.bands = drawGenres(ctx, card.genres, theme, format, bx, by, bw, bh, u, p);
	} else if (card.persona) {
		const free: Box | undefined = wide
			? [P, y + 56 * u, colW, H - P - 84 * u - footH - (y + 56 * u)]
			: tight
				? [P + titleW + 36 * u, P, bw - titleW - 36 * u, 0]
				: undefined;
		Object.assign(box, drawPersona(ctx, card.persona, format, theme, bx, by, bw, bh, free, u, k, p));
	} else if (card.glance) {
		box.bands = drawGlance(ctx, card.glance, bitmaps[0], pictures, theme, format, bx, by, bw, bh, u, p);
	} else if (card.memory) {
		box.bands = drawMemory(ctx, card.memory, bitmaps[0], pictures, theme, format, bx, by, bw, bh, u, p);
	} else if (card.lineup?.length) {
		box.bands = drawLineup(ctx, card.lineup, bx, by, bw, bh, u, p);
	} else if (card.receipt?.items.length) {
		box.print = drawReceipt(ctx, card.receipt, bx, by, bw, bh, u, p.bg === NIGHT ? SLOT_ON_NIGHT : NIGHT);
	} else if (card.tour) {
		box.bands = drawTour(ctx, card.tour, bx, by, bw, bh, u, p);
	} else if (card.numbers) {
		box.bands = drawFacts(ctx, card.numbers, format, bx, by, bw, bh, u, k, p);
	}
	ctx.textBaseline = "alphabetic";
	ctx.textAlign = "left";
	return box;
}
