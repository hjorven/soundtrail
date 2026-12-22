/**
 * The artists on both sides of a comparison: your place on the left, theirs on the right and a
 * line between. Level means the same place; the steeper, the further apart.
 *
 * Both sides share one scale, so a line never slopes the wrong way: a place is at the same height
 * left and right. Where labels would touch, the scale is stretched there, for both sides.
 */
import type { CSSProperties } from "react";
import { t } from "../../shared/i18n/i18n";
import type { SharedItem } from "./compare-core";
import { SrOnly } from "./components/basics";
import { num } from "./components/format";
import { Enter } from "./fx/motion";

/** More lines than this can't be followed any more. */
export const MOST_LINES = 20;
/** Room for a label of two lines, in em. */
export const ROW = 2.5;
/** From one place to the next where no label is in the way; far jumps stop growing at `FAR`. */
const STEP = 0.3;
const FAR = 4;

/** The height of every place that occurs, in em from the top. */
export function placeHeights(items: readonly Pick<SharedItem, "mine" | "theirs">[]): Map<number, number> {
	const mine = new Set(items.map((s) => s.mine));
	const theirs = new Set(items.map((s) => s.theirs));
	const at = new Map<number, number>();
	let before: number | undefined;
	let lastMine = -ROW;
	let lastTheirs = -ROW;
	for (const place of [...new Set([...mine, ...theirs])].sort((a, b) => a - b)) {
		let y = before === undefined ? 0 : (at.get(before) ?? 0) + Math.min(FAR, (place - before) * STEP);
		if (mine.has(place)) y = Math.max(y, lastMine + ROW);
		if (theirs.has(place)) y = Math.max(y, lastTheirs + ROW);
		if (mine.has(place)) lastMine = y;
		if (theirs.has(place)) lastTheirs = y;
		at.set(place, y);
		before = place;
	}
	return at;
}

/** The one that adds most to the match, or undefined where two add the same. Expects the strongest first. */
export function strongest(items: readonly SharedItem[]): SharedItem | undefined {
	const [first, second] = items;
	return first && (!second || first.weight - second.weight > 1e-9) ? first : undefined;
}

export function CompareLines({
	title,
	shared,
	you,
	them,
	places,
}: {
	title: string;
	/** Strongest first, as `compareTastes` gives them. */
	shared: SharedItem[];
	/** Who, or which period, is on which side. */
	you: string;
	them: string;
	/** Both places in words, for screen readers. */
	places: (s: SharedItem) => string;
}) {
	const items = shared.slice(0, MOST_LINES).sort((a, b) => a.mine - b.mine);
	const top = strongest(shared);
	const at = placeHeights(items);
	const height = Math.max(...at.values()) + ROW;
	const y = (place: number) => at.get(place) ?? 0;
	return (
		<div className="cmp-block cmp-both">
			<h2>{title}</h2>
			<p className="muted small">
				{shared.length > items.length &&
					`${t("The {n} strongest of {all}.", { n: num(items.length), all: num(shared.length) })} `}
				{t("The numbers are places. A level line means the same place on both sides.")}
				{top && items.length > 1 && ` ${t("In Mint: {name}, who adds most to the match.", { name: top.name })}`}
			</p>
			<div className="cmp-heads" aria-hidden="true">
				<span>{you}</span>
				<span>{them}</span>
			</div>
			<Enter as="ol" className="cmp-lines" style={{ height: `${height}em` }}>
				{items.map((s, i) => {
					const [from, to] = [y(s.mine), y(s.theirs)];
					const href = `#/artist?name=${encodeURIComponent(s.name)}`;
					return (
						<li key={s.name} className={s === top ? "is-top" : undefined} style={{ "--i": i } as CSSProperties}>
							<a className="cmp-end is-mine" href={href} style={{ top: `${from}em` }}>
								<span className="cmp-place" aria-hidden="true">
									{s.mine}
								</span>
								<span className="cmp-name">
									{s.name}
									<SrOnly>{`, ${places(s)}`}</SrOnly>
								</span>
							</a>
							<svg viewBox={`0 ${-ROW / 2} 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
								{/* Starts under the name, which covers what lies left of its end. */}
								<path d={`M-300 ${from}H0C50 ${from} 50 ${to} 100 ${to}`} />
							</svg>
							{/* The same link again for the mouse; the keyboard and screen readers have the one on the left. */}
							<span className="cmp-end is-theirs" aria-hidden="true" style={{ top: `${to}em` }}>
								<span className="cmp-place">{s.theirs}</span>
								<a className="cmp-name" href={href} tabIndex={-1}>
									{s.name}
								</a>
							</span>
						</li>
					);
				})}
			</Enter>
		</div>
	);
}
