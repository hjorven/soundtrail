/** What several pages share: the page frame, empty states, the rank switch, grid and rank helpers. */
import { useMemo, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { PERIOD_LABELS } from "../../../shared/providers/periods";
import { Choice, SrOnly } from "../components/basics";
import type { Move } from "../components/cards";
import { itemKey, useStat } from "../data";
import { Roll } from "../fx/motion";

export const isEmpty = (d: unknown[]) => d.length === 0;

/**
 * Where each item stood in the period right before this one, for the
 * "↑ 3" and "New" marks. Only for sources where that is one cheap query
 * (imported history, sample data, stats.fm's explicit windows); ListenBrainz
 * and Last.fm would have to page through raw plays for it.
 */
const MOVE_SOURCES = new Set(["local", "demo", "statsfm"]);
export function usePreviousRanks(kind: "topTracks" | "topArtists", limit: number): Ranks | null {
	const { providerId, window: win } = useApp();
	const prevWin = win.previous && win.id !== "all-time" ? { id: win.id, ...win.previous } : undefined;
	const ok = MOVE_SOURCES.has(providerId) && !!prevWin;
	// Deep enough that "New" really means new, not "was 51st".
	const depth = Math.max(limit * 4, 200);
	const q = useStat<{ uri: string; name: string; artistName?: string; rank: number }[]>(kind, {
		limit: depth,
		window: prevWin,
		off: !ok,
	});
	return useMemo(() => {
		if (!ok || !q.data) return null;
		const m: Ranks = new Map<string, number>();
		for (const x of q.data) m.set(itemKey(x), x.rank);
		m.full = q.data.length >= depth;
		return m;
	}, [ok, q.data, depth]);
}

/** full: the previous list hit its limit, so a missing item may just have ranked lower. */
type Ranks = Map<string, number> & { full?: boolean };

export function moveOf(prev: Ranks | null, uri: string, rank: number): Move {
	if (!prev) return undefined;
	const was = prev.get(uri);
	if (was === undefined) return prev.full ? undefined : "new";
	return was - rank;
}

/** "Show all" only when the shelf filled its limit, so the link leads somewhere new. */
export function moreIf(list: unknown[] | undefined, limit: number, href: string): string | undefined {
	return list && list.length >= limit ? href : undefined;
}

/** Offers the next step when a period is empty: jump to all time. */
export function EmptyPeriod() {
	const { setPeriod, provider, periodId } = useApp();
	// Early in the day "Today" is empty for everyone: point to the week, which has yesterday in it.
	if (periodId === "today" && provider.periods.includes("this-week"))
		return (
			<span>
				{t("Nothing played today yet.")}{" "}
				<button type="button" className="link" onClick={() => setPeriod("this-week")}>
					{t("Show this week")}
				</button>
			</span>
		);
	return (
		<span>
			{t("No plays in this period.")}{" "}
			{provider.periods.includes("all-time") && (
				<button type="button" className="link" onClick={() => setPeriod("all-time")}>
					{t("Show all time")}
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
	tone,
	main,
}: {
	label: string;
	value: React.ReactNode;
	sub?: React.ReactNode;
	tone?: "up" | "down";
	main?: boolean;
}) {
	return (
		<div className={`stat${main ? " is-main" : ""}`}>
			<span className="stat-label">{label}</span>
			{/* Numbers roll to their new value when the period changes. */}
			<span className="stat-value">
				{typeof value === "string" && /\d/.test(value) ? <Roll text={value} /> : value}
			</span>
			{sub && <span className={`stat-sub${tone ? ` is-${tone}` : ""}`}>{sub}</span>}
		</div>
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
export const SHELF = 8;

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
	const { periodId } = useApp();
	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{kicker ?? PERIOD_LABELS[periodId]}
							<SrOnly>: </SrOnly>
						</span>
						<span className={titleIsName ? "is-genre" : undefined}>{title}</span>
					</h1>
				</div>
				{aside}
			</header>
			<div className="content">{children}</div>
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
