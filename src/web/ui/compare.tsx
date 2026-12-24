/**
 * Compare: how close two people's listening is, or two periods of your own.
 *
 * Three ways in, none needs a server:
 * - a link that carries your top artists (see compare-core.ts), for friends
 *   on any source, the Spotify export included;
 * - a ListenBrainz username, read from its public stats and asked again when
 *   the period changes;
 * - you against you: any two periods the source can answer for.
 *
 * Both sides are always counted in plays, also while the lists are sorted by time.
 *
 * The page only says what it knows. Periods are called the same when their
 * days are; an artist is only new to you after a look at your whole history.
 *
 * One showpiece: two rings, you in Mint ("this one"), them in Paper, drawn
 * as far apart as your tastes are. A new period moves them to their new
 * distance. Below, a line per artist you share (compare-lines.tsx), then plain lists.
 */
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { genreTitle } from "../../app/format";
import { useSetting } from "../../app/hooks/useSetting";
import { type QueryResult, useQuery } from "../../app/query/useQuery";
import { useApp } from "../../app/state";
import { lookupCoverage } from "../../shared/enrichment/artists";
import { t } from "../../shared/i18n/i18n";
import { HttpError } from "../../shared/net/http";
import { isValidLbUsername, type LbArtistsPayload, lbGet, statsPath } from "../../shared/providers/listenbrainz/client";
import {
	ANY_WINDOW_SOURCES,
	canShow,
	type PeriodId,
	type PeriodWindow,
	periodLabel,
	periodWindow,
} from "../../shared/providers/periods";
import type { Summary, TopArtist, TopGenre } from "../../shared/providers/types";
import { getSetting } from "../../shared/settings/registry";
import { announce, focusHeading } from "./a11y";
import {
	type Comparison,
	compareTastes,
	countedUntil,
	encodeTaste,
	firstSides,
	listenBrainzPartner,
	MAX_NAME,
	MEASURE,
	matchPercent,
	matchWords,
	normName,
	ownPartner,
	type Partner,
	rankWeight,
	readPartner,
	type SideId,
	type SideOptions,
	sameSide,
	sharedDays,
	sideLabel,
	sideOptions,
	sideWindow,
	spanDates,
	spanLabel,
	spanOf,
	spanOfList,
	statsSpan,
	type Taste,
	windowOfDays,
} from "./compare-core";
import { CompareLines } from "./compare-lines";
import { friendMet, friendWaits } from "./compare-return";
import { Busy, NEW_TAB, SrOnly } from "./components/basics";
import { num } from "./components/format";
import { useLookup } from "./components/genre-lookup";
import { Icon } from "./components/icons";
import { dataBeside, errorText, fitOf, spotifyHref, useReportBusy, useStat } from "./data";
import { Roll, useMotion } from "./fx/motion";
import { periodInside, periodQuoted } from "./period-words";
import { PrivateNote } from "./private-note";
import { OtherServiceNote } from "./service-note";
import { Field } from "./sources/parts";
import { useNow, useRunningWindow } from "./year-window";

const COPY_FAILED = t("Couldn't copy. Select the link below and copy it yourself.");

const STORE = "soundtrail:compare-with";
const TOP = 50;
/** For "have you ever played them": all artists of a history kept here; online sources hand out up to 1,000. */
const EVERYONE = 100_000;
const ONLINE_MOST = 1000;

/** History kept in this browser (or made up for the demo): it knows every play. */
const isOwnHistory = (id: string) => id === "local" || id === "demo";

/** Their data can end before today, and only the summary says so. The other services count up to now. */
const endsEarlier = (id: string) => isOwnHistory(id) || id === "listenbrainz";

const LB_RANGE: Partial<Record<PeriodId, string>> = {
	"this-week": "this_week",
	"this-month": "this_month",
	"last-month": "month",
	"this-year": "this_year",
	"all-time": "all_time",
};

function readStored(): string | null {
	try {
		return localStorage.getItem(STORE);
	} catch {
		return null;
	}
}

function writeStored(code: string | null): void {
	try {
		if (code) localStorage.setItem(STORE, code);
		else localStorage.removeItem(STORE);
	} catch {
		// Private mode: the link still works, it just isn't remembered.
	}
}

/** "name", "@name" or "listenbrainz.org/user/name/..." -> "name". */
function lbName(input: string): string {
	const s = input.trim();
	const m = /listenbrainz\.org\/user\/([^/?#]+)/i.exec(s);
	try {
		return m ? decodeURIComponent(m[1]) : s.replace(/^@/, "");
	} catch {
		return m ? m[1] : s;
	}
}

async function lbTaste(name: string, period: PeriodId): Promise<Taste> {
	const p: PeriodId = LB_RANGE[period] ? period : "all-time";
	const r = await lbGet<LbArtistsPayload>(statsPath(name, "artists"), { range: LB_RANGE[p], count: 50 }).catch(
		(err) => {
			// errorText would point to Sources, which is about your own account.
			if (err instanceof HttpError && err.kind === "not-found")
				throw new Error(t("No ListenBrainz user called {name}.", { name }));
			// Named, or it would sound as if your own source were down.
			if (err instanceof HttpError && (err.kind === "server" || err.kind === "bad-response"))
				throw new HttpError(
					err.kind,
					t("ListenBrainz isn't answering properly right now. Try again later."),
					err.status,
					err.retryAfterMs,
				);
			throw err;
		},
	);
	const artists = (r?.payload.artists ?? []).map((a) => [a.artist_name, a.listen_count] as [string, number]);
	if (!artists.length)
		throw new Error(
			t("ListenBrainz has no stats for {name} yet ({period}).", { name, period: periodInside(periodLabel(p)) }),
		);
	return { name, ...statsSpan(p, r?.payload ?? {}, Date.now()), artists, genres: [] };
}

/** The answer that proved a name right, so the result doesn't ask for it a second time. */
let justFetched: { key: string; taste: Taste } | null = null;

const lbKey = (name: string, period: PeriodId) => `web:lb-friend:${name.toLowerCase()}:${period}`;

function useListenBrainzFriend(name: string | null, period: PeriodId): QueryResult<Taste> {
	const key = name === null ? null : lbKey(name, period);
	return useQuery<Taste>(key, async () => {
		const ready = justFetched?.key === key ? justFetched?.taste : undefined;
		justFetched = null;
		return ready ?? lbTaste(name ?? "", period);
	});
}

/** Plays where the source has them, otherwise minutes. */
const weight = (a: TopArtist) => a.count || Math.max(1, Math.round((a.durationMs ?? 0) / 60_000));

/** stats.fm without Plus gives neither: then only the order is known, and the link says so. */
const onlyRanks = (list: TopArtist[]) => list.some((a) => a.count === undefined && a.durationMs === undefined);

/** Genres by their share, or by their place where the source has none. */
const genreWeights = (tags: TopGenre[]): [string, number][] => {
	const known = tags.some((g) => g.share);
	return tags.map((g, i) => [g.name, known ? Math.max(1, Math.round((g.share ?? 0) * 1000)) : rankWeight(i)]);
};

interface Mine {
	/** Your list; while another period loads, still the one before, with its own days. */
	taste?: Taste;
	/** False while `taste` belongs to another period than the one asked for, or parts of it are still on their way. */
	current: boolean;
	/** Plays were imported or deleted and aren't counted yet: what was there before is wrong. */
	superseded: boolean;
	/** Set when the list is the service's own statistics. */
	service?: Summary["service"];
	error?: unknown;
	retry(): void;
}

/**
 * Your own side: top artists and genres, and the days they really cover. For the period of the
 * bar, or for a `window`; `days` names one that ends elsewhere than the period it is called after.
 */
function useMine({ window: own, days }: { window?: PeriodWindow; days?: string } = {}): Mine {
	const { providerId, source, window: bar } = useApp();
	const win = own ?? bar;
	const opts = { window: own, part: days, rank: MEASURE };
	const artists = useStat<TopArtist[]>("topArtists", { ...opts, limit: TOP });
	const genres = useStat<TopGenre[]>("topGenres", { ...opts, limit: 10 });
	// An export ends somewhere, often weeks before today; ListenBrainz's statistics are a day or more old.
	const summary = useStat<Summary>("summary", { ...opts, off: !endsEarlier(providerId) });
	const parts = [artists, genres, summary];
	const superseded = parts.some((q) => q.superseded);
	// Without its end the list would pass for one up to today.
	const failed = [artists, summary].find((q) => q.supported && q.data === undefined && q.status === "error");
	const key = `${source}|${win.id}|${win.start}|${days ?? ""}`;
	const ready = artists.data !== undefined && !failed && fitOf(parts) !== "waiting";
	const held = useRef<{ key: string; source: string; taste: Taste }>(undefined);
	const { data: list } = artists;
	const tags = dataBeside(genres, artists);
	const until = summary.data && countedUntil(summary.data, list?.[0]?.countedAt);
	const service = summary.old ? undefined : summary.data?.service;
	const incomplete = !!(service?.missing || service?.removed);
	const sample = providerId === "demo";
	// The end of a running window moves every minute; its date is what counts.
	const { from, to } = days
		? spanOf(win, until)
		: spanOfList(win, artists.fetchedAt ?? win.end - 1, getSetting("weekStart"), until);
	const taste = useMemo<Taste | undefined>(() => {
		if (!ready || !list) return undefined;
		const ranks = onlyRanks(list);
		return {
			period: win.id,
			...(from && { from }),
			to,
			...(sample && { sample }),
			...(ranks && { ranks }),
			...(incomplete && { incomplete }),
			artists: list.map((a, i) => [a.name, ranks ? rankWeight(i) : weight(a)]),
			genres: genreWeights(tags ?? []),
		};
	}, [ready, list, tags, win.id, from, to, sample, incomplete]);
	if (superseded) held.current = undefined;
	if (taste) held.current = { key, source, taste };
	const last = held.current?.source === source ? held.current : undefined;
	return {
		taste: last?.taste,
		current: ready && last?.key === key,
		superseded,
		service,
		error: failed?.error,
		retry: () => failed?.retry(),
	};
}

/**
 * Set by a press that starts a comparison: the result, or what went wrong, then comes into view
 * and takes the focus.
 */
let revealNext = false;

/** Brings the result to the top of the page, below the sticky bar, once it is there. */
function useReveal(ready: boolean) {
	const ref = useRef<HTMLElement>(null);
	useEffect(() => {
		if (!ready || !revealNext) return;
		revealNext = false;
		// After the page change has put its own scroll position and focus.
		requestAnimationFrame(() => {
			ref.current?.scrollIntoView({ block: "start" });
			ref.current?.querySelector<HTMLElement>(".cmp-pct, .cmp-says")?.focus({ preventScroll: true });
		});
	}, [ready]);
	return ref;
}

export function CompareView({ connected, code }: { connected: boolean; code: string | null }) {
	const { providerId, periodId, setProvider } = useApp();
	// A link wins over the remembered friend; a broken one must not erase them.
	const [partner, setPartner] = useState<Partner | null>(() => {
		const stored = readStored();
		return (code && readPartner(code)) || (stored ? readPartner(stored) : null);
	});
	// A new comparison starts afresh, also with the same friend again.
	const [round, setRound] = useState(0);
	// A remembered comparison is above the forms: they wait until it has its size, or it would push them away.
	const [arrived, setArrived] = useState(false);
	const badLink = !!code && readPartner(code)?.kind !== "link";

	// Remembered, so it survives connecting a source first.
	useEffect(() => {
		if (code && readPartner(code)?.kind === "link") writeStored(code);
	}, [code]);

	const choose = (next: string | null, reveal = true) => {
		writeStored(next);
		revealNext = next !== null && reveal;
		// The address must not bring the old friend back on a reload. A real navigation, so
		// opening the same link again counts as a new link; the page then starts from what is stored.
		if (code) location.hash = "#/compare";
		else {
			setPartner(next ? readPartner(next) : null);
			if (reveal) setRound(round + 1);
		}
		// The pressed button goes with the result.
		if (next === null) requestAnimationFrame(() => focusHeading());
	};

	const friendName =
		partner?.kind === "link" ? partner.taste.name : partner?.kind === "listenbrainz" ? partner.name : undefined;
	const waits = !!partner && partner.kind !== "me" && (!connected || providerId === "demo");
	useEffect(() => (waits ? friendWaits(friendName) : friendMet()), [waits, friendName]);
	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{t("With a friend, or with yourself")}
							<SrOnly>: </SrOnly>
						</span>
						<span>{t("Compare")}</span>
					</h1>
					<p className="muted cmp-lead">
						{t("See how close your listening is to a friend's, or to your own from another time.")}
					</p>
				</div>
			</header>
			<div className="content compare">
				{badLink && (
					<p className="note is-error" role="alert">
						{t("This compare link is broken or cut off. Ask for it again, and paste all of it.")}
						{partner && partner.kind !== "me" && connected
							? ` ${t("Below is your last comparison, with {name}.", { name: friendName ?? t("a friend") })}`
							: ""}
					</p>
				)}
				{!connected ? (
					<NotConnected
						friend={partner && partner.kind !== "me" ? { name: friendName } : null}
						onDemo={() => setProvider("demo")}
					/>
				) : (
					<>
						{partner?.kind === "me" ? (
							<OwnResult
								key={providerId}
								a={partner.a}
								b={partner.b}
								onSides={(a, b) => choose(ownPartner(a, b), false)}
								onForget={() => choose(null)}
								onArrived={setArrived}
							/>
						) : (
							partner && (
								<FriendResult
									key={`${providerId}|${round}|${partner.kind === "link" ? encodeTaste(partner.taste) : partner.name}`}
									partner={partner}
									onForget={() => choose(null)}
									onArrived={setArrived}
								/>
							)
						)}
						{(arrived || !partner) && (
							<div className="cmp-ways">
								<SendLink key={providerId} />
								<WithListenBrainz periodId={periodId} onFriend={(name) => choose(listenBrainzPartner(name))} />
								{partner?.kind !== "me" && <WithYourself onSides={(a, b) => choose(ownPartner(a, b))} />}
							</div>
						)}
					</>
				)}
			</div>
		</>
	);
}

function NotConnected({ friend, onDemo }: { friend: { name?: string } | null; onDemo: () => void }) {
	return (
		<section className="panel cmp-panel">
			<h2>
				{friend ? t("{name} sent you their listening", { name: friend.name ?? t("A friend") }) : t("Bring yours first")}
			</h2>
			<p className="muted">
				{friend
					? t(
							"Connect your own listening to see how close you are. The link is remembered, so you can come back here after.",
						)
					: t("Connect your listening, then send your link to a friend or enter their ListenBrainz name.")}
			</p>
			<div className="cmp-actions">
				<a className="btn" href="#/sources">
					{t("Connect my listening")}
				</a>
				<button type="button" className="btn-outline" onClick={onDemo}>
					{t("Try it with sample data")}
				</button>
			</div>
		</section>
	);
}

/* ---------------- Result ---------------- */

/** Yours is the smaller ring, so at 100% it sits inside theirs and both can be seen. */
const RING_YOU = 52;
const RING_THEM = 64;

/** Touching-apart at 0%, one inside the other at 100%. */
function Rings({ match }: { match: number }) {
	const motion = useMotion();
	const gap = (RING_YOU + RING_THEM + 16) * (1 - match);
	return (
		<svg viewBox="0 0 320 160" className={`cmp-rings${motion ? " is-moving" : ""}`} aria-hidden="true">
			<g className="cmp-slide" style={{ transform: `translateX(${gap / 2}px)` }}>
				<circle className="cmp-ring cmp-ring-them" cx={160} cy={80} r={RING_THEM} />
			</g>
			<g className="cmp-slide" style={{ transform: `translateX(${-gap / 2}px)` }}>
				<circle className="cmp-ring cmp-ring-you" cx={160} cy={80} r={RING_YOU} />
			</g>
		</svg>
	);
}

type OnArrived = (arrived: true) => void;

/** Tells the page, before it is painted, that nothing above the forms will change its height any more. */
function useArrived(there: boolean, onArrived: OnArrived) {
	useLayoutEffect(() => {
		if (there) onArrived(true);
	}, [there, onArrived]);
}

/** The rings to come, with what is going on where the number will be. */
function Comparing() {
	return (
		<div className="cmp-show">
			<div className="cmp-figure shapes" aria-hidden="true">
				<svg viewBox="0 0 320 160" className="cmp-rings" aria-hidden="true">
					<circle className="cmp-ring" cx={160} cy={80} r={RING_THEM} />
					<circle className="cmp-ring" cx={160} cy={80} r={RING_YOU} />
				</svg>
				<p className="cmp-legend">{"\u00a0"}</p>
			</div>
			<p className="note cmp-score">
				<Busy text={t("Comparing")} />
			</p>
		</div>
	);
}

/** Rings, which one is whose, the number and its words. */
function Score({
	result,
	you,
	them,
	spoken,
	children,
}: {
	result: Comparison;
	you: string;
	them: string;
	/** What the number means, for screen readers. */
	spoken: string;
	children: ReactNode;
}) {
	const pct = matchPercent(result.match);
	return (
		<div className="cmp-show">
			<div className="cmp-figure">
				<Rings match={result.match} />
				<ul className="cmp-legend">
					<li className="is-you">{you}</li>
					<li className="is-them">{them}</li>
				</ul>
			</div>
			<div className="cmp-score">
				<h2 className="cmp-pct" tabIndex={-1}>
					<Roll text={t("{n}%", { n: pct === 0 && result.match > 0 ? "<1" : pct })} />
					<SrOnly>{spoken}</SrOnly>
				</h2>
				<p className="cmp-words">{matchWords(result.match)}</p>
				{children}
				{!result.byRank && <p className="muted small">{t("Compared by plays, not by listening time.")}</p>}
			</div>
		</div>
	);
}

/** An artist you play: to their page. */
function MyArtist({ name }: { name: string }) {
	return (
		<a className="cmp-link" href={`#/artist?name=${encodeURIComponent(name)}`}>
			{name}
		</a>
	);
}

function Problem({ error, onRetry, reveal = false }: { error: unknown; onRetry: () => void; reveal?: boolean }) {
	return (
		<p className="note is-error cmp-says" role="alert" tabIndex={-1}>
			{errorText(error)}{" "}
			<button
				type="button"
				className="link"
				onClick={() => {
					// The button goes while it loads.
					revealNext = reveal;
					onRetry();
				}}
			>
				{t("Retry")}
			</button>
		</p>
	);
}

/**
 * Every artist you have played, by normalized name. `complete` when the source knows all your
 * plays; an online source only hands out its most played, so there "never" can't be said.
 * `service`: the list is ListenBrainz's own, of all time whatever period is in the bar.
 */
function useHeard() {
	const { provider, providerId, source } = useApp();
	const own = isOwnHistory(providerId);
	const fn = provider.topArtists;
	const q = useQuery<{ names: string[]; service?: Summary["service"] }>(
		fn ? `web:${source}:heard` : null,
		async (signal) => {
			const all = { window: periodWindow("all-time"), rank: MEASURE, limit: own ? EVERYONE : ONLINE_MOST, signal };
			// Only the summary knows what ListenBrainz's own list lacks. Without it nothing is said about your history.
			const [list, sum] = await Promise.all([
				fn?.call(provider, all),
				providerId === "listenbrainz" ? provider.summary?.(all) : undefined,
			]);
			return { names: (list ?? []).map((a) => a.name), service: sum?.service };
		},
		{ persist: false },
	);
	const names = useMemo(() => q.data && new Set(q.data.names.map(normName)), [q.data]);
	const loading = !!fn && (q.superseded || (q.data === undefined && q.status !== "error"));
	return { names, service: q.data?.service, complete: own, loading };
}

/** Why the place counts, when one side only knows the order. */
function RankNote({ mine }: { mine: boolean }) {
	return (
		<p className="note">
			{mine
				? t(
						"stats.fm without Plus only tells the order of your artists, not how often you played them. That's why the place in the list counts here, for both sides.",
					)
				: t(
						"This link only holds the order of the artists, not how often each was played. That's why the place in the list counts here, for both sides.",
					)}
		</p>
	);
}

function FriendResult({
	partner,
	onForget,
	onArrived,
}: {
	partner: Exclude<Partner, { kind: "me" }>;
	onForget: () => void;
	onArrived: OnArrived;
}) {
	const { periodId, setPeriod, provider, providerId } = useApp();
	const weekStart = getSetting("weekStart");
	const now = Date.now();
	const lbName = partner.kind === "listenbrainz" ? partner.name : null;
	const lb = useListenBrainzFriend(lbName, periodId);

	// Your own list for the very days of theirs, until another period is chosen.
	const [daysFor, setDaysFor] = useState<PeriodId | null>(null);
	const linkTaste = partner.kind === "link" ? partner.taste : undefined;
	const theirs = linkTaste ?? lb.data;
	const theirDays = useMemo(() => theirs && windowOfDays(theirs), [theirs]);
	const onTheirDays = daysFor === periodId && theirs !== undefined && theirDays !== undefined;
	const mine = useMine(onTheirDays ? { window: theirDays, days: `${theirs.from}~${theirs.to}` } : {});
	const heard = useHeard();
	const [countsPrivate] = useSetting("countPrivate");

	const friendNow = linkTaste ?? (lb.refreshing ? undefined : lb.data);
	const error = mine.error ?? (linkTaste || lb.data ? undefined : lb.status === "error" ? lb.error : undefined);
	const ready = mine.current && mine.taste !== undefined && friendNow !== undefined;
	// While one side still loads, the last comparison stays: never your new period with their old one.
	const held = useRef<{ mine: Taste; theirs: Taste }>(undefined);
	if (mine.superseded) held.current = undefined;
	if (ready && mine.taste && friendNow) held.current = { mine: mine.taste, theirs: friendNow };
	const shown = held.current;
	const result = useMemo(() => shown && compareTastes(shown.mine, shown.theirs), [shown]);
	const waiting = !ready && error === undefined;
	useReportBusy(waiting);
	const ref = useReveal(ready || error !== undefined);
	useArrived(error !== undefined || (ready && !heard.loading), onArrived);

	const forget = (
		<button type="button" className="btn-outline" onClick={onForget}>
			{t("Compare with someone else")}
		</button>
	);
	if (error !== undefined)
		return (
			<section className="cmp-result" ref={ref}>
				<Problem reveal error={error} onRetry={() => (mine.error !== undefined ? mine.retry() : lb.retry())} />
				{forget}
			</section>
		);
	if (!shown || !result) return <Comparing />;

	const friend = shown.theirs;
	const them = friend.name ?? t("your friend");
	const mySpan = spanLabel(shown.mine, now, weekStart);
	const theirSpan = spanLabel(friend, now, weekStart);
	const overlap = sharedDays(shown.mine, friend);
	const same = theirSpan.known && mySpan.text === theirSpan.text;
	// A chip that covers their days is better than a one-off window: the bar above stays true.
	const chip =
		friend.period !== periodId &&
		provider.periods.includes(friend.period) &&
		(sharedDays(spanOf(periodWindow(friend.period, now, weekStart)), friend) ?? 1) >= 0.9;
	const canUseDays = theirDays !== undefined && !onTheirDays && ANY_WINDOW_SOURCES.includes(providerId);
	const otherDays = onTheirDays ? (
		<button type="button" className="link" onClick={() => setDaysFor(null)}>
			{t("Back to {period}", { period: periodQuoted(periodLabel(periodId)) })}
		</button>
	) : chip ? (
		<button type="button" className="link" onClick={() => setPeriod(friend.period)}>
			{t("Switch to {period}", { period: periodQuoted(periodLabel(friend.period)) })}
		</button>
	) : (
		canUseDays && (
			<button type="button" className="link" onClick={() => setDaysFor(periodId)}>
				{t("Use my plays from {dates}", { dates: theirSpan.text })}
			</button>
		)
	);
	if (!shown.mine.artists.length)
		return (
			<section className="cmp-result" ref={ref} aria-busy={waiting}>
				<p className="note cmp-says" tabIndex={-1}>
					{onTheirDays
						? t("No plays for {period}. Pick another one.", { period: periodQuoted(theirSpan.text) })
						: t("No plays in this period yet. Pick a wider period above to compare.")}{" "}
					{otherDays}
				</p>
				{forget}
			</section>
		);

	const theirCount = num(friend.artists.length);
	const unheard = result.onlyTheirs.filter((n) => !heard.names?.has(normName(n)));
	const knownHow = !heard.names
		? t("In {name}'s top {n}, but not in yours. You may know some of them.", { name: them, n: theirCount })
		: providerId === "local" && !countsPrivate
			? t("In {name}'s top {n}, and not among your counted plays. Private sessions are left out.", {
					name: them,
					n: theirCount,
				})
			: heard.complete
				? t("In {name}'s top {n}, and nowhere in your history.", { name: them, n: theirCount })
				: t("In {name}'s top {n}, and not among your {m} most played artists of all time.", {
						name: them,
						n: theirCount,
						m: num(heard.names.size),
					});

	return (
		<section className="cmp-result" ref={ref} aria-busy={waiting}>
			<Score
				result={result}
				you={t("You")}
				them={friend.name ?? t("The other person")}
				spoken={t(" taste match with {name}", { name: them })}
			>
				<p className="muted small">
					{same
						? friend.name
							? t("Your top artists and {name}'s, both from {period}.", {
									name: friend.name,
									period: periodQuoted(mySpan.text),
								})
							: t("Your top artists and theirs, both from {period}.", { period: periodQuoted(mySpan.text) })
						: friend.name
							? t("Your top artists: {mine}. {name}'s: {theirs}.", {
									mine: mySpan.text,
									name: friend.name,
									theirs: theirSpan.text,
								})
							: t("Your top artists: {mine}. Theirs: {theirs}.", { mine: mySpan.text, theirs: theirSpan.text })}
				</p>
			</Score>
			{result.byRank && <RankNote mine={!!shown.mine.ranks} />}
			{friend.byTime && !result.byRank && (
				<p className="note">
					{t("This link holds the top artists by listening time, not by plays, so the match is only roughly right.")}
				</p>
			)}
			{partner.kind === "listenbrainz" && (
				<p className="note">
					{t(
						"ListenBrainz counted {name}'s plays itself. Imports and deletions from the last two weeks may not be counted yet.",
						{ name: them },
					)}
				</p>
			)}
			{friend.incomplete && (
				<p className="note">
					{friend.name
						? t(
								"ListenBrainz wasn't done counting when this link was made: some of {name}'s plays are missing, or deleted ones are still in there. The match and the places can be off.",
								{ name: friend.name },
							)
						: t(
								"ListenBrainz wasn't done counting when this link was made: some plays are missing, or deleted ones are still in there. The match and the places can be off.",
							)}
				</p>
			)}
			{friend.sample && (
				<p className="note">{t("This link was made with sample data, so the artists in it are made up.")}</p>
			)}
			{(overlap === undefined || overlap < 0.75 || onTheirDays) && (
				<p className="note">
					{onTheirDays
						? t("Your side now covers the same days.")
						: overlap === undefined
							? t("This link is older and doesn't say which days it covers. They may not be the same as yours.")
							: t("Two different periods, so the match says less. Compare the same period for a fair score.")}{" "}
					{otherDays}
				</p>
			)}

			{result.shared.length > 0 && (
				<CompareLines
					title={t("You both play")}
					shared={result.shared}
					you={t("You")}
					them={friend.name ?? t("The other person")}
					places={(s) => t("your #{mine} · {name}'s #{theirs}", { mine: s.mine, name: them, theirs: s.theirs })}
				/>
			)}
			{(result.onlyMine.length > 0 || result.onlyTheirs.length > 0) && (
				<div className="cmp-only">
					{result.onlyMine.length > 0 && (
						<NameList
							title={t("Not in {name}'s top {n}", { name: them, n: theirCount })}
							note={t("From your top {n}.", { n: num(shown.mine.artists.length) })}
							names={result.onlyMine}
							item={(n) => <MyArtist name={n} />}
						/>
					)}
					{result.onlyTheirs.length > 0 && (
						<NameList
							title={t("To try, from {name}", { name: them })}
							note={
								heard.loading ? (
									<Busy text={t("Checking your history")} />
								) : unheard.length ? (
									knownHow
								) : (
									t("You have already played everyone in {name}'s top {n}.", { name: them, n: theirCount })
								)
							}
							names={heard.loading ? [] : unheard}
							item={(n) =>
								friend.sample ? (
									n
								) : (
									<a className="cmp-link" href={spotifyHref(undefined, n)} target="_blank" rel="noreferrer noopener">
										{n}
										<SrOnly>{NEW_TAB}</SrOnly>
									</a>
								)
							}
						/>
					)}
				</div>
			)}
			{result.onlyTheirs.length > 0 && !heard.loading && (
				<OtherServiceNote page="compare" sides={[{ service: heard.service, lists: true }]} />
			)}
			{result.sharedGenres.length > 0 && (
				<p className="cmp-genres">
					<span className="muted">{t("Genres you share: ")}</span>
					{result.sharedGenres.map(genreTitle).join(", ")}
				</p>
			)}
			{forget}
		</section>
	);
}

function NameList({
	title,
	note,
	names,
	item,
}: {
	title: string;
	note: ReactNode;
	names: string[];
	item: (name: string) => ReactNode;
}) {
	return (
		<div className="cmp-block">
			<h2>{title}</h2>
			<p className="muted small">{note}</p>
			{names.length > 0 && (
				<ul className="cmp-list">
					{names.slice(0, 5).map((n) => (
						<li key={n}>{item(n)}</li>
					))}
				</ul>
			)}
		</div>
	);
}

/* ---------------- You against you ---------------- */

/** The periods to choose from; undefined until it's known how far the history goes back. */
function useSideOptions(): SideOptions | undefined {
	const { provider, providerId } = useApp();
	const any = ANY_WINDOW_SOURCES.includes(providerId);
	const now = useNow();
	const allTime = useRunningWindow("all-time");
	const summary = useStat<Summary>("summary", { window: allTime, off: !any });
	const first = any ? summary.data?.firstPlayAt : undefined;
	const until = any ? summary.data?.dataUntil : undefined;
	const weekStart = getSetting("weekStart");
	const known = !any || summary.data !== undefined || summary.status === "error";
	return useMemo(
		() => (known ? sideOptions(provider.periods, { first, until }, now, weekStart) : undefined),
		[known, provider, first, until, now, weekStart],
	);
}

function SidePick({
	label,
	value,
	other,
	options,
	onPick,
}: {
	label: string;
	value: SideId;
	other: SideId;
	options: SideOptions;
	onPick: (id: SideId) => void;
}) {
	const group = (ids: SideId[]) =>
		ids.map((id) => (
			<option key={id} value={id} disabled={options.same(id, other)}>
				{sideLabel(id)}
			</option>
		));
	const all = [...options.periods, ...options.years, ...options.months];
	return (
		<label className="cmp-pick">
			<span className="muted small">{label}</span>
			<span className="cmp-select">
				<select value={value} onChange={(e) => onPick(e.target.value)}>
					{/* A remembered month that has moved out of the list since. */}
					{!all.includes(value) && group([value])}
					<optgroup label={t("Period")}>{group(options.periods)}</optgroup>
					{options.years.length > 0 && <optgroup label={t("Years")}>{group(options.years)}</optgroup>}
					{options.months.length > 0 && <optgroup label={t("Months")}>{group(options.months)}</optgroup>}
				</select>
				<Icon name="chevron" size={16} />
			</span>
		</label>
	);
}

/** A side the current source can't answer (remembered from another source) falls back to a period it has. */
function useSide(id: SideId): PeriodWindow {
	const weekStart = getSetting("weekStart");
	const now = useNow();
	return useMemo(
		() => sideWindow(id, now, weekStart) ?? periodWindow("all-time", now, weekStart),
		[id, now, weekStart],
	);
}

function OwnResult(props: {
	a: SideId;
	b: SideId;
	onSides: (a: SideId, b: SideId) => void;
	onForget: () => void;
	onArrived: OnArrived;
}) {
	const { providerId, periodId, provider } = useApp();
	const { onSides, onForget } = props;
	const options = useSideOptions();
	const canUse = (id: SideId) => canShow(provider, id) || (/^[ym]/.test(id) && ANY_WINDOW_SOURCES.includes(providerId));
	const weekStart = getSetting("weekStart");
	const choices = options ?? sideOptions(provider.periods, {}, Date.now(), weekStart);
	const usable = canUse(props.a) && canUse(props.b) && !choices.same(props.a, props.b);
	const pair = (!usable && firstSides(choices)) || [props.a, props.b];
	// Days picked on the ruler that are one of the choices go by that name, so nothing is in the list twice.
	const [a, b] = pair.map((id) => {
		const all = [...choices.periods, ...choices.years, ...choices.months];
		return all.includes(id) ? id : (all.find((x) => sameSide(x, id, Date.now(), weekStart)) ?? id);
	});

	// The period bar above picks the first side; the second takes its old one if they'd be the same.
	const { same } = choices;
	const bar = useRef(periodId);
	useEffect(() => {
		if (bar.current === periodId) return;
		bar.current = periodId;
		if (periodId !== a) onSides(periodId, same(periodId, b) ? a : b);
	}, [periodId, a, b, same, onSides]);

	const mineA = useMine({ window: useSide(a) });
	const mineB = useMine({ window: useSide(b) });
	const error = mineA.error ?? mineB.error;
	const ready = mineA.current && mineB.current && !!mineA.taste && !!mineB.taste;
	const held = useRef<{ a: SideId; b: SideId; one: Taste; two: Taste }>(undefined);
	if (mineA.superseded || mineB.superseded) held.current = undefined;
	if (ready && mineA.taste && mineB.taste) held.current = { a, b, one: mineA.taste, two: mineB.taste };
	const shown = held.current;
	const result = useMemo(() => shown && compareTastes(shown.one, shown.two), [shown]);
	const waiting = !ready && error === undefined;
	useReportBusy(waiting);
	const ref = useReveal(ready || error !== undefined);
	// What is below the result waits until the result has its size.
	const there = options !== undefined && (shown !== undefined || error !== undefined);
	useArrived(there, props.onArrived);

	const labelA = shown ? sideLabel(shown.a) : "";
	const labelB = shown ? sideLabel(shown.b) : "";
	const empty = shown && (!shown.one.artists.length ? labelA : !shown.two.artists.length ? labelB : null);
	const both = shown && shared(shown.one, shown.two);
	return (
		<section className="cmp-result" ref={ref} aria-busy={waiting}>
			{options && (
				<div className="cmp-picks">
					<SidePick
						label={t("You, first period")}
						value={a}
						other={b}
						options={options}
						onPick={(id) => onSides(id, b)}
					/>
					<SidePick
						label={t("You, second period")}
						value={b}
						other={a}
						options={options}
						onPick={(id) => onSides(a, id)}
					/>
				</div>
			)}
			{error !== undefined ? (
				<Problem
					reveal
					error={error}
					onRetry={() => {
						if (mineA.error !== undefined) mineA.retry();
						if (mineB.error !== undefined) mineB.retry();
					}}
				/>
			) : !shown || !result ? (
				<Comparing />
			) : empty !== null ? (
				<p className="note cmp-says" tabIndex={-1}>
					{t("No plays for {period}. Pick another one.", { period: periodQuoted(empty ?? "") })}
				</p>
			) : (
				<>
					<Score
						result={result}
						you={labelA}
						them={labelB}
						spoken={t(" match between {a} and {b}", { a: labelA, b: labelB })}
					>
						<p className="muted small">
							{t("Your top artists: {a}, compared with {b}.", { a: spanDates(shown.one), b: spanDates(shown.two) })}
						</p>
					</Score>
					<OtherServiceNote
						page="compare"
						sides={[
							{ service: mineA.service, lists: a === "all-time" },
							{ service: mineB.service, lists: b === "all-time" },
						]}
					/>
					{result.byRank && <RankNote mine />}
					{both !== undefined && both > 0 && (
						<p className="note">{t("These two share some days, so part of the match is the same plays.")}</p>
					)}
					{result.shared.length > 0 && (
						<CompareLines
							title={t("In your top {n} both times", { n: TOP })}
							shared={result.shared}
							you={labelA}
							them={labelB}
							places={(s) =>
								t("{a}: #{mine} · {b}: #{theirs}", { a: labelA, mine: s.mine, b: labelB, theirs: s.theirs })
							}
						/>
					)}
					{(result.onlyMine.length > 0 || result.onlyTheirs.length > 0) && (
						<div className="cmp-only">
							{(
								[
									[labelA, result.onlyMine],
									[labelB, result.onlyTheirs],
								] as const
							).map(
								([label, names]) =>
									names.length > 0 && (
										<NameList
											key={label}
											title={label}
											note={t("Only here in your top {n}.", { n: TOP })}
											names={names}
											item={(n) => <MyArtist name={n} />}
										/>
									),
							)}
						</div>
					)}
				</>
			)}
			{there && (
				<button type="button" className="btn-outline" onClick={onForget}>
					{t("Close this comparison")}
				</button>
			)}
		</section>
	);
}

/** Whether two spans have days in common at all; all time shares days with everything. */
function shared(a: Taste, b: Taste): number | undefined {
	return a.period === "all-time" || b.period === "all-time" ? 1 : sharedDays(a, b);
}

/* ---------------- Ways in ---------------- */

function WithYourself({ onSides }: { onSides: (a: SideId, b: SideId) => void }) {
	const options = useSideOptions();
	const [a, b] = (options && firstSides(options)) ?? [];
	return (
		<section className="panel cmp-panel">
			<h2>{t("You against you")}</h2>
			<p className="muted small">
				{t("Two periods of your own: what stayed and what changed. You can change both afterwards.")}
			</p>
			{options && !a ? (
				<p className="note">{t("Your plays are too few for two different periods. Come back when there are more.")}</p>
			) : (
				<button type="button" className="btn-outline" disabled={!a || !b} onClick={() => a && b && onSides(a, b)}>
					{a && b ? t("{a} and {b}", { a: sideLabel(a), b: periodInside(sideLabel(b)) }) : t("Compare")}
				</button>
			)}
		</section>
	);
}

/**
 * Whether the genres of an export are those of all its artists. Halfway through the lookup the
 * biggest one can be missing, and whoever gets the link can't see that. Undefined until it's known.
 */
function useAllGenres(): boolean | undefined {
	const local = useApp().providerId === "local";
	const { running } = useLookup();
	const { data, status, superseded } = useQuery(local ? "web:local:lookup-coverage" : null, lookupCoverage, {
		persist: false,
	});
	if (!local) return true;
	if (running || status === "error") return false;
	return data && !superseded ? data.done >= data.total : undefined;
}

function SendLink() {
	const { periodId, provider, providerId } = useApp();
	const summary = useStat<Summary>("summary", { off: providerId !== "local" });
	const mine = useMine();
	const [name, setName] = useState("");
	// What was copied, so the message goes as soon as the link is another one.
	const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null);
	const { taste } = mine;
	const allGenres = useAllGenres();
	const url = useMemo(() => {
		if (!taste?.artists.length) return "";
		const sent = { ...taste, name, ...(!allGenres && { genres: [] }) };
		return `${location.origin}${location.pathname}#/compare?t=${encodeTaste(sent)}`;
	}, [taste, name, allGenres]);
	const ready = mine.current && allGenres !== undefined && url !== "";
	const said = copied?.url === url ? copied : null;
	const canShare = typeof navigator.share === "function";

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(url);
			setCopied({ url, ok: true });
		} catch {
			setCopied({ url, ok: false });
		}
	};
	const share = async () => {
		try {
			await navigator.share({ title: t("Compare our listening"), text: t("How close is our music? Open this:"), url });
		} catch {
			// Closed the share sheet: nothing to say.
		}
	};

	return (
		<section className="panel cmp-panel">
			<h2>{t("Send your link")}</h2>
			<p className="muted small">
				{provider.perItemCounts()
					? t(
							"The link holds your top 50 artists for {period} and how much you played each, your top genres, the dates, and your name if you enter one. Whoever has the link can read that.",
							{ period: periodQuoted(periodLabel(periodId)) },
						)
					: t(
							"The link holds your top 50 artists for {period} in their order, your top genres, the dates, and your name if you enter one. Whoever has the link can read that.",
							{ period: periodQuoted(periodLabel(periodId)) },
						)}
			</p>
			{taste?.sample && (
				<p className="note">{t("You're looking at sample data. The link says so to whoever opens it.")}</p>
			)}
			{taste?.incomplete && (
				<p className="note">
					{t("ListenBrainz isn't done counting your plays. The link says so to whoever opens it.")}
				</p>
			)}
			{allGenres === false && !!taste?.genres.length && (
				<p className="note">
					{t("Your top genres stay out of the link until all your artists have been looked up.")}{" "}
					<a className="link" href="#/genres">
						{t("Open Genres")}
					</a>
				</p>
			)}
			<PrivateNote summary={summary.data} />
			<Field
				label={t("Your name (optional)")}
				hint={t("Shown to your friend")}
				maxLength={MAX_NAME}
				value={name}
				onChange={(e) => setName(e.target.value)}
				autoComplete="nickname"
			/>
			<div className="cmp-actions">
				<button type="button" className="btn" disabled={!ready} onClick={() => void copy()}>
					{t("Copy link")}
				</button>
				{canShare && (
					<button type="button" className="btn-outline" disabled={!ready} onClick={() => void share()}>
						<Icon name="share" size={18} />
						{t("Share")}
					</button>
				)}
			</div>
			{mine.error !== undefined ? (
				<Problem error={mine.error} onRetry={mine.retry} />
			) : (
				mine.current &&
				taste &&
				!url && <p className="note">{t("No artists in this period yet. Pick a wider period above.")}</p>
			)}
			<p className={`note ${said?.ok === false ? "is-error" : "is-ok"}`} aria-live="polite">
				{said && (said.ok ? t("Link copied. Send it to a friend.") : COPY_FAILED)}
			</p>
			{said?.ok === false && (
				<input
					className="cmp-url"
					readOnly
					value={url}
					aria-label={t("Your compare link")}
					onFocus={(e) => e.target.select()}
				/>
			)}
		</section>
	);
}

function WithListenBrainz({ periodId, onFriend }: { periodId: PeriodId; onFriend: (name: string) => void }) {
	const [input, setInput] = useState("");
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const field = useRef<HTMLInputElement>(null);
	const refocus = useRef(false);
	// The field is off while the name is checked and loses the focus. Back in it, the error is read
	// out with it; unless the user went on to something else meanwhile.
	useEffect(() => {
		if (busy || !refocus.current) return;
		refocus.current = false;
		const at = document.activeElement;
		if (!at || at === document.body || field.current?.form?.contains(at)) field.current?.focus();
	}, [busy]);
	const submit = async (e: FormEvent) => {
		e.preventDefault();
		const name = lbName(input);
		if (!isValidLbUsername(name)) {
			const wrong = t("Enter a ListenBrainz username or profile link.");
			setError(wrong);
			// A focus that is there already isn't read again.
			if (document.activeElement === field.current) announce(wrong);
			else field.current?.focus();
			return;
		}
		setError(undefined);
		setBusy(true);
		try {
			justFetched = { key: lbKey(name, periodId), taste: await lbTaste(name, periodId) };
			onFriend(name);
		} catch (err) {
			setError(errorText(err));
			refocus.current = true;
		} finally {
			setBusy(false);
		}
	};
	return (
		<section className="panel cmp-panel">
			<h2>{t("Or a ListenBrainz user")}</h2>
			<p className="muted small">{t("Their public stats, read straight from ListenBrainz.")}</p>
			<form onSubmit={(e) => void submit(e)} noValidate>
				<Field
					label={t("{source} username", { source: "ListenBrainz" })}
					hint={t("As in listenbrainz.org/user/their-name")}
					error={error}
					inputRef={field}
					value={input}
					disabled={busy}
					onChange={(e) => {
						setInput(e.target.value);
						if (error) setError(undefined);
					}}
				/>
				<button type="submit" className="btn-outline" disabled={busy}>
					{busy ? <Busy text={t("Loading")} /> : t("Compare")}
				</button>
			</form>
		</section>
	);
}
