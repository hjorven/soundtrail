/** Tracks page and list. */
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import type { TopTrack } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { type Columns, RowHeader, TrackRow } from "../components/cards";
import { itemKey, tonesFor, useStat } from "../data";
import { Enter, useFlip } from "../fx/motion";
import { EmptyPeriod, isEmpty, moveOf, Page, RankSwitch, usePreviousRanks } from "./shared";

export function TrackList({ limit, compact }: { limit: number; compact?: boolean }) {
	const { provider, rank } = useApp();
	const q = useStat<TopTrack[]>("topTracks", { limit });
	const prev = usePreviousRanks("topTracks", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<div className="skeleton tall" />}>
			{(d) => {
				// A column only exists when the source fills it.
				const cols: Columns = {
					album: !compact && d.some((t) => t.albumName),
					plays: provider.perItemCounts() && d.some((t) => t.count !== undefined),
					time: d.some((t) => t.durationMs),
				};
				const measure = (t: TopTrack) => (rank === "minutes" ? (t.durationMs ?? 0) : (t.count ?? 0));
				const top = Math.max(1, ...d.map(measure));
				const hasMeasure = d.some((t) => measure(t) > 0);
				const tones = tonesFor(d.map((t) => t.name));
				return (
					<div className="rank-list" ref={flip}>
						<RowHeader cols={cols} />
						<Enter as="ol" className="rows" hold={1100}>
							{d.map((t, i) => (
								<TrackRow
									key={itemKey(t)}
									t={t}
									cols={cols}
									tone={tones[i]}
									move={moveOf(prev, itemKey(t), t.rank)}
									// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
									share={hasMeasure ? measure(t) / top : 1 - i / Math.max(d.length, 1)}
								/>
							))}
						</Enter>
					</div>
				);
			}}
		</Loaded>
	);
}

export const TracksView = () => (
	<Page title={t("Tracks")} aside={<RankSwitch />}>
		<TrackList limit={50} />
	</Page>
);
