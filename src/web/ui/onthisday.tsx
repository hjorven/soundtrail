/**
 * "On this day": what you played on today's date one, two and five years
 * ago. Only for sources that can answer a single past day cheaply (the
 * imported history, sample data, and ListenBrainz's listens); stats.fm and
 * Last.fm aggregate by longer ranges. The shelf hides itself when no year
 * has plays, so it never shows an empty promise.
 */
import { useMemo } from "react";
import { useApp } from "../../app/state";
import { LOCALE, t, tn } from "../../shared/i18n/i18n";
import type { PeriodWindow } from "../../shared/providers/periods";
import type { TopTrack } from "../../shared/providers/types";
import { Shelf } from "./components/basics";
import { Art } from "./components/cards";
import { num } from "./components/format";
import { itemKey, useStat } from "./data";

const SOURCES = new Set(["local", "demo", "listenbrainz"]);
const YEARS = [1, 2, 5] as const;

function dayWindow(yearsAgo: number): PeriodWindow {
	const now = new Date();
	const y = now.getFullYear() - yearsAgo;
	const m = now.getMonth();
	// Feb 29 in a year without one: Feb 28, not Mar 1.
	const d = Math.min(now.getDate(), new Date(y, m + 1, 0).getDate());
	return { id: "today", start: new Date(y, m, d).getTime(), end: new Date(y, m, d + 1).getTime() };
}

function label(yearsAgo: number, start: number): string {
	const date = new Date(start).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
	return `${yearsAgo === 1 ? t("A year ago") : t("{n} years ago", { n: yearsAgo })} · ${date}`;
}

export function OnThisDay() {
	const { providerId } = useApp();
	const on = SOURCES.has(providerId);
	// The date is part of the windows: the next render after midnight shows the new day.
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
		<Shelf title={t("On this day")}>
			<div className="otd">
				{years.map(({ q, n, win }) => (
					<section key={n} className="otd-year" aria-label={label(n, win.start)}>
						<p className="kicker">{label(n, win.start)}</p>
						<ol className="otd-list">
							{q.data?.map((t) => (
								<li key={itemKey(t)}>
									<Art src={t.image} name={t.name} />
									<span className="otd-text">
										<span className="otd-name">{t.name}</span>
										<span className="muted small">
											{t.artistName}
											{t.count !== undefined && ` · ${tn(t.count, "{n} play", "{n} plays", num(t.count))}`}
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
