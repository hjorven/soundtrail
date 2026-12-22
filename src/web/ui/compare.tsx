/**
 * Compare: how close two people's listening is.
 *
 * Two ways in, neither needs a server:
 * - a link that carries your top artists (see compare-core.ts), for friends
 *   on any source, the Spotify export included;
 * - a ListenBrainz username, read from its public stats.
 *
 * One showpiece: two rings, you in Mint ("this one"), them in Paper, drawn
 * as far apart as your tastes are. Everything below is plain lists.
 */
import { type CSSProperties, type FormEvent, useEffect, useMemo, useState } from "react";
import { useApp } from "../../app/state";
import { LANG, midSentence, t, tn } from "../../shared/i18n/i18n";

import { HttpError } from "../../shared/net/http";
import { isValidLbUsername, type LbArtistsPayload, lbGet, statsPath } from "../../shared/providers/listenbrainz/client";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import type { TopArtist, TopGenre } from "../../shared/providers/types";
import { compareTastes, decodeTaste, encodeTaste, MAX_NAME, matchWords, type Taste } from "./compare-core";
import { Busy, SrOnly } from "./components/basics";
import { Icon } from "./components/icons";
import { errorText, useStat } from "./data";
import { Roll, useMotion } from "./fx/motion";
import { Field } from "./sources/parts";

const COPY_FAILED = t("Couldn't copy. Select the link below and copy it yourself.");

const STORE = "soundtrail:compare-with";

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
			throw err;
		},
	);
	const artists = (r?.payload.artists ?? []).map((a) => [a.artist_name, a.listen_count] as [string, number]);
	if (!artists.length)
		throw new Error(
			t("ListenBrainz has no {period} stats for {name} yet.", { period: midSentence(PERIOD_LABELS[p]), name }),
		);
	return { name, period: p, artists, genres: [] };
}

/** Plays where the source has them; otherwise minutes, otherwise a weight from the rank. */
function weight(a: TopArtist): number {
	if (a.count) return a.count;
	if (a.durationMs) return Math.max(1, Math.round(a.durationMs / 60_000));
	return Math.max(1, 51 - a.rank);
}

function tasteOf(period: PeriodId, artists: TopArtist[], genres: TopGenre[] | undefined, name?: string): Taste {
	return {
		name,
		period,
		artists: artists.map((a) => [a.name, weight(a)]),
		genres: (genres ?? []).map((g) => [g.name, Math.max(1, Math.round(g.share * 1000))]),
	};
}

export function CompareView({ connected, code }: { connected: boolean; code: string | null }) {
	const { providerId, periodId, setProvider } = useApp();
	const [stored, setStored] = useState<string | null>(() => code ?? readStored());
	const [friend, setFriend] = useState<Taste | null>(null);
	const [badLink, setBadLink] = useState(false);

	// A link wins over the remembered friend, and is remembered so it survives
	// connecting a source first.
	useEffect(() => {
		if (code) setStored(code);
	}, [code]);
	useEffect(() => {
		if (!stored) {
			setBadLink(false);
			return setFriend(null);
		}
		const t = decodeTaste(stored);
		setBadLink(!t);
		// A broken link must not erase a friend you already had.
		if (t) {
			setFriend(t);
			writeStored(stored);
		} else {
			const kept = readStored();
			setFriend(kept && kept !== stored ? decodeTaste(kept) : null);
		}
	}, [stored]);

	const forget = () => {
		writeStored(null);
		setStored(null);
		setFriend(null);
		setBadLink(false);
		// A real navigation, so opening the same link again counts as a new link.
		location.hash = "#/compare";
	};

	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{t("With a friend")}
							<SrOnly>: </SrOnly>
						</span>
						<span>{t("Compare")}</span>
					</h1>
					<p className="muted cmp-lead">
						{t("See how close your listening is to a friend's. Everything stays in your two browsers.")}
					</p>
				</div>
			</header>
			<div className="content compare">
				{badLink && (
					<p className="note is-error" role="alert">
						{t("This compare link is broken or cut off. Ask for it again, and paste all of it.")}
						{friend && connected
							? ` ${t("Below is your last comparison, with {name}.", { name: friend.name ?? t("a friend") })}`
							: ""}
					</p>
				)}
				{!connected ? (
					<NotConnected friend={friend} onDemo={() => setProvider("demo")} />
				) : (
					<>
						{friend && <Result friend={friend} onForget={forget} />}
						<div className="cmp-ways">
							<SendLink periodId={periodId} key={providerId} />
							<WithListenBrainz
								periodId={periodId}
								onTaste={(t) => {
									setBadLink(false);
									setFriend(t);
								}}
							/>
						</div>
					</>
				)}
			</div>
		</>
	);
}

function NotConnected({ friend, onDemo }: { friend: Taste | null; onDemo: () => void }) {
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

/** A period inside a sentence: "this year" in English, „Dieses Jahr“ in German, where the label keeps its capital. */
function periodPhrase(id: PeriodId): string {
	return LANG === "de" ? `„${PERIOD_LABELS[id]}“` : midSentence(PERIOD_LABELS[id]);
}

function Result({ friend, onForget }: { friend: Taste; onForget: () => void }) {
	const { periodId, setPeriod, provider } = useApp();
	const motion = useMotion();
	const artists = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10 });
	const them = friend.name ?? t("Your friend");

	const result = useMemo(() => {
		if (!artists.data) return null;
		return compareTastes(tasteOf(periodId, artists.data, genres.data), friend);
	}, [artists.data, genres.data, friend, periodId]);

	if (artists.status === "error") return <p className="note is-error">{errorText(artists.error)}</p>;
	if (!result)
		return (
			<p className="note">
				<Busy text={t("Comparing")} />
			</p>
		);
	if (!artists.data?.length)
		return <p className="note">{t("No plays in this period yet. Pick a wider period above to compare.")}</p>;

	const pct = Math.round(result.match * 100);
	// Ring centres: touching-apart at 0%, on top of each other at 100%.
	const r = 62;
	const gap = (2 * r + 16) * (1 - result.match);
	const cx = 160;
	return (
		<section className="cmp-result" aria-labelledby="cmp-score">
			<div className="cmp-show">
				<svg viewBox="0 0 320 160" className={`cmp-rings${motion ? " is-moving" : ""}`} aria-hidden="true">
					<circle
						className="cmp-ring cmp-ring-them"
						cx={cx + gap / 2}
						cy={80}
						r={r}
						style={{ "--from": "40px" } as CSSProperties}
					/>
					<circle
						className="cmp-ring cmp-ring-you"
						cx={cx - gap / 2}
						cy={80}
						r={r}
						style={{ "--from": "-40px" } as CSSProperties}
					/>
				</svg>
				<div className="cmp-score">
					<p id="cmp-score" className="cmp-pct">
						<Roll text={t("{n}%", { n: pct })} />
						<SrOnly>{t(" taste match with {name}", { name: them })}</SrOnly>
					</p>
					<p className="cmp-words">{matchWords(result.match)}</p>
					<p className="muted small">
						{friend.period === periodId
							? friend.name
								? t("Your top artists and {name}'s, both from {period}", {
										name: friend.name,
										period: periodPhrase(periodId),
									})
								: t("Your top artists and theirs, both from {period}", { period: periodPhrase(periodId) })
							: friend.name
								? t("Your top artists from {mine}, {name}'s from {theirs}", {
										mine: periodPhrase(periodId),
										name: friend.name,
										theirs: periodPhrase(friend.period),
									})
								: t("Your top artists from {mine}, theirs from {theirs}", {
										mine: periodPhrase(periodId),
										theirs: periodPhrase(friend.period),
									})}
						{result.sharedGenres.length
							? tn(result.sharedGenres.length, ", {n} genre in common", ", {n} genres in common")
							: ""}
						.
					</p>
				</div>
			</div>
			{friend.period !== periodId && (
				<p className="note">
					{t("Two different periods, so the match says less. Compare the same period for a fair score.")}{" "}
					{provider.periods.includes(friend.period) && (
						<button type="button" className="link" onClick={() => setPeriod(friend.period)}>
							{t("Switch to {period}", { period: periodPhrase(friend.period) })}
						</button>
					)}
				</p>
			)}

			{result.shared.length > 0 && (
				<div className="cmp-block">
					<h2>{t("You both play")}</h2>
					<ol className="cmp-shared">
						{result.shared.slice(0, 10).map((s) => (
							<li key={s.name}>
								<span className="cmp-name">{s.name}</span>
								<span className="muted small">
									{t("your #{mine} · {name}'s #{theirs}", { mine: s.mine, name: them, theirs: s.theirs })}
								</span>
							</li>
						))}
					</ol>
				</div>
			)}
			{(result.onlyMine.length > 0 || result.onlyTheirs.length > 0) && (
				<div className="cmp-only">
					{result.onlyMine.length > 0 && (
						<div className="cmp-block">
							<h2>{t("Only you")}</h2>
							<ul className="cmp-list">
								{result.onlyMine.slice(0, 5).map((n) => (
									<li key={n}>{n}</li>
								))}
							</ul>
						</div>
					)}
					{result.onlyTheirs.length > 0 && (
						<div className="cmp-block">
							<h2>{friend.name ? t("Only {name}", { name: friend.name }) : t("Only them")}</h2>
							<p className="muted small">{t("Something to try.")}</p>
							<ul className="cmp-list">
								{result.onlyTheirs.slice(0, 5).map((n) => (
									<li key={n}>{n}</li>
								))}
							</ul>
						</div>
					)}
				</div>
			)}
			{result.sharedGenres.length > 0 && (
				<p className="cmp-genres">
					<span className="muted">{t("Genres you share: ")}</span>
					{result.sharedGenres.join(", ")}
				</p>
			)}
			<button type="button" className="btn-outline" onClick={onForget}>
				{t("Compare with someone else")}
			</button>
		</section>
	);
}

/* ---------------- Ways in ---------------- */

function SendLink({ periodId }: { periodId: PeriodId }) {
	const artists = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10 });
	const [name, setName] = useState("");
	const [status, setStatus] = useState("");
	const ready = !!artists.data?.length;
	const url = useMemo(() => {
		if (!artists.data?.length) return "";
		const code = encodeTaste(tasteOf(periodId, artists.data, genres.data, name));
		return `${location.origin}${location.pathname}#/compare?t=${code}`;
	}, [artists.data, genres.data, name, periodId]);
	const canShare = typeof navigator.share === "function";

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(url);
			setStatus(t("Link copied. Send it to a friend."));
		} catch {
			setStatus(COPY_FAILED);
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
				{t("It holds your top 50 artists for {period} and nothing else. Whoever opens it sees how close you are.", {
					period: midSentence(PERIOD_LABELS[periodId]),
				})}
			</p>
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
			{!ready && artists.data && (
				<p className="note">{t("No artists in this period yet. Pick a wider period above.")}</p>
			)}
			<p className="note is-ok" aria-live="polite">
				{status}
			</p>
			{status === COPY_FAILED && (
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

function WithListenBrainz({ periodId, onTaste }: { periodId: PeriodId; onTaste: (t: Taste) => void }) {
	const [input, setInput] = useState("");
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [done, setDone] = useState("");
	const submit = async (e: FormEvent) => {
		e.preventDefault();
		const name = lbName(input);
		if (!isValidLbUsername(name)) return setError(t("Enter a ListenBrainz username or profile link."));
		setError(undefined);
		setDone("");
		setBusy(true);
		try {
			onTaste(await lbTaste(name, periodId));
			setDone(t("Compared with {name}. The result is at the top of the page.", { name }));
			window.scrollTo({ top: 0 });
		} catch (err) {
			setError(errorText(err));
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
					value={input}
					disabled={busy}
					onChange={(e) => {
						setInput(e.target.value);
						if (error) setError(undefined);
					}}
				/>
				<button type="submit" className="btn" disabled={busy}>
					{busy ? <Busy text={t("Loading")} /> : t("Compare")}
				</button>
			</form>
			<p className="note is-ok" aria-live="polite">
				{done}
			</p>
		</section>
	);
}
