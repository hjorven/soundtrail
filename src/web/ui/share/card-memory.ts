/**
 * Share card: today's date in an earlier year. The day's top song with its cover, the 24 hours as
 * dots like on Home, and how much was played. The numbers are those of the card on Home.
 */
import { formatHour } from "../../../app/format";
import { t, tn } from "../../../shared/i18n/i18n";
import { mostPlayed, sameDate } from "../../../shared/providers/local/memories";
import type { Buckets, TopTrack } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { duration, num, plays } from "../components/format";
import { toneOf } from "../data";
import { dayTotal } from "../day-total";
import { amount } from "./amount";
import { clamp, drawPicture, font, type Palette, sizeFor } from "./canvas";
import type { Band, Format, Theme } from "./card";
import { drawTotal } from "./card-numbers";

export interface Memory {
	song: { label: string; name: string; artist: string; value?: string; image?: string };
	/** The day in numbers. Missing, like the hours, where the source can't say it for the whole day. */
	total?: { big: string; bigLabel: string; inWords: string };
	hours?: { counts: number[]; axis: [string, string, string] };
}

/** What the card shows, or null when nothing was played that day. */
export function memoryOf(
	tracks: TopTrack[] | undefined,
	hourly: Buckets | undefined,
	h24: boolean,
	rank: RankMode,
): Memory | null {
	const top = tracks?.[0];
	if (!top) return null;
	const day = dayTotal(hourly);
	const count = day && plays(day.plays);
	return {
		song: {
			// First on a tie, or played once, is no "top" song.
			label: mostPlayed(tracks, rank) === undefined ? t("I listened to") : t("Top track"),
			name: top.name,
			artist: top.artistName,
			value: amount(top, rank),
			image: top.image,
		},
		...(day &&
			count && {
				total:
					day.ms > 0
						? { big: duration(day.ms), bigLabel: count, inWords: `${count}, ${duration(day.ms)}` }
						: { big: num(day.plays), bigLabel: tn(day.plays, "play", "plays"), inWords: count },
				hours: { counts: day.counts, axis: [formatHour(0, h24), formatHour(12, h24), formatHour(23, h24)] },
			}),
	};
}

/** "3 years ago today" while that is true. A link opened on another day names no distance. */
export function memoryTitle(day: number, now = Date.now()): string {
	const [then, today] = [new Date(day), new Date(now)];
	const n = today.getFullYear() - then.getFullYear();
	const date = (d: Date) => d.getMonth() * 100 + d.getDate();
	if (n > 0 && date(then) === date(today)) return n === 1 ? t("A year ago today") : t("{n} years ago today", { n });
	// February 28 and 29 stand in for each other where a year has only one of them (see memories.ts).
	const near =
		sameDate(now, then.getFullYear()) === day ||
		sameDate(day, today.getFullYear()) === sameDate(now, today.getFullYear());
	if (n > 0 && near) return n === 1 ? t("A year ago") : t("{n} years ago", { n });
	return t("A day in my music");
}

/** The numbers in one sentence, for the caption and the text alternative. */
export const memoryInWords = ({ song, total }: Memory): string[] => [
	`${song.label}: ${[song.name, song.artist, song.value].filter(Boolean).join(", ")}`,
	...(total ? [total.inWords] : []),
];

/**
 * The song first, large, then the hours, then the total (in the wide format that stands under the
 * title instead). Story has the cover above the name, the flat formats beside it; without pictures
 * the song stands on a panel in its colour. Returns the strips of the parts.
 */
export function drawMemory(
	ctx: CanvasRenderingContext2D,
	m: Memory,
	bmp: ImageBitmap | null | undefined,
	pictures: boolean,
	theme: Theme,
	format: Format,
	bx: number,
	by: number,
	bw: number,
	bh: number,
	u: number,
	p: Palette,
): Band[] {
	const { song, hours } = m;
	const total = format === "wide" ? undefined : m.total;
	const story = format === "story";
	const tone = theme === "colour" ? { bg: p.accent, ink: p.onAccent } : toneOf(song.name);
	const small = (story ? 40 : 33) * u;
	const line = small * 1.3;
	const gap = (story ? 56 : 38) * u;
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";

	/** The song in words, at most `h` high: the name gives way first. `paint` false only measures. */
	const words = (w: number, h: number, most: number, maxLines: number) => {
		const least = (story ? 48 : 40) * u;
		ctx.font = font(700, small);
		const artist = clamp(ctx, song.artist, w, story ? 2 : 1);
		const rest = line * (1 + artist.length + (song.value ? 1 : 0)) + 8 * u;
		let size = sizeFor(ctx, [song.name], 900, w, maxLines, most, least);
		const set = () => {
			ctx.font = font(900, size);
			return clamp(ctx, song.name, w, maxLines);
		};
		while (rest + set().length * size * 1.06 > h && size > least) size -= 2 * u;
		const name = set();
		const height = rest + name.length * size * 1.06;
		const paint = (x: number, y: number, sub: string, fg: string) => {
			const put = (text: string, weight: number, px: number, colour: string, at: number) => {
				ctx.font = font(weight, px);
				ctx.fillStyle = colour;
				ctx.fillText(clamp(ctx, text, w, 1)[0] ?? "", x, at);
			};
			put(song.label, 700, small, sub, y + small * 0.85);
			name.forEach((l, i) => {
				put(l, 900, size, fg, y + line + size * (0.84 + i * 1.06));
			});
			const under = y + line + name.length * size * 1.06 + 8 * u;
			artist.forEach((l, i) => {
				put(l, 700, small, fg, under + line * i + small * 0.85);
			});
			if (song.value) put(song.value, 700, small, sub, under + line * artist.length + small * 0.85);
		};
		return { height, paint };
	};

	const cell = bw / 24;
	const hoursH = hours ? cell + 14 * u + line : 0;
	const totalSize = (story ? 130 : 84) * u;
	const totalH = total
		? story
			? drawTotal(ctx, total, bx, 0, bw, totalSize, u, 1.1, p, false) + 8 * u
			: totalSize * 0.8
		: 0;
	const below = (hours ? hoursH + gap : 0) + (total ? totalH + gap : 0);
	const room = bh - below;
	const bands: Band[] = [];
	const edge = 24 * u;
	let y = by;
	let heroH: number;

	if (!pictures) {
		const inner = (story ? 56 : 40) * u;
		heroH = Math.min(room, (story ? 720 : 440) * u);
		y += (room - heroH) / 2;
		ctx.fillStyle = tone.bg;
		ctx.beginPath();
		ctx.roundRect(bx, y, bw, heroH, 36 * u);
		ctx.fill();
		const text = words(bw - 2 * inner, heroH - 2 * inner, (story ? 150 : 92) * u, story ? 5 : 3);
		text.paint(bx + inner, y + heroH - inner - text.height + small * 0.3, tone.ink, tone.ink);
		bands.push([y, y + heroH]);
	} else {
		const picture = (x: number, top: number, size: number) => {
			ctx.save();
			ctx.beginPath();
			ctx.roundRect(x, top, size, size, 24 * u);
			ctx.clip();
			drawPicture(ctx, bmp, song.name, [x, top, size, size], tone.bg, tone.ink);
			ctx.restore();
		};
		if (story) {
			const text = words(bw, 400 * u, 84 * u, 3);
			const size = Math.min(bw, room - text.height - 36 * u);
			heroH = size + 36 * u + text.height;
			y += (room - heroH) / 2;
			picture(bx, y, size);
			text.paint(bx, y + size + 36 * u, p.sub, p.fg);
			bands.push([y, y + size + 12 * u], [y + size + 12 * u, y + heroH]);
		} else {
			heroH = Math.min(room, bw * 0.5);
			y += (room - heroH) / 2;
			picture(bx, y, heroH);
			const x = bx + heroH + 40 * u;
			const text = words(bw - heroH - 40 * u, heroH, 76 * u, 5);
			text.paint(x, y + Math.max(0, heroH - text.height) / 2, p.sub, p.fg);
			bands.push([y, y + heroH, bx - edge, x - 20 * u], [y, y + heroH, x - 20 * u, bx + bw + edge]);
		}
	}
	y += heroH + gap;

	if (hours) {
		const most = Math.max(1, ...hours.counts);
		hours.counts.forEach((c, i) => {
			// Quiet hours stay as small points, so the day keeps its length.
			const r = c > 0 ? cell * (0.18 + 0.28 * Math.sqrt(c / most)) : cell * 0.08;
			ctx.fillStyle = c > 0 ? p.fg : p.sub;
			ctx.beginPath();
			ctx.arc(bx + cell * (i + 0.5), y + cell / 2, r, 0, Math.PI * 2);
			ctx.fill();
		});
		ctx.font = font(700, small);
		ctx.fillStyle = p.sub;
		const at = y + cell + 14 * u + small * 0.85;
		const [first, noon, last] = hours.axis;
		ctx.fillText(first, bx, at);
		ctx.textAlign = "center";
		ctx.fillText(noon, bx + cell * 12.5, at);
		ctx.textAlign = "right";
		ctx.fillText(last, bx + bw, at);
		ctx.textAlign = "left";
		bands.push([y - gap / 3, y + hoursH + gap / 3]);
		y += hoursH + gap;
	}
	if (total) {
		if (story) drawTotal(ctx, total, bx, y, bw, totalSize, u, 1.1, p);
		else {
			// Low on height: the label stands beside the number.
			ctx.font = font(700, small);
			const labelW = ctx.measureText(total.bigLabel).width + 24 * u;
			const size = sizeFor(ctx, [total.big], 900, bw - labelW, 1, totalSize, 40 * u);
			ctx.font = font(900, size);
			ctx.fillStyle = p.accent;
			ctx.fillText(total.big, bx, y + totalH);
			const x = bx + ctx.measureText(total.big).width + 24 * u;
			ctx.font = font(700, small);
			ctx.fillStyle = p.sub;
			ctx.fillText(total.bigLabel, x, y + totalH);
		}
		bands.push([y - gap / 3, by + bh + edge]);
	}
	return bands;
}
