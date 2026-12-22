/** Share card: the period at a glance. Top artist, three tracks, listening time and the busiest hour on one picture. */
import { formatHour } from "../../../app/format";
import { t, tn } from "../../../shared/i18n/i18n";
import type { Buckets, Summary, TopArtist, TopTrack } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { duration, num } from "../components/format";
import { toneOf } from "../data";
import { busiestHour } from "../winner";
import { amount } from "./amount";
import { clamp, drawPicture, font, type Palette, sizeFor } from "./canvas";
import type { Band, Format, Theme } from "./card";
import { drawTotal } from "./card-numbers";

export interface Glance {
	artist: { name: string; value?: string; image?: string };
	tracks: { name: string; sub?: string }[];
	big: string;
	bigLabel: string;
}

/** What the card shows, or null when there is nothing to show yet. */
export function glanceOf(
	s: Summary,
	artists: TopArtist[] | undefined,
	tracks: TopTrack[] | undefined,
	hourly: Buckets | undefined,
	h24: boolean,
	rank: RankMode,
): Glance | null {
	const top = artists?.[0];
	if (!top || !tracks?.length || s.plays === 0) return null;
	const peak = busiestHour(hourly);
	const what = s.durationMs !== undefined ? t("of music") : tn(s.plays, "play", "plays");
	return {
		artist: {
			name: top.name,
			value: amount(top, rank),
			image: top.image,
		},
		tracks: tracks.slice(0, 3).map((x) => ({ name: x.name, sub: x.artistName })),
		big: s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays),
		bigLabel: peak >= 0 ? t("{what}, mostly around {hour}", { what, hour: formatHour(peak, h24) }) : what,
	};
}

/**
 * The artist on top with the picture beside the name, the tracks under it, the total last (in the wide
 * format it stands under the title instead). The square card has artist and tracks side by side.
 * Returns the strips of its parts.
 */
export function drawGlance(
	ctx: CanvasRenderingContext2D,
	g: Glance,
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
	const tone = theme === "colour" ? { bg: p.accent, ink: p.onAccent } : toneOf(g.artist.name);
	const story = format === "story";
	const square = format === "square";
	const small = (story ? 38 : 31) * u;
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";

	/** Lines under each other from `y`; returns where they end. */
	const lines = (
		text: string,
		x: number,
		y: number,
		w: number,
		weight: number,
		size: number,
		colour: string,
		max = 1,
	) => {
		ctx.font = font(weight, size);
		ctx.fillStyle = colour;
		const set = clamp(ctx, text, w, max);
		set.forEach((l, i) => {
			ctx.fillText(l, x, y + size * (0.85 + i * 1.06));
		});
		return y + size * (0.2 + set.length * 1.06);
	};
	/** "Top artist", the name as large as it fits, the plays; `bottom`: standing on `y` instead of hanging from it. */
	const artist = (
		x: number,
		y: number,
		w: number,
		h: number,
		most: number,
		colours: [string, string],
		bottom: boolean,
	) => {
		const rest = small * 1.26 * (g.artist.value ? 2 : 1);
		const maxLines = square ? 2 : 3;
		let size = sizeFor(ctx, [g.artist.name], 900, w, maxLines, most, 40 * u);
		const height = () => {
			ctx.font = font(900, size);
			return size * (0.2 + clamp(ctx, g.artist.name, w, maxLines).length * 1.06);
		};
		while (height() > h - rest && size > 40 * u) size -= 2 * u;
		const nameH = height();
		let at = bottom ? y + h - rest - nameH : y + Math.max(0, h - rest - nameH) / 2;
		at = lines(t("Top artist"), x, at, w, 700, small, colours[0]);
		at = lines(g.artist.name, x, at, w, 900, size, colours[1], maxLines);
		return g.artist.value ? lines(g.artist.value, x, at, w, 700, small, colours[0]) : at;
	};
	const picture = (x: number, y: number, size: number) => {
		ctx.save();
		ctx.beginPath();
		ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
		ctx.clip();
		drawPicture(ctx, bmp, g.artist.name, [x, y, size, size], tone.bg, tone.ink);
		ctx.restore();
	};
	/** Without a picture the artist stands on a panel in their colour. */
	const panel = (x: number, y: number, w: number, h: number) => {
		ctx.fillStyle = tone.bg;
		ctx.beginPath();
		ctx.roundRect(x, y, w, h, 36 * u);
		ctx.fill();
	};

	if (square) {
		const gap = 48 * u;
		const left = bw * 0.42;
		if (pictures) {
			const size = Math.min(left, bh * 0.52);
			picture(bx, by, size);
			artist(bx, by + size + 20 * u, left, bh - size - 20 * u, 64 * u, [p.sub, p.fg], false);
		} else {
			panel(bx, by, left, bh);
			artist(bx + 32 * u, by, left - 64 * u, bh - 28 * u, 84 * u, [tone.ink, tone.ink], true);
		}
		const x = bx + left + gap;
		const w = bw - left - gap;
		let y = lines(t("Top tracks"), x, by, w, 700, small, p.sub) + 10 * u;
		const timeH = 78 * u + small * 1.26 * 2;
		const each = (bh - (y - by) - timeH - 24 * u) / 3;
		const size = sizeFor(
			ctx,
			g.tracks.map((x) => x.name),
			800,
			w - 44 * u,
			2,
			42 * u,
			34 * u,
		);
		// The artist first, then the tracks one by one, the total last. Side by side, so each has its own columns.
		const middle = x - gap / 2;
		const bands: Band[] = [
			[by, by + bh, bx - 24 * u, middle],
			[by, y, middle, bx + bw + 24 * u],
		];
		g.tracks.forEach((track, i) => {
			bands.push([y + each * i, y + each * (i + 1), middle, bx + bw + 24 * u]);
			lines(String(i + 1), x, y + each * i, 40 * u, 800, size, p.sub);
			const under = lines(track.name, x + 44 * u, y + each * i, w - 44 * u, 800, size, p.fg, 2);
			// A name on one line leaves room for its artist.
			if (track.sub && under < y + each * i + size * 1.5)
				lines(track.sub, x + 44 * u, under, w - 44 * u, 500, small, p.sub);
		});
		y = by + bh - timeH;
		bands.push([y - 12 * u, by + bh, middle, bx + bw + 24 * u]);
		const big = sizeFor(ctx, [g.big], 900, w, 1, 72 * u, 40 * u);
		y = lines(g.big, x, y, w, 900, big, p.accent);
		lines(g.bigLabel, x, y, w, 700, small, p.sub, 2);
		return bands;
	}

	const heroH = (story ? 400 : 290) * u;
	const totalSize = 150 * u;
	const s = story ? 1.1 : 1;
	const totalH = story ? drawTotal(ctx, g, bx, by, bw, totalSize, u, s, p, false) - by + 14 * u : 0;
	const nameSize = sizeFor(
		ctx,
		g.tracks.map((x) => x.name),
		800,
		bw - 80 * u,
		1,
		(story ? 58 : 50) * u,
		40 * u,
	);
	const each = nameSize * 1.26 + small * 1.26 + (story ? 30 : 22) * u;
	const listH = small * 1.26 + 20 * u + each * g.tracks.length - 22 * u;
	const parts = story ? 3 : 2;
	const gap = Math.min((bh - heroH - listH - totalH) / (parts - 1), 110 * u);
	let y = by + Math.max(0, bh - heroH - listH - totalH - gap * (parts - 1)) / 2;
	const bands: Band[] = [[y, y + heroH + gap / 2]];
	if (pictures) {
		picture(bx, y, heroH);
		const x = bx + heroH + 44 * u;
		artist(x, y, bw - heroH - 44 * u, heroH, (story ? 104 : 92) * u, [p.sub, p.fg], false);
	} else {
		panel(bx, y, bw, heroH);
		artist(bx + 44 * u, y, bw - 88 * u, heroH - 36 * u, (story ? 130 : 104) * u, [tone.ink, tone.ink], true);
	}
	y += heroH + gap;
	bands.push([y - gap / 2, y + small * 1.26 + 10 * u]);
	y = lines(t("Top tracks"), bx, y, bw, 700, small, p.sub) + 20 * u;
	g.tracks.forEach((track, i) => {
		const at = y + each * i;
		lines(String(i + 1), bx, at, 70 * u, 800, nameSize, p.sub);
		const under = lines(track.name, bx + 80 * u, at, bw - 80 * u, 800, nameSize, p.fg);
		if (track.sub) lines(track.sub, bx + 80 * u, under, bw - 80 * u, 500, small, p.sub);
		bands.push([at - 10 * u, at + each - 10 * u]);
	});
	y += each * g.tracks.length - 22 * u + gap;
	if (story) {
		drawTotal(ctx, g, bx, y, bw, totalSize, u, s, p);
		bands.push([y - gap / 2, y + totalH + 20 * u]);
	}
	return bands;
}
