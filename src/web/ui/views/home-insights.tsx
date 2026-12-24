/** The sentence and the listening style under the hero. Both open to the numbers behind them. */
import { type CSSProperties, type ReactNode, useId, useRef, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import type { Habits } from "../../../shared/providers/local/habits";
import { type PeriodWindow, type TimeSpan, windowUpTo } from "../../../shared/providers/periods";
import type { Buckets, Summary, TopArtist, TopGenre } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { useUpdateNote } from "../components/basics";
import { MIN_PLAYS } from "../components/format";
import { ALL_GENRES } from "../components/genre-artists";
import { Icon } from "../components/icons";
import { ShapeText } from "../components/shapes";
import { fitOf, itemKey, type Query, sourceInSentence, useStat } from "../data";
import {
	type Axis,
	listenerPersona,
	noStyle,
	type Persona,
	type Statement,
	type StyleAnswers,
	statement,
	styleGaps,
	styleInput,
	styleParts,
	type TopChange,
	tooLittle,
} from "../insights";
import { MIN_FOR_WINNER } from "../winner";
import { MOVE_SOURCES, SHELF } from "./shared";

/** The same list the rank marks compare with, so it costs no extra request. */
const BEFORE = 200;

function useBefore(): Query<TopArtist[]> {
	const { providerId, window: win } = useApp();
	const window =
		win.previous && win.id !== "all-time"
			? { id: win.id, ...win.previous, comparedWith: { start: win.start, end: win.end } }
			: undefined;
	return useStat<TopArtist[]>("topArtists", {
		limit: BEFORE,
		window,
		off: !window || !MOVE_SOURCES.has(providerId),
	});
}

/** The days `before` is about: up to the time it was asked for, or to the last entry of an import. */
function spanBefore(win: PeriodWindow, before: Query<TopArtist[]>, last: number | undefined) {
	return last === undefined ? (before.span ?? win.previous) : windowUpTo(win, last + 1).previous;
}

/** Level in what the list is ranked by, plays or listening time. */
const level = (a: TopArtist, b: TopArtist | undefined, rank: RankMode) =>
	!!b && (rank === "minutes" ? a.durationMs === b.durationMs : a.count === b.count);

/** Exported for its test. */
export function topChange(
	[top, second]: TopArtist[],
	before: TopArtist[] | undefined,
	rank: RankMode,
	span: TimeSpan | undefined,
	yesterday: boolean,
): TopChange | undefined {
	// Nothing before, or a handful of plays, is nothing to compare with.
	if (!top || !span || !before?.length || before.reduce((n, a) => n + (a.count ?? MIN_PLAYS), 0) < MIN_PLAYS)
		return undefined;
	// A number 1 is only news with a few plays and nobody level with it, now and back then.
	if ((top.count ?? 0) < MIN_FOR_WINNER || level(top, second, rank) || level(before[0], before[1], rank))
		return undefined;
	const at = before.findIndex((a) => itemKey(a) === itemKey(top));
	const complete = before.length < BEFORE;
	return { before: at < 0 ? undefined : at + 1, other: before[0].name, complete, span, yesterday };
}

interface Said {
	said: Statement | null;
	style: Persona | null;
	/** Why there is no style, if that can be said. */
	why?: string;
}

export function Insights() {
	const { window: win, rank, provider, source } = useApp();
	const [h24] = useSetting("use24HourTime");
	const summary = useStat<Summary>("summary");
	const artists = useStat<TopArtist[]>("topArtists", { limit: SHELF });
	// The same hours as the "Busiest hour" tile below, so the style can't contradict it.
	const hourly = useStat<Buckets>("hourly", { window: win });
	const genres = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES });
	const habits = useStat<Habits>("habits");
	const before = useBefore();

	const inputs = [summary, artists, hourly, genres, habits, before].filter((q) => q.supported);
	const ready = inputs.every((q) => q.data !== undefined || q.status === "error");
	const answers: StyleAnswers = { summary, artists, hourly, genres, habits };
	const input = styleInput(answers);
	const gaps = styleGaps(answers);
	const whole = !gaps.lost && !gaps.apart;
	const style: Pick<Said, "style" | "why"> = {
		style: whole ? listenerPersona(input, h24) : null,
		// With an answer missing nobody knows whether there is a style, unless there are too few plays for any.
		why: whole || tooLittle(input) ? noStyle(input, win, sourceInSentence(provider)) : undefined,
	};
	// After a sleep the answers come in one by one: until all are from now, the style from before stays.
	const about = `${source}:${win.id}:${win.start}:${rank}`;
	const lastStyle = useRef({ about, style });
	const parts = styleParts(answers);
	const between = parts.some((q) => q.old) || (gaps.apart && fitOf(parts) === "waiting");
	if (!between) lastStyle.current = { about, style };
	// Only once every input is in, so nothing flips while the page loads.
	const span = spanBefore(win, before, summary.data?.lastEntryAt);
	const change = topChange(artists.data ?? [], before.data, rank, span, win.id === "today");
	const fresh: Said | undefined = ready
		? {
				said: statement(habits.data, change, summary.data?.plays ?? 0, h24),
				...(lastStyle.current.about === about ? lastStyle.current.style : style),
			}
		: undefined;
	// The answers for a new period come in one by one. A sentence made of both periods would be
	// wrong for either, so the old ones stay, dimmed, until all are in.
	const late = inputs.find((q) => q.old);
	const shown = useRef(fresh);
	if (!late) shown.current = fresh;
	const { note, dim } = useUpdateNote({ refreshing: !!late, error: undefined, old: late?.old });
	return (
		<>
			{note}
			{shown.current ? (
				<Sentences {...shown.current} dim={dim} />
			) : (
				<div className="insights is-waiting" aria-hidden="true">
					<ShapeText width="min(100%, 24rem)" />
					<ShapeText width="min(90%, 34rem)" />
				</div>
			)}
		</>
	);
}

function Sentences({ said, style, why, dim }: Said & { dim: boolean }) {
	// One at a time, so there is one Mint mark. It stays open over a change of period.
	const [open, setOpen] = useState<"said" | "style" | null>(null);
	if (!said && !style && !why) return null;
	const toggle = (which: "said" | "style") => setOpen(open === which ? null : which);
	return (
		<div className={dim ? "insights is-old" : "insights"}>
			{said && (
				<Claim open={open === "said"} onToggle={() => toggle("said")} proof={<Proof of={said} />}>
					{said.text}
				</Claim>
			)}
			{style ? (
				<Claim open={open === "style"} onToggle={() => toggle("style")} proof={<Style of={style} />}>
					{t("Your type:")} <strong>{style.name}</strong>. {style.proof}
				</Claim>
			) : (
				why && <p className="insights-early">{why}</p>
			)}
		</div>
	);
}

/** A sentence as a button; tapping it shows the numbers it was made from. */
function Claim({
	open,
	onToggle,
	proof,
	children,
}: {
	open: boolean;
	onToggle: () => void;
	proof: ReactNode;
	children: ReactNode;
}) {
	const id = useId();
	return (
		<div className="claim">
			<button type="button" className="claim-text" aria-expanded={open} aria-controls={id} onClick={onToggle}>
				<span>{children}</span>
				<Icon name="chevronDown" size={16} />
			</button>
			<div id={id} hidden={!open} className="claim-proof">
				{open && proof}
			</div>
		</div>
	);
}

function Proof({ of }: { of: Statement }) {
	return (
		<>
			<dl className={of.rows.some((r) => r.part !== undefined) ? "proof has-bars" : "proof"}>
				{of.rows.map((r, i) => (
					<div key={r.label} className={r.on ? "is-on" : undefined}>
						<dt>{r.label}</dt>
						{r.part !== undefined && (
							<dd className="proof-bar" aria-hidden="true">
								<span style={{ width: `${r.part * 100}%`, "--i": i } as CSSProperties} />
							</dd>
						)}
						<dd>{r.value}</dd>
					</div>
				))}
			</dl>
			{of.note && <p className="claim-note">{of.note}</p>}
			<a className="text-link" href={of.link.href}>
				{of.link.label}
			</a>
		</>
	);
}

function Style({ of }: { of: Persona }) {
	return (
		<>
			<p className="claim-note">{of.why}</p>
			{of.measured && <p className="claim-note">{of.measured}</p>}
			<ul className="axes">
				{of.axes.map((a, i) => (
					<AxisRow key={a.id} of={a} i={i} />
				))}
			</ul>
			<a className="text-link" href="#/share?what=persona">
				{t("Make it a card")}
			</a>
		</>
	);
}

function AxisRow({ of, i }: { of: Axis; i: number }) {
	return (
		<li className={of.decides ? "axis is-on" : "axis"}>
			<span className="axis-from">{of.from}</span>
			<span className="axis-line" aria-hidden="true">
				<span style={{ left: `${of.at * 100}%`, "--i": i } as CSSProperties} />
			</span>
			<span className="axis-to">{of.to}</span>
			<span className="axis-value">{of.value}</span>
		</li>
	);
}
