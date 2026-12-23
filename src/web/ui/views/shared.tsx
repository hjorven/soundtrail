/** What several pages share: the page frame, empty states, the rank switch, grid and rank helpers. */
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { ANY_WINDOW_SOURCES, type PeriodId, periodLabel, periodWindow } from "../../../shared/providers/periods";
import type { Summary } from "../../../shared/providers/types";
import { getSetting } from "../../../shared/settings/registry";
import { focusHeading } from "../a11y";
import { Choice, NoteSlot, SrOnly, useNoteSlot } from "../components/basics";
import type { Move } from "../components/cards";
import { comparisonId, MIN_PLAYS } from "../components/format";
import { Icon } from "../components/icons";
import { itemKey, type Query, useShownDays, useStat } from "../data";
import { Roll } from "../fx/motion";

export const isEmpty = (d: unknown[]) => d.length === 0;

/**
 * What the data on screen was asked for. While a new period or order loads, a query keeps
 * showing the old data; anything that has to fit it (labels, rank marks) goes by this
 * key, not by what is already selected.
 */
export function useShownKey(q: Query<unknown>, key: string): string {
	const shown = useRef(key);
	if (!q.old) shown.current = key;
	return shown.current;
}

/** The summary on screen, and the name of what it is compared with (see `comparisonId`). */
export function useShownSummary(): { q: Query<Summary>; comparedId: string } {
	const { source, periodId } = useApp();
	const q = useStat<Summary>("summary");
	const shown = useShownKey(q, `${source}|${periodId}`).split("|").pop() as string;
	return { q, comparedId: comparisonId(shown, q.data?.dataUntil, q.span?.end) };
}

/**
 * Where each item stood in the period right before this one, for the
 * "↑ 3" and "New" marks. Only for sources where that is one cheap query
 * (imported history, sample data, stats.fm's explicit windows); ListenBrainz
 * and Last.fm would have to page through raw plays for it. Undefined while it is on its way,
 * null when there is nothing to compare with.
 */
export const MOVE_SOURCES = new Set(["local", "demo", "statsfm"]);
const WHOLE_LISTS = new Set(["local", "demo"]);
type Listed = Parameters<typeof itemKey>[0] & { rank: number; count?: number; whole?: boolean };

export function usePreviousRanks(
	kind: "topTracks" | "topArtists" | "topAlbums",
	limit: number,
): Ranks | null | undefined {
	const { providerId, source, rank, window: win, trying } = useApp();
	const prevWin =
		win.previous && win.id !== "all-time"
			? { id: win.id, ...win.previous, comparedWith: { start: win.start, end: win.end } }
			: undefined;
	// While the ruler is dragged the rows themselves move; the marks are back on release.
	const ok = MOVE_SOURCES.has(providerId) && !!prevWin && !trying;
	// Deep enough that "New" really means new, not "was 51st". Where the plays are on this device the
	// whole list is there anyway; a service hands out a part of it.
	const depth = WHOLE_LISTS.has(providerId) ? Number.POSITIVE_INFINITY : Math.max(limit * 4, 200);
	const q = useStat<Listed[]>(kind, {
		limit: depth,
		window: prevWin,
		off: !ok,
	});
	// The list the marks go on (the same request, so it costs nothing). Marks only show when
	// both lists are the ones for the selected period and order.
	const list = useStat<unknown[]>(kind, { limit });
	const key = `${source}:${win.id}:${win.start}:${rank}`;
	const listKey = useShownKey(list, key);
	const prevKey = useShownKey(q, key);
	const fits = listKey === key && prevKey === key;
	// Marks from the list of another period would be wrong ones: none until the right one is there.
	const waiting = !fits || (!q.data && q.status !== "error");
	return useMemo(() => {
		if (ok && waiting) return undefined;
		return ok && q.data ? ranksOf(q.data, WHOLE_LISTS.has(providerId)) : null;
	}, [ok, waiting, q.data, providerId]);
}

/** The ranks of the period before; null when there is too little to compare with. `complete`: the source holds every play. */
export function ranksOf(before: Listed[], complete: boolean): Ranks | null {
	// Nothing before, or a handful of plays, is nothing to compare with: everything would be "New".
	if (before.reduce((sum, x) => sum + (x.count ?? MIN_PLAYS), 0) < MIN_PLAYS) return null;
	const m: Ranks = new Map<string, number>();
	for (const x of before) m.set(itemKey(x), x.rank);
	m.full = !complete && !before.every((x) => x.whole);
	m.before = before;
	return m;
}

/** full: the previous list may be cut off, so a missing item may just have ranked lower. */
export type Ranks = Map<string, number> & {
	full?: boolean;
	/** That list itself, for what is missing from the new one. */
	before?: { rank: number; name: string }[];
};

export function moveOf(prev: Ranks | null | undefined, uri: string, rank: number): Move {
	if (!prev) return undefined;
	const was = prev.get(uri);
	if (was === undefined) return prev.full ? undefined : "new";
	return was - rank;
}

/** What a ranked list can be narrowed to, by its marks. */
export type MoveFilter = "all" | "new" | "up";

/**
 * The filters the comparison can answer. None without a period before; no "New" when the list before
 * was cut off, because then nobody knows what is new. While it is on its way, all of them.
 */
export function moveFilters(prev: Ranks | null | undefined): MoveFilter[] {
	if (prev === null) return [];
	return prev?.full ? ["all", "up"] : ["all", "new", "up"];
}

export function passes(filter: MoveFilter, move: Move): boolean {
	if (filter === "new") return move === "new";
	return filter === "all" || (typeof move === "number" && move > 0);
}

/** "Show all" only when the shelf filled its limit, so the link leads somewhere new. */
export function moreIf(list: unknown[] | undefined, limit: number, href: string): string | undefined {
	return list && list.length >= limit ? href : undefined;
}

/**
 * Where to go from a period without plays: a period that has some. `none` means the whole account
 * is empty, so no period would help. `hidden`: the period, or the whole account, does have plays, all of
 * them from private sessions that are left out. Asks the source only while `on`.
 */
export function useWayOut(on = true): { to?: PeriodId; none: boolean; hidden?: "period" | "account" } {
	const { provider, periodId } = useApp();
	const has = (id: PeriodId) => provider.periods.includes(id);
	// Early in the day "Today" is empty for everyone: the week has yesterday in it.
	const askWeek = on && periodId === "today" && has("this-week");
	const askAll = on && periodId !== "all-time" && has("all-time");
	const [weekWin, allWin] = useMemo(
		() => [periodWindow("this-week", Date.now(), getSetting("weekStart")), periodWindow("all-time")],
		[],
	);
	const here = useStat<Summary>("summary", { off: !on });
	const week = useStat<Summary>("summary", { window: weekWin, off: !askWeek });
	const all = useStat<Summary>("summary", { window: allWin, off: !askAll });
	const waiting = (q: Query<Summary>, asked: boolean) => asked && q.data === undefined && q.status !== "error";
	const onlyPrivate = (s?: Summary) => s?.plays === 0 && !!s.privatePlays;
	const hidden = on && onlyPrivate(here.data) ? "period" : undefined;
	if (askWeek && week.data?.plays) return { to: "this-week", none: false, hidden };
	if (waiting(week, askWeek) || waiting(all, askAll)) return { none: false, hidden };
	const empty = on && (askAll ? all.data?.plays === 0 : periodId === "all-time");
	// Plays that are only left out are no empty account: the way out is to count them.
	if (empty && onlyPrivate(askAll ? all.data : here.data)) return { none: false, hidden: "account" };
	return { to: askAll && !empty ? "all-time" : undefined, none: empty, hidden };
}

const SHOW: Partial<Record<PeriodId, string>> = {
	"this-week": t("Show this week"),
	"all-time": t("Show all time"),
};

/** A period without plays: says so once and leads to one that has some. */
export function EmptyPeriod() {
	const { setPeriod, periodId } = useApp();
	const { to, none, hidden } = useWayOut();
	if (none)
		return (
			<span>
				{t("There are no plays in this account yet.")}{" "}
				<a className="link" href="#/">
					{t("What to do now")}
				</a>
			</span>
		);
	return (
		<span>
			{hidden ? (
				<>
					{hidden === "account"
						? t("All plays in this account are from private sessions, and those are left out.")
						: t("All plays in this period are from private sessions, and those are left out.")}{" "}
					<a className="link" href="#/settings?show=private">
						{t("Count private sessions")}
					</a>{" "}
				</>
			) : periodId === "today" ? (
				t("Nothing played today yet.")
			) : (
				t("No plays in this period.")
			)}{" "}
			{to && (
				<button
					type="button"
					className="link"
					onClick={() => {
						setPeriod(to);
						// The button goes with the empty period.
						requestAnimationFrame(() => focusHeading());
					}}
				>
					{SHOW[to]}
				</button>
			)}
		</span>
	);
}

/**
 * Plays vs. listening time, next to every ranked list it affects. When the
 * source can't rank by time, "Time" stays visible but unavailable and the
 * reason is written under it.
 */
export function RankSwitch() {
	const { rank, setRank, provider, providerId } = useApp();
	const reason = provider.rankByMinutes()
		? undefined
		: providerId === "statsfm"
			? t("Time needs stats.fm Plus")
			: t("{source} doesn't record time", { source: provider.name });
	return (
		<Choice
			variant="segmented"
			legend={t("Rank by")}
			value={rank}
			onChange={setRank}
			unavailable={reason ? { values: ["minutes"], reason } : undefined}
			options={[
				{ value: "streams", label: t("Plays") },
				{ value: "minutes", label: t("Time") },
			]}
		/>
	);
}

export function Tile({
	label,
	value,
	sub,
	note,
	tone,
	main,
	href,
}: {
	label: string;
	value: ReactNode;
	sub?: ReactNode;
	/** A second line that is never coloured, such as the day the data ends. */
	note?: string;
	tone?: "up" | "down";
	main?: boolean;
	/** The page that shows more of it. */
	href?: string;
}) {
	const inside = (
		<>
			<span className="stat-label">
				{label}
				{href && <Icon name="chevron" size={14} />}
			</span>
			{/* Numbers roll to their new value when the period changes. */}
			<span className="stat-value">
				{typeof value === "string" && /\d/.test(value) ? <Roll text={value} /> : value}
			</span>
			{sub && <span className={`stat-sub${tone ? ` is-${tone}` : ""}`}>{sub}</span>}
			{note && <span className="stat-sub">{note}</span>}
		</>
	);
	const className = `stat${main ? " is-main" : ""}`;
	return href ? (
		<a className={`${className} is-link`} href={href}>
			{inside}
		</a>
	) : (
		<div className={className}>{inside}</div>
	);
}

/**
 * How many columns a card grid currently has. Home shelves use it to show
 * exactly one full row (two on phones, where a row holds three), so a wide
 * screen isn't half empty and a tablet doesn't leave one card on its own.
 */
export function useGridColumns(): [number, (el: HTMLOListElement | null) => void] {
	const [cols, setCols] = useState(6);
	const ro = useRef<ResizeObserver | null>(null);
	const ref = (el: HTMLOListElement | null) => {
		ro.current?.disconnect();
		if (!el) return;
		const measure = () => {
			const n = getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length;
			if (n > 0) setCols(n);
		};
		ro.current = new ResizeObserver(measure);
		ro.current.observe(el);
		measure();
	};
	return [cols, ref];
}
export const shelfCount = (cols: number) => (cols <= 3 ? cols * 2 : cols);

/** Enough for one row on the widest layout. */
export const SHELF = 11;

export function Page({
	title,
	kicker,
	aside,
	titleIsName,
	children,
}: {
	title: string;
	/** Genre names come lowercase from the sources; show them capitalised. */
	titleIsName?: boolean;
	kicker?: string;
	aside?: React.ReactNode;
	children: React.ReactNode;
}) {
	const { periodId, providerId } = useApp();
	// Which days "Last 4 weeks" means stands on the time ruler, where there is one.
	const ruler = ANY_WINDOW_SOURCES.includes(providerId) || periodId === "all-time";
	const days = useShownDays(!ruler);
	const [slot, slotEl] = useNoteSlot();
	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{kicker ?? `${periodLabel(periodId)}${days}`}
							<SrOnly>: </SrOnly>
							{slot}
						</span>
						<span className={titleIsName ? "is-genre" : undefined}>{title}</span>
					</h1>
				</div>
				{aside}
			</header>
			<div className="content">
				<NoteSlot.Provider value={slotEl}>{children}</NoteSlot.Provider>
			</div>
		</>
	);
}

/**
 * Pages stay in the navigation for every source; when the source can't fill
 * one, the page says so and offers the way out instead of disappearing.
 */
export function Unavailable({ what }: { what: string }) {
	const { provider } = useApp();
	return (
		<div className="empty-page">
			<p>{t("{source} doesn't share {what}.", { source: provider.name, what })}</p>
			<a className="btn-outline is-small" href="#/sources">
				{t("Choose another source")}
			</a>
		</div>
	);
}
