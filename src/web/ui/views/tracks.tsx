/** Tracks page and list. */
import { Fragment, useMemo, useRef } from "react";
import { formatShare } from "../../../app/format";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import type { Summary, TopTrack } from "../../../shared/providers/types";
import { Choice, Loaded } from "../components/basics";
import { type Columns, RowHeader, TrackRow, tiedForFirst } from "../components/cards";
import { num } from "../components/format";
import { type HalfLine, halfLine } from "../components/half-line";
import { rowKeys } from "../components/row-keys";
import { SongShapes } from "../components/shapes";
import { itemKey, tonesFor, usePeriodBefore, useStat, useSupports } from "../data";
import { Enter, useFlip } from "../fx/motion";
import { setParams, useRoute } from "../route";
import { ListTools } from "./copy-list";
import {
	EmptyPeriod,
	isEmpty,
	type MoveFilter,
	moveFilters,
	moveOf,
	Page,
	passes,
	usePreviousRanks,
	useShownKey,
} from "./shared";

const LIMIT = 50;

export function TrackList({ limit, compact }: { limit: number; compact?: boolean }) {
	const { provider, rank, periodId, source, trying, window: win } = useApp();
	const q = useStat<TopTrack[]>("topTracks", { limit });
	const prev = usePreviousRanks("topTracks", limit);
	const period = `${source}|${periodId}`;
	const shown = useShownKey(q, `${period}|${rank}`);
	const { filter, view, filters, counts, cutAt, waiting, held } = useFilter({
		now: { data: q.data, prev, shown, of: win.id },
		settled: prev !== undefined && !trying && shown === `${period}|${rank}`,
		off: compact,
	});
	const rows = useMemo(() => {
		const keys = rowKeys(view.data ?? []);
		return (view.data ?? [])
			.map((track, i) => ({ track, key: keys[i], move: moveOf(view.prev, itemKey(track), track.rank) }))
			.filter((r) => passes(filter, r.move));
	}, [view.data, view.prev, filter]);
	const flip = useFlip<HTMLDivElement>(rows);
	const byTime = view.shown.endsWith("|minutes");
	// Only sources that hold the plays themselves count list and total by the same rules.
	const counted = useSupports("artistDetail");
	const summary = useStat<Summary>("summary", { off: compact || !counted });
	const fits = useShownKey(summary, period) === shown.slice(0, shown.lastIndexOf("|"));
	const list = (
		<Loaded
			// The rows of the period before are still up, though the new list is there: they are old all the same.
			q={held && !trying ? { ...q, refreshing: true, old: { of: held.of } } : q}
			empty={isEmpty}
			emptyText={<EmptyPeriod />}
			skeleton={<SongShapes n={limit} />}
		>
			{(loaded) => {
				// Which rows stay is only known with the period before.
				if (waiting) return <SongShapes n={limit} />;
				if (!rows.length) return null;
				const d = view.data ?? loaded;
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
				const tied = tiedForFirst(d.map(measure));
				const tones = tonesFor(rows.map((r) => r.track.name));
				const total = !compact && !byTime && fits && filter === "all" ? summary.data?.plays : undefined;
				const half = halfLine(
					d.map((t) => t.count),
					total,
				);
				return (
					<div className={`rank-list${cols.by === "time" ? " is-by-time" : ""}`} ref={flip}>
						<RowHeader cols={cols} />
						<Enter as="ol" className="rows" hold={1100}>
							{rows.map(({ track, key, move }, i) => (
								<Fragment key={key}>
									<TrackRow
										t={track}
										cols={cols}
										tone={tones[i]}
										move={move}
										sayRank={filter !== "all"}
										tied={tied}
										// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
										share={hasMeasure ? measure(track) / top : 1 - (track.rank - 1) / Math.max(d.length, 1)}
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
	if (compact) return list;
	return (
		<>
			{filters.length > 0 && q.data?.length !== 0 && q.status !== "error" && (
				<FilterBar filter={filter} filters={filters} counts={counts} of={view.data?.length ?? 0} cutAt={cutAt} />
			)}
			{list}
		</>
	);
}

interface View {
	data: TopTrack[] | undefined;
	prev: ReturnType<typeof usePreviousRanks>;
	/** What `data` was asked for (`useShownKey`). */
	shown: string;
	/** The id of its period. */
	of: string;
}

/**
 * The filter picked on this page (it stands in the address), and the list it applies to. A filtered list needs
 * the marks: until those of a new period are there, and while the time ruler is dragged, the last one stays.
 */
function useFilter({ now, settled, off }: { now: View; settled: boolean; off?: boolean }) {
	const asked = useRoute().params.get("show");
	const last = useRef<View>();
	if (settled) last.current = now;
	const marked = settled ? now : last.current;
	const filters = off ? [] : moveFilters(marked ? marked.prev : now.prev);
	const filter = filters.find((f) => f === asked) ?? "all";
	const view = filter === "all" ? now : (marked ?? now);
	const { data, prev } = marked ?? {};
	const counts = useMemo(() => {
		// Only numbers that fit the rows on screen.
		if (!data || !prev || data !== view.data) return undefined;
		const moves = data.map((x) => moveOf(prev, itemKey(x), x.rank));
		const count = (f: MoveFilter) => moves.filter((m) => passes(f, m)).length;
		return { new: count("new"), up: count("up") };
	}, [data, prev, view.data]);
	const cutAt = prev?.full ? prev.before?.length : undefined;
	// `held`: the last list, on screen in place of the new one.
	const held = view === now ? undefined : view;
	return { filter, view, filters, counts, cutAt, waiting: filter !== "all" && !marked, held };
}

/** All, only what is new, or only what climbed, and in one sentence what is left. */
function FilterBar({
	filter,
	filters,
	counts,
	of,
	cutAt,
}: {
	filter: MoveFilter;
	filters: MoveFilter[];
	counts?: { new: number; up: number };
	of: number;
	/** How many songs of the period before the service hands out, when there were more. */
	cutAt?: number;
}) {
	const before = usePeriodBefore();
	const label = { all: t("All"), new: t("New"), up: t("Moved up") };
	const left = filter !== "all" && counts ? { before, n: num(counts[filter]), of: num(of) } : undefined;
	let says = "";
	if (left && filter === "new")
		says = counts?.new
			? t("No plays {before}: {n} of {of}.", left)
			: t("None of these songs is new: you played all of them {before}.", { before });
	if (left && filter === "up")
		says = counts?.up
			? t("Higher than {before}: {n} of {of}.", left)
			: t("None of these songs is higher than {before}.", { before });
	if (left && cutAt) says += ` ${t("Songs that were not in the top {n} then carry no mark.", { n: num(cutAt) })}`;
	return (
		<div className="list-filter">
			<Choice
				variant="chips"
				legend={t("Show songs")}
				hideLegend
				value={filter}
				onChange={(f) => setParams({ show: f === "all" ? null : f })}
				options={filters.map((f) => ({
					value: f,
					label: f === "all" || !counts ? label[f] : `${label[f]} (${num(counts[f])})`,
				}))}
			/>
			<p className="note" role="status">
				{says}
			</p>
		</div>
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
	const q = useStat<TopTrack[]>("topTracks", { limit: LIMIT });
	const prev = usePreviousRanks("topTracks", LIMIT);
	const show = useRoute().params.get("show");
	const filter = moveFilters(prev).find((f) => f === show) ?? "all";
	// As on the page: a filtered list needs the marks.
	const list =
		show && prev === undefined ? undefined : q.data?.filter((x) => passes(filter, moveOf(prev, itemKey(x), x.rank)));
	const label = { all: undefined, new: t("New"), up: t("Moved up") }[filter];
	return (
		<Page
			title={t("Tracks")}
			aside={q.data?.length !== 0 && <ListTools q={q} list={list} title={t("Tracks")} filter={label} />}
		>
			<TrackList limit={LIMIT} />
		</Page>
	);
}
