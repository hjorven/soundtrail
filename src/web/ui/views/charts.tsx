/**
 * World charts: what the people on stats.fm play most, with your own plays beside it. The charts are
 * public, so no account is needed; only which chart is open is sent. Yours is always all time, because
 * the question is whether you know a song, not whether you played it this month.
 */
import { type CSSProperties, useMemo } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useQuery } from "../../../app/query/useQuery";
import { useApp } from "../../../app/state";
import { LOCALE, t } from "../../../shared/i18n/i18n";
import {
	CHART_WINDOWS,
	type ChartKind,
	type ChartRow,
	type ChartWindow,
	fetchChart,
} from "../../../shared/providers/statsfm/charts";
import type { Summary } from "../../../shared/providers/types";
import { type Known, knownOf, type Own } from "../charts-core";
import { Choice, NEW_TAB, SrOnly } from "../components/basics";
import { Art, albumHref, artistHref, trackHref } from "../components/cards";
import { num } from "../components/format";
import { Icon } from "../components/icons";
import { SongShapes } from "../components/shapes";
import { listText } from "../copy-core";
import { errorText, spotifyHref, tonesFor, useReportBusy, useStat } from "../data";
import { Enter } from "../fx/motion";
import { setParams, useRoute } from "../route";
import { OtherServiceNote } from "../service-note";
import { asOf } from "../status-line";
import { useRunningWindow } from "../year-window";
import { CopyButton } from "./copy-list";
import { Page } from "./shared";

const LIMIT = 50;
/** Online sources hand out their most played up to here. */
const ONLINE_MOST = 1000;
const KINDS = ["tracks", "artists", "albums"] as const;
const QUERY = { tracks: "topTracks", artists: "topArtists", albums: "topAlbums" } as const;

const KIND: Record<ChartKind, string> = { tracks: t("Tracks"), artists: t("Artists"), albums: t("Albums") };
const RANGE: Record<ChartWindow, string> = {
	today: t("Today"),
	weeks: t("Last 4 weeks"),
	months: t("Last 6 months"),
	lifetime: t("All time"),
};

const short = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 });

const COLUMNS = {
	"--cols": "2rem 40px minmax(0, 1fr) 5.5rem 4.5rem",
	"--cols-small": "2rem 40px minmax(0, 1fr) 5.5rem 4.5rem",
	"--cols-one": "2rem 40px minmax(0, 1fr) 4.5rem",
} as CSSProperties;

/** Your own list of all time, as deep as the source goes. */
function useOwn(kind: ChartKind) {
	const { providerId } = useApp();
	const inBrowser = providerId === "local" || providerId === "demo";
	const window = useRunningWindow("all-time");
	const q = useStat<(Own & { whole?: boolean })[]>(QUERY[kind], {
		window,
		rank: "streams",
		limit: inBrowser ? Number.POSITIVE_INFINITY : ONLINE_MOST,
	});
	const summary = useStat<Summary>("summary", { window, off: providerId !== "listenbrainz" });
	const list = q.data;
	/** Nothing of yours is missing from the list, so "not in there" means "never played". */
	const complete = inBrowser || !!list?.every((x) => x.whole);
	return { q, list, complete, service: summary.data?.service };
}

function ownHref(kind: ChartKind, { name, artistName = "", id }: Own): string {
	if (kind === "artists") return artistHref(name, id);
	return kind === "albums" ? albumHref(name, artistName, id) : trackHref({ name, artistName });
}

/** One dot per place of the chart, filled where you have been. */
function Trail({ known }: { known: (Known | undefined)[] }) {
	return (
		<Enter className="wc-trail" hold={1100} aria-hidden="true">
			{known.map((k, i) => (
				<i key={i} className={k ? "is-known" : undefined} style={{ "--i": i } as CSSProperties} />
			))}
		</Enter>
	);
}

function Row({
	kind,
	row,
	known,
	tone,
	missing,
}: {
	kind: ChartKind;
	row: ChartRow;
	known?: Known;
	tone: ReturnType<typeof tonesFor>[number];
	/** What a screen reader hears where you have nothing; undefined while that isn't known. */
	missing?: string;
}) {
	const place = known && t("Rank {n}", { n: num(known.own.rank) });
	return (
		<li className="row" style={COLUMNS}>
			<span className="row-rank" aria-hidden="true">
				{row.rank}
			</span>
			<Art src={row.image} name={row.name} tone={tone} round={kind === "artists"} />
			<span className="row-main">
				{known ? (
					<a className="row-title row-link" href={ownHref(kind, known.own)} title={row.name}>
						{row.name}
					</a>
				) : (
					<a
						className="row-title row-link"
						href={spotifyHref(row.uri, `${row.name} ${row.artists?.[0] ?? ""}`.trim())}
						target="_blank"
						rel="noreferrer"
						title={row.name}
					>
						{row.name}
						<SrOnly>{NEW_TAB}</SrOnly>
						<span className="wc-out">
							<Icon name="external" size={12} />
						</span>
					</a>
				)}
				{kind !== "artists" && (
					<span className="row-sub" title={row.subtitle}>
						{row.subtitle}
					</span>
				)}
			</span>
			<span className="row-cell">
				<SrOnly>{t("Plays on stats.fm: ")}</SrOnly>
				{short.format(row.streams)}
			</span>
			<span className="row-cell is-measure">
				{known ? (
					<>
						<SrOnly>{t("Your plays: ")}</SrOnly>
						{/* stats.fm without Plus only gives the order. */}
						<strong title={place}>{known.count !== undefined ? num(known.count) : place}</strong>
					</>
				) : (
					missing && (
						<>
							<span aria-hidden="true">–</span>
							<SrOnly>{missing}</SrOnly>
						</>
					)
				)}
			</span>
		</li>
	);
}

/** How many of them are yours, and how sure that is. */
function howMany(known: (Known | undefined)[], own: { list?: unknown[]; complete: boolean }): string {
	const says = { n: num(known.filter(Boolean).length), of: num(known.length) };
	return own.complete
		? t("You know {n} of {of}.", says)
		: t("{n} of {of} are among your {most} most played.", { ...says, most: num(own.list?.length ?? 0) });
}

export function ChartsView() {
	const { provider, providerId } = useApp();
	const { params } = useRoute();
	const [h24] = useSetting("use24HourTime");
	const kind = KINDS.find((k) => k === params.get("what")) ?? "tracks";
	const range = CHART_WINDOWS.find((r) => r === params.get("range")) ?? "weeks";
	const chart = useQuery<ChartRow[]>(`web:charts:${kind}:${range}`, (signal) => fetchChart(kind, range, LIMIT, signal));
	const own = useOwn(kind);
	const ready = own.q.old || own.q.superseded ? undefined : own.list;
	const known = useMemo(
		() => (chart.data && ready ? knownOf(kind, chart.data, ready) : undefined),
		[kind, chart.data, ready],
	);
	const loading = chart.data === undefined && chart.status !== "error";
	useReportBusy(loading || (own.q.supported && !ready && own.q.status !== "error"));
	const tones = useMemo(() => tonesFor((chart.data ?? []).map((r) => r.name)), [chart.data]);
	const demo = providerId === "demo";
	const missing = known && (own.complete ? t("no plays of yours") : t("not among your most played"));
	return (
		<Page
			title={t("World charts")}
			kicker="stats.fm"
			aside={
				chart.data && (
					<CopyButton
						text={listText(
							[t("World charts"), KIND[kind], RANGE[range]],
							chart.data.map((r) => ({ rank: r.rank, name: r.name, artist: r.artists?.join(", ") })),
							[t("Source: {source}", { source: "stats.fm" })],
						)}
					/>
				)
			}
		>
			<div className="wc-choices">
				<Choice
					variant="segmented"
					legend={t("What to show")}
					hideLegend
					value={kind}
					onChange={(k) => setParams({ what: k === "tracks" ? null : k })}
					options={KINDS.map((k) => ({ value: k, label: KIND[k] }))}
				/>
				<Choice
					variant="chips"
					legend={t("Period")}
					hideLegend
					value={range}
					onChange={(r) => setParams({ range: r === "weeks" ? null : r })}
					options={CHART_WINDOWS.map((r) => ({ value: r, label: RANGE[r] }))}
				/>
			</div>
			<div className="wc-head">
				<p className="wc-says" role="status">
					{known
						? demo
							? t("The sample data is made up, so none of these names are in it.")
							: howMany(known, own)
						: "\u00a0"}
				</p>
				{known ? <Trail key={`${kind}:${range}`} known={known} /> : <div className="wc-trail" />}
				<p className="note">
					{t("Only people who use stats.fm are counted here, not the whole world. Your plays are those of all time.")}
				</p>
				{chart.error !== undefined && (
					<p className="note is-error" role="alert">
						{errorText(chart.error)}{" "}
						{chart.fetchedAt !== undefined && `${t("As of {time}.", { time: asOf(chart.fetchedAt, h24) })} `}
						<button type="button" className="link" onClick={chart.retry}>
							{t("Retry")}
						</button>
					</p>
				)}
				{own.q.status === "error" && (
					<p className="note">
						{t("{source} isn't answering, so your plays are missing here.", { source: provider.name })}
					</p>
				)}
				<OtherServiceNote page="charts" sides={[{ service: own.service, lists: true }]} />
			</div>
			{loading && <SongShapes n={LIMIT} />}
			{chart.data && (
				<div className="rank-list wc-list">
					<div className="row is-head" style={COLUMNS} aria-hidden="true">
						<span className="row-rank">#</span>
						<span />
						<span>{kind === "artists" ? t("Artist") : t("Title")}</span>
						<span className="row-cell">{t("Plays")}</span>
						<span className="row-cell is-measure">{t("You")}</span>
					</div>
					<ol className="rows">
						{chart.data.map((row, i) => (
							<Row key={row.rank} kind={kind} row={row} known={known?.[i]} tone={tones[i]} missing={missing} />
						))}
					</ol>
				</div>
			)}
		</Page>
	);
}
