/**
 * The figure on the listening type card: each type has its own, made of dots like the logo, and every
 * size and number of dots is a value of the person. The layout is plain geometry in its own units
 * (tested without a canvas); `figurePainter` fits it into a box and can stop halfway for the video.
 */
import { t } from "../../../shared/i18n/i18n";
import { toneOf } from "../data";
import type { Figure } from "../insights";
import { font, type Palette, wrap } from "./canvas";
import type { Theme } from "./card";

/** `mark` is the one thing the type is about, the only mint on the Night card. */
type Ink = "mark" | "dot" | "quiet";

export interface Dot {
	x: number;
	y: number;
	r: number;
	ink: Ink;
	/** Open in the middle, like the dot at the start of the logo. */
	open?: boolean;
	/** Its own colour on the Night card. */
	tone?: string;
}

export interface Arc {
	r: number;
	/** In turns, clockwise from the top. */
	from: number;
	to: number;
	line: number;
	ink: Ink;
}

export interface Layout {
	/** In the order they arrive. */
	dots: Dot[];
	arcs: Arc[];
	/** Texts at the top, right, bottom and left, inside a circle of radius `r`. */
	labels?: { r: number; texts: string[] };
	/** The square around all of it: its middle and half its side. */
	x: number;
	y: number;
	reach: number;
}

type Parts = Pick<Layout, "dots" | "arcs" | "labels">;

const TURN = Math.PI * 2;
/** Like the seeds of a sunflower: dots at this angle to the one before fill a disc evenly. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Seeds of radius 1 this far apart never touch. */
const SEED = 1.6;

const seed = (i: number, inner: number, gap: number) => {
	const far = Math.sqrt(inner * inner + i * gap * gap);
	return { x: far * Math.sin(i * GOLDEN), y: -far * Math.cos(i * GOLDEN) };
};
const onRing = (turn: number, r: number) => ({ x: r * Math.sin(turn * TURN), y: -r * Math.cos(turn * TURN) });
const several = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

/** More dots than this on the ring of repeats and each stands for several plays. */
const RING_MAX = 60;
/** How many plays one dot of the ring is: 1, or a round number. */
export function playsPerDot(times: number): number {
	let unit = 1;
	for (let i = 0; Math.ceil(times / unit) > RING_MAX; i++) unit *= i % 2 ? 2 : 5;
	return unit;
}

/** Circles around the largest, each as close to the middle as it gets without touching another. */
function packed(radii: number[], gap: number): { x: number; y: number; r: number }[] {
	const done: { x: number; y: number; r: number }[] = [];
	for (const r of radii) {
		let at = { x: 0, y: 0 };
		for (let i = 0; done.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < d.r + r + gap); i++) at = seed(i, 0, 0.12);
		done.push({ ...at, r });
	}
	return done;
}

/** One disc of `part` percent and a dot for each percent left, all in the same scale of area. */
function loyal(part: number): Parts {
	const big = Math.sqrt(part);
	return {
		dots: [
			{ x: 0, y: 0, r: big, ink: "mark" },
			...several(100 - part, (i): Dot => ({ ...seed(i, big + 1.9, SEED), r: 1, ink: "dot" })),
		],
		arcs: [],
	};
}

function hopper(genres: { name: string; share: number }[]): Parts {
	const sizes = genres.map((g) => Math.sqrt(g.share / genres[0].share) * 4);
	return {
		dots: packed(sizes, 0.45).map((d, i) => ({
			...d,
			ink: i ? "dot" : "mark",
			open: !i,
			tone: i ? genres[i].name : undefined,
		})),
		arcs: [],
	};
}

/** One song going round: a dot for each play, the first one marked, the last one smaller for a part of a play. */
function repeat(times: number): Parts {
	const plays = times / playsPerDot(times);
	const n = Math.ceil(plays);
	const ring = Math.max(3.6, (n * 2.9) / TURN);
	return {
		dots: several(n, (i) => ({
			...onRing(i / n, ring),
			r: Math.sqrt(Math.min(1, plays - i)),
			ink: i ? "dot" : "mark",
			open: !i,
		})),
		arcs: [{ r: ring, from: 0, to: 1, line: 0.16, ink: "quiet" }],
	};
}

/** A hundred plays in a square: the different songs, the last of them marked, then the repeats as small dots. */
function collect(different: number): Parts {
	return {
		dots: several(100, (i) => ({
			x: ((i % 10) - 4.5) * 2.7,
			y: (Math.floor(i / 10) - 4.5) * 2.7,
			r: i < different ? 1 : 0.4,
			ink: i === different - 1 ? "mark" : i < different ? "dot" : "quiet",
			open: i === different - 1,
		})),
		arcs: [],
	};
}

/** A hundred artists: the ones known before inside the ring, the new ones outside. */
function explore(fresh: number): Parts {
	const known = 100 - fresh;
	const ring = known ? SEED * Math.sqrt(known - 0.5) + 2.2 : 1.5;
	return {
		dots: [
			...several(known, (i): Dot => ({ ...seed(i + 0.5, 0, SEED), r: 1, ink: "quiet" })),
			...several(fresh, (i): Dot => ({ ...seed(i, ring + 2.4, 2.1), r: 1, ink: "dot" })),
		],
		arcs: [{ r: ring, from: 0, to: 1, line: 0.5, ink: "mark" }],
	};
}

/** The day as a dial, midnight on top: 24 dots by plays, and an arc along the part of the day that makes the type. */
function hours({ counts, from, labels }: Extract<Figure, { kind: "hours" }>): Parts {
	const most = Math.max(...counts, 1);
	const ring = 10;
	return {
		dots: counts.map((n, h) => ({
			...onRing(h / 24, ring),
			r: n ? Math.max(0.2, 1.25 * Math.sqrt(n / most)) : 0.14,
			ink: n ? "dot" : "quiet",
		})),
		arcs: [
			from === undefined
				? { r: ring + 2, from: 0, to: 1, line: 0.5, ink: "mark" }
				: { r: ring + 2, from: (from - 0.35) / 24, to: (from + 5.35) / 24, line: 0.5, ink: "mark" },
		],
		labels: { r: ring - 1.25, texts: labels },
	};
}

export function layoutOf(f: Figure): Layout {
	const made =
		f.kind === "loyal"
			? loyal(f.part)
			: f.kind === "hopper"
				? hopper(f.genres)
				: f.kind === "repeat"
					? repeat(f.times)
					: f.kind === "collect"
						? collect(f.different)
						: f.kind === "explore"
							? explore(f.fresh)
							: hours(f);
	const round = [...made.dots, ...made.arcs.map((a) => ({ x: 0, y: 0, r: a.r + a.line / 2 }))];
	const side = (at: "x" | "y") => {
		const from = Math.min(...round.map((d) => d[at] - d.r));
		const to = Math.max(...round.map((d) => d[at] + d.r));
		return { mid: (from + to) / 2, half: (to - from) / 2 };
	};
	const [across, down] = [side("x"), side("y")];
	return { ...made, x: across.mid, y: down.mid, reach: Math.max(across.half, down.half) };
}

/** What a dot stands for: under the figure, and in the text alternative of the card. */
export function figureKey(f: Figure): string {
	switch (f.kind) {
		case "loyal":
			return t("Each small dot is 1% of your plays.");
		case "hopper":
			return f.all
				? t("One dot per genre, as large as its plays.")
				: t("Your {n} biggest genres, each as large as its plays.", { n: f.genres.length });
		case "repeat": {
			const n = playsPerDot(f.times);
			return n > 1 ? t("One song, a dot for every {n} plays.", { n }) : t("One song, a dot for every play.");
		}
		case "collect":
			return t("100 plays: large dots are different songs, small dots are repeats.");
		case "explore":
			return t("100 artists: the ones you knew inside the ring, the new ones outside.");
		case "hours":
			return t("24 hours, each dot as large as its plays.");
	}
}

export type Box = [x: number, y: number, w: number, h: number];

/** The dots arrive one after another in this part of the time, each takes the rest. */
const ARRIVING = 0.75;
const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/**
 * Draws the figure with its key: beside it where the box is wide enough, else below. `small` is the size
 * of the text. Call the result with 0..1, how much of the figure is there; 1 is the finished card.
 */
export function figurePainter(
	ctx: CanvasRenderingContext2D,
	f: Figure,
	[x, y, w, h]: Box,
	small: number,
	theme: Theme,
	p: Palette,
): (ctx: CanvasRenderingContext2D, progress: number) => void {
	const { dots, arcs, labels, reach, ...mid } = layoutOf(f);
	const gap = small;
	ctx.font = font(600, small);
	const beside = w - h - gap >= small * 10;
	const lines = wrap(ctx, figureKey(f), beside ? w - h - gap : w);
	const keyH = lines.length * small * 1.18;
	const size = beside ? h : Math.min(w, h - keyH - gap * 0.6);
	const scale = size / 2 / reach;
	const [cx, cy] = [x + size / 2 - mid.x * scale, y + size / 2 - mid.y * scale];
	const inks: Record<Ink, string> = { mark: p.accent, dot: p.fg, quiet: p.sub };
	const last = Math.max(1, dots.length - 1);

	return (out, progress) => {
		const part = (i: number) => easeOut((progress - (ARRIVING * i) / last) / (1 - ARRIVING));
		out.save();
		for (const a of arcs) {
			const e = easeOut(progress);
			if (e <= 0) continue;
			out.beginPath();
			out.arc(cx, cy, a.r * scale, (a.from - 0.25) * TURN, (a.from + (a.to - a.from) * e - 0.25) * TURN);
			out.lineWidth = a.line * scale;
			out.lineCap = a.to - a.from < 1 ? "round" : "butt";
			out.strokeStyle = inks[a.ink];
			out.stroke();
		}
		dots.forEach((d, i) => {
			const r = d.r * scale * part(i);
			if (r <= 0) return;
			const [dx, dy] = [cx + d.x * scale, cy + d.y * scale];
			out.beginPath();
			out.arc(dx, dy, r, 0, TURN);
			out.fillStyle = d.tone && theme === "night" ? toneOf(d.tone).bg : inks[d.ink];
			out.fill();
			if (!d.open) return;
			out.beginPath();
			out.arc(dx, dy, r * 0.36, 0, TURN);
			out.fillStyle = p.bg;
			out.fill();
		});
		out.globalAlpha = easeOut(progress * 3);
		out.fillStyle = p.sub;
		out.font = font(700, small);
		if (labels) {
			out.textBaseline = "middle";
			const inside = labels.r * scale - small * 0.3;
			const [top, right, bottom, left] = labels.texts;
			out.textAlign = "center";
			out.fillText(top, cx, cy - inside + small * 0.8);
			out.fillText(bottom, cx, cy + inside - small * 0.8);
			// On a small dial the two at the sides would run into each other.
			if (out.measureText(left + right).width < inside * 1.4) {
				out.textAlign = "right";
				out.fillText(right, cx + inside, cy);
				out.textAlign = "left";
				out.fillText(left, cx - inside, cy);
			}
		}
		out.textAlign = "left";
		out.textBaseline = "alphabetic";
		out.font = font(600, small);
		const [tx, ty] = beside ? [x + size + gap, y + size - keyH] : [x, y + size + gap * 0.6];
		lines.forEach((line, i) => {
			out.fillText(line, tx, ty + small * (0.9 + i * 1.18));
		});
		out.restore();
	};
}
