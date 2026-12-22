/** Tracks page and list. */
import { Fragment } from "react";
import { formatShare } from "../../../app/format";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import type { Summary, TopTrack } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { type Columns, RowHeader, TrackRow } from "../components/cards";
import { num } from "../components/format";
import { type HalfLine, halfLine } from "../components/half-line";
import { rowKeys } from "../components/row-keys";
import { SongShapes } from "../components/shapes";
import { itemKey, tonesFor, useStat, useSupports } from "../data";
import { Enter, useFlip } from "../fx/motion";
import { EmptyPeriod, isEmpty, moveOf, Page, RankSwitch, usePreviousRanks, useShownKey } from "./shared";

const LIMIT = 50;

export function TrackList({ limit, compact }: { limit: number; compact?: boolean }) {
	const { provider, rank, periodId, source } = useApp();
	const q = useStat<TopTrack[]>("topTracks", { limit });
	const prev = usePreviousRanks("topTracks", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	const period = `${source}|${periodId}`;
	const shown = useShownKey(q, `${period}|${rank}`);
	const byTime = shown.endsWith("|minutes");
	// Only sources that hold the plays themselves count list and total by the same rules.
	const counted = useSupports("artistDetail");
	const summary = useStat<Summary>("summary", { off: compact || !counted });
	const fits = useShownKey(summary, period) === shown.slice(0, shown.lastIndexOf("|"));
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<SongShapes n={limit} />}>
			{(d) => {
				// A column only exists when the source fills it.
				const hasTime = d.some((t) => t.durationMs);
				const cols: Columns = {
					album: !compact && d.some((t) => t.albumName),
					plays: provider.perItemCounts() && d.some((t) => t.count !== undefined),
					time: hasTime,
					by: byTime && hasTime ? "time" : "plays",
				};
				const measure = (t: TopTrack) => (byTime ? (t.durationMs ?? 0) : (t.count ?? 0));
				const top = Math.max(1, ...d.map(measure));
				const hasMeasure = d.some((t) => measure(t) > 0);
				const tones = tonesFor(d.map((t) => t.name));
				const keys = rowKeys(d);
				const total = !compact && !byTime && fits ? summary.data?.plays : undefined;
				const half = halfLine(
					d.map((t) => t.count),
					total,
				);
				return (
					<div className={`rank-list${cols.by === "time" ? " is-by-time" : ""}`} ref={flip}>
						<RowHeader cols={cols} />
						<Enter as="ol" className="rows" hold={1100}>
							{d.map((t, i) => (
								<Fragment key={keys[i]}>
									<TrackRow
										t={t}
										cols={cols}
										tone={tones[i]}
										move={moveOf(prev, itemKey(t), t.rank)}
										// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
										share={hasMeasure ? measure(t) / top : 1 - i / Math.max(d.length, 1)}
									/>
									{half && "after" in half && half.after === i + 1 && <HalfMark half={half} songs={d.length} />}
								</Fragment>
							))}
							{half && "share" in half && <HalfMark half={half} songs={d.length} />}
						</Enter>
					</div>
				);
			}}
		</Loaded>
	);
}

/** Where the list reaches half of all plays, or, at its end, how far it got. */
function HalfMark({ half, songs }: { half: NonNullable<HalfLine>; songs: number }) {
	return (
		<li className="half-mark" data-key="half-mark">
			<Enter className="half-line" hold={700}>
				<span className="half-trail" aria-hidden="true" />
				<span>
					{"after" in half
						? t("Half of your plays, up to here")
						: t("These {n} songs: {share} of your plays", { n: num(songs), share: formatShare(half.share) })}
				</span>
			</Enter>
		</li>
	);
}

export function TracksView() {
	// The same request as the list's: with nothing in the list there is nothing to rank.
	const none = useStat<TopTrack[]>("topTracks", { limit: LIMIT }).data?.length === 0;
	return (
		<Page title={t("Tracks")} aside={!none && <RankSwitch />}>
			<TrackList limit={LIMIT} />
		</Page>
	);
}
