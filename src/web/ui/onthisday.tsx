/**
 * "On this day": what you played on today's date one, two and five years
 * ago. Only for sources that can answer a single past day cheaply (the
 * imported history, sample data, and ListenBrainz's listens); stats.fm and
 * Last.fm aggregate by longer ranges. The shelf hides itself when no year
 * has plays, so it never shows an empty promise.
 */
import { useMemo } from "react";
import { useApp } from "../../app/state";
import type { PeriodWindow } from "../../shared/providers/periods";
import type { TopTrack } from "../../shared/providers/types";
import { Art, num, Shelf } from "./components";
import { useStat } from "./data";

const SOURCES = new Set(["local", "demo", "listenbrainz"]);
const YEARS = [1, 2, 5] as const;

function dayWindow(yearsAgo: number): PeriodWindow {
	const now = new Date();
	const start = new Date(now.getFullYear() - yearsAgo, now.getMonth(), now.getDate()).getTime();
	const end = new Date(now.getFullYear() - yearsAgo, now.getMonth(), now.getDate() + 1).getTime();
	return { id: "today", start, end };
}

function label(yearsAgo: number, start: number): string {
	const date = new Date(start).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
	return `${yearsAgo === 1 ? "A year" : `${yearsAgo} years`} ago · ${date}`;
}

export function OnThisDay() {
	const { providerId } = useApp();
	const on = SOURCES.has(providerId);
	// The date is part of the window, so the shelf rolls over at midnight with the page.
	const today = new Date().toDateString();
	// biome-ignore lint/correctness/useExhaustiveDependencies: recompute when the date changes
	const wins = useMemo(() => YEARS.map(dayWindow), [today]);
	const a = useStat<TopTrack[]>("topTracks", { window: wins[0], limit: 3, off: !on });
	const b = useStat<TopTrack[]>("topTracks", { window: wins[1], limit: 3, off: !on });
	const c = useStat<TopTrack[]>("topTracks", { window: wins[2], limit: 3, off: !on });
	if (!on) return null;
	const years = [a, b, c]
		.map((q, i) => ({ q, n: YEARS[i], win: wins[i] }))
		.filter((y) => y.q.data && y.q.data.length > 0);
	if (!years.length) return null;
	return (
		<Shelf title="On this day">
			<div className="otd">
				{years.map(({ q, n, win }) => (
					<section key={n} className="otd-year" aria-label={label(n, win.start)}>
						<p className="kicker">{label(n, win.start)}</p>
						<ol className="otd-list">
							{q.data?.map((t) => (
								<li key={t.uri}>
									<Art src={t.image} name={t.name} />
									<span className="otd-text">
										<span className="otd-name">{t.name}</span>
										<span className="muted small">
											{t.artistName}
											{t.count !== undefined && ` · ${num(t.count)} ${t.count === 1 ? "play" : "plays"}`}
										</span>
									</span>
								</li>
							))}
						</ol>
					</section>
				))}
			</div>
		</Shelf>
	);
}
