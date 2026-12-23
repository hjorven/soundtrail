/**
 * One line at the top of the page for everything that keeps a source from answering: a pause, an
 * outage, no network, a wrong name. It says how old the numbers on screen are and when the next
 * try is due, so the blocks below don't each repeat the same sentence.
 *
 * Beside it runs a short trail. Without a network it is only dots; during a pause the dots fill up
 * until the next try; when the source is back they close into the line with its ring, once.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { type Health, health, healthVersion, isTemporary, onHealth, retryFailed } from "../../app/query/cache";
import { useApp } from "../../app/state";
import { longDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import type { HttpError } from "../../shared/net/http";
import { focusHeading } from "./a11y";
import { SrOnly } from "./components/basics";
import { formatClock } from "./components/format";
import { errorText } from "./data";

/** Pages with a message of their own when nothing could be loaded; only older copies are named here. */
const SPEAKS_FOR_ITSELF = new Set(["share", "year", "compare"]);
/** The good news stays long enough to read, then the line goes. */
const BACK_MS = 2600;
const DOTS = 5;

let offlineSince = Date.now();
function onNetwork(fn: () => void): () => void {
	const off = () => {
		offlineSince = Date.now();
		fn();
	};
	window.addEventListener("online", fn);
	window.addEventListener("offline", off);
	return () => {
		window.removeEventListener("online", fn);
		window.removeEventListener("offline", off);
	};
}

/**
 * Asked for by a notice on Home that offers a year or a month (home-notices.tsx). Without an answer the
 * notice stays away; here its failure would read as one of the period on screen.
 */
export const isNotice = (page: string, period: string, key: string): boolean => {
	const of = /^web:[^:]+:summary:(this-year|last-month):/.exec(key)?.[1];
	return page === "" && of !== undefined && of !== period;
};

type Trouble = { since?: number; outdated?: boolean } & (
	| { kind: "offline" }
	| { kind: "pause"; text: string }
	| { kind: "message"; texts: string[] }
);

function troubleOf(h: Health, name: string, remote: boolean, deviceOffline: boolean): Trouble | null {
	const withCopy = h.failed.filter((e) => e.data !== undefined && e.fetchedAt !== undefined);
	const since = withCopy.length ? Math.min(...withCopy.map((e) => e.fetchedAt as number)) : undefined;
	// Only copies from before this period began.
	const outdated = h.failed.some((e) => e.outdated);
	// Some devices always claim to be offline; an answer that came in since then proves them wrong.
	if (remote && deviceOffline && (h.failed.length > 0 || (h.newest !== undefined && h.newest <= offlineSince)))
		return { kind: "offline", since: h.oldest, outdated };
	if (!h.failed.length) return null;
	const kinds = new Set(h.failed.map((e) => (isTemporary(e.error) ? (e.error as HttpError).kind : null)));
	const lasting = h.failed.filter((e) => !isTemporary(e.error));
	if (lasting.length) return { kind: "message", texts: [...new Set(lasting.map((e) => errorText(e.error)))], since };
	const text =
		kinds.has("circuit-open") || kinds.has("rate-limited")
			? t("{source} is taking a break.", { source: name })
			: kinds.has("offline") || kinds.has("timeout")
				? t("{source} can't be reached right now.", { source: name })
				: t("{source} isn't answering properly right now.", { source: name });
	return { kind: "pause", text, since, outdated };
}

/** "18:02", "yesterday, 18:02", "4 December, 18:02". */
export function asOf(at: number, h24: boolean, now = Date.now()): string {
	const d = new Date(at);
	const time = formatClock(d, h24);
	const today = new Date(now);
	if (d.toDateString() === today.toDateString()) return time;
	const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
	if (d.toDateString() === yesterday.toDateString()) return t("yesterday, {time}", { time });
	return `${longDate(d, { year: d.getFullYear() === today.getFullYear() ? "never" : "always" })}, ${time}`;
}

/** Counts down once a second; whole minutes once it is more than a minute and a half. */
function useCountdown(at: number | undefined): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (at === undefined) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [at]);
	return at === undefined ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
}
const inTime = (s: number) => (s > 90 ? t("{m} min", { m: Math.ceil(s / 60) }) : t("{s} s", { s }));

function Dots({ filled, closed }: { filled: number; closed: boolean }) {
	return (
		<svg className={`sl-trail${closed ? " is-closed" : ""}`} viewBox="0 0 60 14" aria-hidden="true">
			<path className="sl-line" d="M5 7H53" pathLength={1} />
			{Array.from({ length: DOTS }, (_, i) => (
				<circle key={i} className={i < filled ? "sl-dot is-on" : "sl-dot"} cx={5 + i * 12} cy={7} r={3} />
			))}
			<circle className="sl-ring" cx={53} cy={7} r={5} />
		</svg>
	);
}

/** `page`: the page on screen, because some explain a failure themselves. */
export function StatusLine({ page }: { page: string }) {
	const { source } = useApp();
	// Another source starts without the old one's troubles.
	return <Line key={source} page={page} />;
}

function Line({ page }: { page: string }) {
	const { source, provider, providerId, periodId } = useApp();
	const [h24] = useSetting("use24HourTime");
	const remote = providerId !== "local" && providerId !== "demo";
	useSyncExternalStore(onHealth, healthVersion);
	const deviceOffline = useSyncExternalStore(onNetwork, () => navigator.onLine === false);
	const all = health((k) => k.startsWith(`web:${source}:`) && !isNotice(page, periodId, k));
	const h = SPEAKS_FOR_ITSELF.has(page) ? { ...all, failed: all.failed.filter((e) => e.data !== undefined) } : all;
	const now = troubleOf(h, provider.name, remote, deviceOffline);

	// While the page asks again (or the next page asks for the first time) the line stays as it was.
	const [last, setLast] = useState<{ trouble: Trouble; at: number } | null>(null);
	const [back, setBack] = useState(false);
	const waiting = !now && !!last && (all.pending || all.trying);
	const signature = now && JSON.stringify(now);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the signature stands for `now`
	useEffect(() => {
		if (now) {
			setLast({ trouble: now, at: Date.now() });
			setBack(false);
		} else if (last && !waiting) {
			// Good news only when something really came back, not when the failing page was left.
			setBack(all.recoveredAt >= last.at || last.trouble.kind === "offline");
			setLast(null);
		}
	}, [signature, waiting]);
	useEffect(() => {
		if (!back) return;
		// The pressed button is gone.
		if (pressed.current) focusHeading();
		pressed.current = false;
		const timer = setTimeout(() => setBack(false), BACK_MS);
		return () => clearTimeout(timer);
	}, [back]);
	const pressed = useRef(false);

	const trouble = now ?? (waiting ? last?.trouble : undefined);
	const paused = trouble?.kind === "pause" ? h.retry : null;
	const left = useCountdown(paused?.at);
	const trying = waiting || all.trying || (trouble?.kind === "pause" && (!paused || left === 0));
	const total = paused ? paused.at - paused.from : 0;
	const filled = paused && total > 0 ? Math.min(DOTS, Math.floor((1 - (left * 1000) / total) * (DOTS + 1))) : 0;

	if (!trouble && !back)
		// The region is there before the message is (WCAG ARIA22).
		return <div className="sr-only" role="status" />;
	return (
		<section className={`status-line${trouble?.kind === "message" ? " is-message" : ""}`} aria-label={t("Status")}>
			{trouble?.kind !== "message" && <Dots filled={trying ? DOTS : filled} closed={!trouble} />}
			<div className="sl-text">
				<div role="status">
					{!trouble && <strong>{t("Back again. Everything is up to date.")}</strong>}
					{trouble?.kind === "offline" && (
						<strong>{deviceOffline ? t("Offline.") : t("Back online. Loading your stats.")}</strong>
					)}
					{trouble?.kind === "pause" && <strong>{trouble.text}</strong>}
					{trouble?.kind === "message" && trouble.texts.map((x) => <p key={x}>{x}</p>)}
					{trouble?.kind === "pause" && paused && !trying && (
						<SrOnly> {t("Next try at {time}.", { time: formatClock(paused.at, h24) })}</SrOnly>
					)}
					{trouble?.outdated && <span> {t("No numbers for this period yet.")}</span>}
					{trouble && trouble.since !== undefined && (
						<span> {t("As of {time}.", { time: asOf(trouble.since, h24) })}</span>
					)}
					{trouble?.kind === "offline" && deviceOffline && trouble.since === undefined && !trouble.outdated && (
						<span> {t("Nothing is saved for this view yet.")}</span>
					)}
				</div>
				{trouble?.kind === "pause" && (
					<span className="sl-next" aria-hidden="true">
						{trying ? t("Trying again now.") : t("Next try in {time}", { time: inTime(left) })}
					</span>
				)}
			</div>
			{trouble && (
				<button
					type="button"
					className="link"
					aria-disabled={trying}
					onClick={() => {
						if (trying) return;
						pressed.current = true;
						void retryFailed(true);
					}}
				>
					{t("Retry")}
				</button>
			)}
		</section>
	);
}
