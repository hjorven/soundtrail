/** History: the latest plays, on Home as a short list, on their own page as a trail. */
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { LANG, LOCALE, t } from "../../../shared/i18n/i18n";
import { dateKey } from "../../../shared/providers/periods";
import type { RecentPlay } from "../../../shared/providers/types";
import { Loaded, NEW_TAB, SrOnly } from "../components/basics";
import { Art } from "../components/cards";
import { ago, duration } from "../components/format";
import { spotifyHref, useRecent } from "../data";
import { Enter } from "../fx/motion";
import { type TrailPlay, trailDays } from "../history-core";
import { isEmpty, Page } from "./shared";

/** One play: cover, song, artist, and when. The same on Home and in the trail. */
function RecentRow({ play: p, when }: { play: RecentPlay; when: ReactNode }) {
	return (
		<div className="row is-recent">
			<Art src={p.image} name={p.name} />
			<span className="row-main">
				<a
					className="row-title row-link"
					href={spotifyHref(p.uri, `${p.name} ${p.artistName}`)}
					target="_blank"
					rel="noreferrer noopener"
				>
					{p.name}
					<SrOnly>{NEW_TAB}</SrOnly>
				</a>
				<span className="row-sub">{p.artistName}</span>
			</span>
			<span className="row-cell">
				<SrOnly>{t("played ")}</SrOnly>
				{when}
			</span>
		</div>
	);
}

const playKey = (p: RecentPlay) => `${p.uri}${p.name}${p.playedAt}`;

export function RecentList({ limit }: { limit: number }) {
	const q = useRecent<RecentPlay[]>(limit);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={t("Nothing played yet.")} skeleton={<div className="skeleton tall" />}>
			{(d) => (
				<ol className="rows">
					{d.map((p) => (
						<li key={playKey(p)}>
							<RecentRow play={p} when={ago(p.playedAt)} />
						</li>
					))}
				</ol>
			)}
		</Loaded>
	);
}

function dayName(date: string): string {
	const now = new Date();
	if (date === dateKey(now.getTime())) return t("Today");
	if (date === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime())) return t("Yesterday");
	const d = new Date(`${date}T00:00`);
	const year = d.getFullYear() === now.getFullYear() ? undefined : "numeric";
	return d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long", year });
}

const Line = ({ kind, at = "" }: { kind: TrailPlay["up"]; at?: string }) =>
	kind ? <i className={`ht-line${kind === "dots" ? " is-dots" : ""}${at}`} aria-hidden="true" /> : null;

/** The whole line in about a second, however many plays fit on the screen. */
const DRAW_MS = 1000;
const ROW_PX = 56;
const STEPS = [50, 200, 500];
/** How far the list was opened, kept for the visit: coming back from a song finds its place again. */
let opened = 0;

function Trail({ plays }: { plays: RecentPlay[] }) {
	const [h24] = useSetting("use24HourTime");
	const clock = (at: number) =>
		new Date(at).toLocaleTimeString(LOCALE, {
			hour: h24 || LANG === "de" ? "2-digit" : "numeric",
			minute: "2-digit",
			hourCycle: h24 || LANG === "de" ? "h23" : "h12",
		});
	// Only what is on the first screen draws; further down the line is simply there.
	const [rows] = useState(() => Math.min(24, Math.max(6, Math.ceil(window.innerHeight / ROW_PX))));
	const step = DRAW_MS / rows;
	const drawn = (i: number) => ({
		className: i < rows ? "is-drawn" : undefined,
		style: i < rows ? ({ "--d": `${Math.round((rows - 1 - i) * step)}ms` } as CSSProperties) : undefined,
	});
	return (
		<Enter className="ht" hold={1700} style={{ "--step": `${Math.round(step)}ms` } as CSSProperties}>
			{trailDays(plays).map((day) => {
				const first = drawn(day.plays[0].index);
				return (
					<section key={day.date} className="ht-day">
						<h2 className={`ht-date ${first.className ?? ""}`} style={first.style}>
							<Line kind={day.plays[0].up} />
							{dayName(day.date)}
						</h2>
						<ol className="rows">
							{day.plays.map(({ play, index, pause, up, down }) => (
								<li key={playKey(play)} {...drawn(index)}>
									<div className="ht-play">
										<Line kind={up} at=" is-up" />
										<Line kind={down} at=" is-down" />
										<i className={`ht-dot${index === 0 ? " is-now" : ""}`} aria-hidden="true" />
										<RecentRow
											play={play}
											when={<time dateTime={new Date(play.playedAt).toISOString()}>{clock(play.playedAt)}</time>}
										/>
									</div>
									{pause && (
										<p className="ht-gap">
											<Line kind="dots" />
											{t("{time} in between", { time: duration(pause) })}
										</p>
									)}
								</li>
							))}
						</ol>
					</section>
				);
			})}
		</Enter>
	);
}

function HistoryTrail() {
	const [step, setStep] = useState(opened);
	const limit = STEPS[step];
	const q = useRecent<RecentPlay[]>(limit);
	const box = useRef<HTMLDivElement>(null);
	const had = useRef(0);
	const n = q.data?.length ?? 0;
	// The button moves down or goes away: go on reading at the first play it brought.
	useEffect(() => {
		if (!had.current || n <= had.current) return;
		box.current?.querySelectorAll<HTMLElement>(".row-link")[had.current]?.focus({ preventScroll: true });
		had.current = 0;
	}, [n]);
	const more = () => {
		had.current = n;
		opened = step + 1;
		setStep(opened);
	};
	return (
		<div ref={box}>
			<Loaded q={q} empty={isEmpty} emptyText={t("Nothing played yet.")} skeleton={<div className="skeleton tall" />}>
				{(d) => <Trail plays={d} />}
			</Loaded>
			{n >= limit && step < STEPS.length - 1 && (
				<button type="button" className="btn-outline ht-more" onClick={more}>
					{t("Show more")}
				</button>
			)}
		</div>
	);
}

export const HistoryView = () => (
	<Page title={t("History")} kicker={t("Latest first")}>
		<HistoryTrail />
	</Page>
);
