/** Looking up genres for the Spotify export: progress, result and what is still missing. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { invalidate } from "../../../app/query/cache";
import { useQuery } from "../../../app/query/useQuery";
import { useApp } from "../../../app/state";
import {
	enrichArtists,
	type LookupState,
	lookupCoverage,
	lookupState,
	statsFmGenresAllowed,
	stopLookup,
	watchLookup,
} from "../../../shared/enrichment/artists";
import { t, tn } from "../../../shared/i18n/i18n";
import { HttpError } from "../../../shared/net/http";
import type { PeriodWindow } from "../../../shared/providers/periods";
import { setSetting } from "../../../shared/settings/registry";
import { type Query, refreshAll } from "../data";
import { num } from "./format";

export const useLookup = (): LookupState => useSyncExternalStore(watchLookup, lookupState);

/** Starts a lookup, or joins the running one. Its progress and result show wherever `GenreLookup` is on the page. */
export function startLookup(period?: PeriodWindow): void {
	void enrichArtists(undefined, undefined, undefined, { period }).then(refreshAll, refreshAll);
}

const REFRESH_MS = 2000;
const COVERAGE = "web:local:lookup-coverage";

/** What is counted by genre, on the Genres page and on that of one genre. */
const BY_GENRE = /^web:local(?:@[^:]*)?:(topGenres|topArtists|topTracks|genre):/;

/** The page fills while the lookup runs: what is on screen is counted again every two seconds. */
export function useGenresDuringLookup(): void {
	const { running } = useLookup();
	useEffect(() => {
		if (!running) return;
		let shown = lookupState().found;
		const timer = setInterval(() => {
			const { found } = lookupState();
			if (found === shown) return;
			shown = found;
			invalidate((k) => BY_GENRE.test(k));
		}, REFRESH_MS);
		return () => clearInterval(timer);
	}, [running]);
}

/** One sentence on what went wrong and what to do next. */
function failure(err: unknown): string {
	const kind = err instanceof HttpError ? err.kind : undefined;
	if (kind === "offline" || kind === "timeout")
		return t("stats.fm couldn't be reached. Check your connection and try again.");
	if (kind === "circuit-open") return t("stats.fm isn't answering right now. Try again in a minute.");
	if (kind === "rate-limited") return t("stats.fm gets too many requests right now. Try again in a few minutes.");
	return t("stats.fm isn't answering properly right now. Try again later.");
}

function progressText(done: number, total: number): string {
	return total === 1
		? t("{done} of {total} artist looked up.", { done: num(done), total: num(total) })
		: t("{done} of {total} artists looked up.", { done: num(done), total: num(total) });
}

/** How many artists the genres are counted from. Only imported history has to look them up. */
export function useCoverage(on: boolean): Query<{ done: number; total: number }> {
	const supported = useApp().providerId === "local" && on;
	return { ...useQuery(supported ? COVERAGE : null, lookupCoverage, { persist: false }), supported };
}

/** Said beside a genre's number on other pages: how many artists it is counted from, while some are missing. */
export function useLookupGap(): string | undefined {
	const { providerId } = useApp();
	const { running } = useLookup();
	const { data } = useQuery(providerId === "local" ? COVERAGE : null, lookupCoverage, { persist: false });
	if (providerId !== "local") return undefined;
	if (running) return t("Genres are being looked up right now.");
	return data && data.done < data.total ? progressText(data.done, data.total) : undefined;
}

/** The same as a note, with the way to the page where the lookup goes on. */
export function LookupNote() {
	const { running } = useLookup();
	const gap = useLookupGap();
	if (!gap) return null;
	return (
		<p className="note">
			{gap} {running ? t("The numbers can still change.") : t("The genres of the others don't count yet.")}{" "}
			<a className="link" href="#/genres">
				{running ? t("Open Genres") : t("Look up the rest")}
			</a>
		</p>
	);
}

/**
 * Imported history has no genres until its artists are looked up. Shows how far that is, offers to
 * start or go on, and says how it ended. Nothing once every artist has been asked.
 * `below`: it stands right under tiles, with a gap when there is something to see.
 * In Settings the switch above is the way in, so there it only shows up while that is on.
 */
export function GenreLookup({ settings, below }: { settings?: boolean; below?: boolean }) {
	const { providerId, window: period } = useApp();
	const lookup = useLookup();
	useSetting("genresViaStatsFm");
	const allowed = statsFmGenresAllowed();
	const on = settings ? allowed : providerId === "local";
	const coverage = useQuery(on ? COVERAGE : null, lookupCoverage, { persist: false });
	// The button that was pressed goes away with the press; the one that replaces it takes the focus.
	const button = useRef<HTMLButtonElement>(null);
	const pressed = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the button changes when the lookup starts or ends
	useEffect(() => {
		if (pressed.current && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
		pressed.current = false;
	}, [lookup.running]);
	if (!on) return null;

	const gap = below ? { marginTop: 12 } : undefined;
	if (lookup.running) {
		const { done, total } = lookup;
		return (
			<div className="progress-wrap" style={gap}>
				<div
					className="progress"
					role="progressbar"
					aria-label={t("Looking up…")}
					aria-valuemin={0}
					aria-valuemax={total}
					aria-valuenow={done}
					aria-valuetext={progressText(done, total)}
				>
					<span style={{ width: `${total ? (done / total) * 100 : 0}%`, animation: "none" }} />
				</div>
				<p className="note">
					{total > 0 ? progressText(done, total) : t("Looking up…")}{" "}
					<button
						type="button"
						className="link"
						ref={button}
						onClick={() => {
							pressed.current = true;
							void stopLookup();
						}}
					>
						{t("Stop")}
					</button>
					{lookup.waiting && (
						<span className="block" role="status">
							{t("stats.fm needs a short break. The lookup goes on by itself.")}
						</span>
					)}
				</p>
			</div>
		);
	}

	const { outcome, found, error } = lookup;
	const { done, total } = (outcome && lookup.total > 0 ? lookup : coverage.data) ?? { done: 0, total: 0 };
	const missing = total - done;
	const message =
		outcome === "failed"
			? failure(error)
			: outcome && found > 0
				? tn(found, "Found genres for {n} artist.", "Found genres for {n} artists.", num(found))
				: outcome === "done" && total > 0
					? t("No new genres found.")
					: null;
	return (
		<div style={message || missing > 0 ? gap : undefined}>
			<p className={message ? `note${outcome === "failed" ? " is-error" : ""}` : "sr-only"} role="status">
				{message}
			</p>
			{missing > 0 && (
				<p className="note">
					{done > 0 && `${progressText(done, total)} `}
					{allowed
						? done === 0 && t("Genres come from looking up your artists. ")
						: t(
								"Genres come from looking up your artists through stats.fm's public search. Only artist names are sent. ",
							)}
					<button
						type="button"
						className="link"
						ref={button}
						onClick={() => {
							pressed.current = true;
							// The button names stats.fm and what is sent: pressing it is the go-ahead.
							if (!allowed) setSetting("genresViaStatsFm", true);
							startLookup(period);
						}}
					>
						{!allowed ? t("Look up with stats.fm") : done > 0 ? t("Look up the rest") : t("Look up genres now")}
					</button>
				</p>
			)}
		</div>
	);
}
