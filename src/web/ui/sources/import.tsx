/** Importing a Spotify export: the hook, the card and the moment it lands. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t, tn } from "../../../shared/i18n/i18n";
import { playThreshold } from "../../../shared/io/import";
import { type ImportSummary, importSummary } from "../../../shared/providers/local/import-summary";
import { countPlaysAndSkips } from "../../../shared/storage/play-events";
import { Busy, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { Icon } from "../components/icons";
import { DATA_CHANGED } from "../data";
import { Roll } from "../fx/motion";
import { storageProblem, storageProblemText } from "../import-errors";
import {
	type ImportOutcome,
	markSeen,
	setCountError,
	startImport,
	useCountError,
	useImportState,
} from "../import-store";
import { UseButton } from "./accounts";
import { ImportProgressBar, ImportReport, toneClass } from "./import-report";
import { Card } from "./parts";
import { ManageExport } from "./stored";

/**
 * The app's import for a page that takes files itself (Data trail). An outcome from before the
 * page was opened is old news there; the Sources page still shows it.
 */
export function useImport() {
	const { busy, outcome } = useImportState();
	const [old] = useState(outcome);
	const fresh = outcome === old ? null : outcome;
	useEffect(() => {
		if (fresh) markSeen();
	}, [fresh]);
	const msg = useMemo(() => fresh && { ok: fresh.tone !== "error", text: fresh.text }, [fresh]);
	return { busy, msg, added: fresh?.added ?? 0, trail: fresh?.trail ?? false, pick: startImport };
}

/** What the history holds after an import that brought plays; null until it is counted. */
export function useImportSummary(outcome: ImportOutcome | null): ImportSummary | null {
	const [counted, setCounted] = useState<{ of: ImportOutcome; summary: ImportSummary } | null>(null);
	useEffect(() => {
		if (!outcome || outcome.added === 0) return;
		let gone = false;
		importSummary(outcome.result?.imported ?? outcome.added).then(
			(summary) => !gone && setCounted({ of: outcome, summary }),
			// The number of new plays is known either way.
			() => {},
		);
		return () => {
			gone = true;
		};
	}, [outcome]);
	return counted && counted.of === outcome ? counted.summary : null;
}

/** The number of new plays rolls up, the first thing to see when an import lands. */
export function ImportCount({ n }: { n: number }) {
	return (
		<p className="import-done-count">
			<span className="import-done-n">
				<Roll text={`+${num(n)}`} />
			</span>{" "}
			<span className="import-done-label">{tn(n, "play added", "plays added")}</span>
		</p>
	);
}

/** The smallest and the largest dot of a year with plays, as radius. */
const DOT_MIN = 2.5;
const DOT_MAX = 6;

/**
 * The history as a trail: a dot for every year, its size the plays in it, and the Mint ring on
 * the newest. Lights up once from left to right, and after a later import only the years that
 * got something new.
 */
function YearTrail({ years }: { years: ImportSummary["years"] }) {
	const most = Math.max(...years.map((y) => y.plays));
	const last = years.length - 1;
	const fresh = years.filter((y) => y.added > 0);
	const label = years
		.filter((y) => y.plays > 0)
		.map((y) => `${y.year}: ${num(y.plays)}`)
		.join(", ");
	return (
		<div className="import-years-trail" style={{ "--years": years.length } as React.CSSProperties}>
			<svg
				className="import-trail"
				viewBox={`0 0 ${years.length * 20} 20`}
				role="img"
				aria-label={`${t("Plays per year")}: ${label}`}
			>
				{years.map(({ year, plays, added }, i) => (
					<circle
						key={year}
						className={`${i === last ? "import-trail-ring" : "import-trail-dot"}${plays ? "" : " is-empty"}${added ? " is-lit is-new" : ""}`}
						cx={10 + i * 20}
						cy={10}
						r={i === last ? 7 : plays ? DOT_MIN + (DOT_MAX - DOT_MIN) * Math.sqrt(plays / most) : 1.5}
						style={{ "--i": fresh.findIndex((y) => y.year === year) } as React.CSSProperties}
					/>
				))}
				<circle className="import-trail-hole" cx={10 + last * 20} cy={10} r={2.5} />
			</svg>
			<p className="import-years-ends" aria-hidden="true">
				<span>{years[0].year}</span>
				{last > 0 && <span>{years[last].year}</span>}
			</p>
		</div>
	);
}

/** How it went, in words. What stands big above it is only said, not shown again. */
function ImportStatus({ outcome }: { outcome: ImportOutcome | null }) {
	const big = !!outcome && outcome.tone !== "error" && outcome.added > 0;
	return (
		<p
			className={
				outcome && (!big || outcome.rest) ? `note${big && outcome.tone === "ok" ? "" : toneClass(outcome)}` : "sr-only"
			}
			role="status"
		>
			{big && <SrOnly>{`${tn(outcome.added, "Added {n} play", "Added {n} plays", num(outcome.added))}. `}</SrOnly>}
			{big ? outcome.rest : outcome?.text}
		</p>
	);
}

/** Phones can't drag a file onto the page. */
export const canDrop = () => !matchMedia("(pointer: coarse)").matches;

/** Import: a button plus a visible drop zone (GOV.UK file upload); the label names every accepted type. Drops are taken by DropZone. */
export function ImportCard({ count, skips, focus }: { count: number | null; skips: number; focus?: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const { providerId } = useApp();
	const { busy, outcome } = useImportState();
	const countError = useCountError();
	// On a phone the outcome lands below the fold, under the tab bar: bring it up (scroll-padding keeps it clear).
	// Not one that was here already when the page opened.
	const landing = useRef<HTMLDivElement>(null);
	const [old] = useState(outcome);
	const summary = useImportSummary(outcome);
	const fresh = !!outcome && outcome !== old;
	const toStats = !!outcome && outcome.added > 0 && providerId === "local";
	// Again once the years are counted, which makes it taller.
	// biome-ignore lint/correctness/useExhaustiveDependencies: summary re-runs it
	useEffect(() => {
		if (!outcome) return;
		markSeen();
		if (fresh) landing.current?.scrollIntoView({ block: "nearest" });
	}, [outcome, fresh, summary]);
	// The button was off while the import ran and lost the focus. Whoever went on elsewhere keeps theirs.
	const goOn = useRef<HTMLAnchorElement>(null);
	const choose = useRef<HTMLButtonElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per outcome
	useEffect(() => {
		if (!fresh || busy) return;
		const at = document.activeElement;
		// A heading only holds the focus after a page change; nobody is typing there.
		if (!at || at === document.body || at === choose.current || /^H\d$/.test(at.tagName))
			(goOn.current ?? choose.current)?.focus({ preventScroll: true });
	}, [outcome, busy]);
	// Right after the first import every play here is a new one: the same number twice.
	const counted = !!outcome && outcome.added > 0 && (count ?? 0) <= outcome.added;
	const pick = (files: FileList | null | undefined) => {
		void startImport(files);
		if (input.current) input.current.value = "";
	};
	return (
		<Card title={t("Spotify export")} focus={focus} head={(count ?? 0) > 0 && <UseButton id="local" />}>
			<ol className="steps">
				<li>
					{t("Request your")} <strong>{t("Extended streaming history")}</strong> {t("on")}{" "}
					<a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer noopener">
						{t("Spotify's privacy page")}
						<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
					</a>
					.
				</li>
				<li>{t("Wait for Spotify's email. It can take a few days.")}</li>
				<li>
					{t(
						"Import the zip here. A Soundtrail backup (the JSON file from Settings) or one from the Listening Stats desktop app works too.",
					)}
				</li>
			</ol>
			<div className="drop-zone">
				<input
					ref={input}
					type="file"
					accept=".json,.csv,.zip"
					multiple
					className="sr-only"
					tabIndex={-1}
					aria-hidden="true"
					onChange={(e) => pick(e.target.files)}
				/>
				<button
					ref={choose}
					type="button"
					className="btn-outline"
					disabled={busy}
					onClick={() => input.current?.click()}
				>
					{busy ? <Busy text={t("Importing")} /> : t("Choose a zip, JSON or CSV file")}
				</button>
				{canDrop() && <span className="muted">{t("or drop it anywhere on this page")}</span>}
			</div>
			<ImportProgressBar />
			<div ref={landing} className="import-landing">
				{outcome && outcome.tone !== "error" && outcome.added > 0 && (
					<div className="import-done">
						<ImportCount key={outcome.text} n={outcome.added} />
						{/* Its place is kept while the years are counted. */}
						<div className="import-years-slot">{summary && <YearTrail years={summary.years} />}</div>
					</div>
				)}
				<ImportStatus outcome={outcome} />
				{(toStats || outcome?.trail) && (
					<div className="button-row import-next">
						{toStats && (
							<a ref={goOn} className="btn-outline" href="#/">
								{t("Go to your stats")}
							</a>
						)}
						{/* The same file holds more than plays; say where to see it. */}
						{outcome?.trail && (
							<a className="text-link" href="#/datatrail">
								{t("See what else Spotify kept with every play")}
								<Icon name="chevron" size={16} />
							</a>
						)}
					</div>
				)}
			</div>
			<p className="muted small" hidden={counted}>
				{count === null
					? t("Counting…")
					: countError
						? storageProblemText(storageProblem(countError) ?? "unreadable")
						: count
							? `${tn(count, "{n} play in this browser.", "{n} plays in this browser.", num(count))}${
									skips
										? ` ${skips === 1 ? t("Plus {n} skip under {s} s, counted as a skip, not a play.", { n: num(skips), s: String(Math.round(playThreshold() / 1000)) }) : t("Plus {n} skips under {s} s, counted as skips, not plays.", { n: num(skips), s: String(Math.round(playThreshold() / 1000)) })}`
										: ""
								}`
							: skips
								? skips === 1
									? t("Plus {n} skip under {s} s, counted as a skip, not a play.", {
											n: num(skips),
											s: String(Math.round(playThreshold() / 1000)),
										})
									: t("Plus {n} skips under {s} s, counted as skips, not plays.", {
											n: num(skips),
											s: String(Math.round(playThreshold() / 1000)),
										})
								: t("Nothing imported yet.")}
			</p>
			<ManageExport />
			{outcome && <ImportReport outcome={outcome} />}
		</Card>
	);
}

/**
 * Imported plays, counted as the pages count them: skips (shorter than the
 * play threshold) are kept but are no plays. The third value is the skips.
 */
export function usePlayCount(): [number | null, () => void, number] {
	const [count, setCount] = useState<{ plays: number; skips: number } | null>(null);
	const [tick, setTick] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tick re-runs the count
	useEffect(() => {
		void countPlaysAndSkips().then(
			(n) => {
				setCountError(null);
				setCount(n);
			},
			(err) => {
				// Before the zeros, so nobody takes them for an empty history.
				setCountError(err ?? new Error("count failed"));
				setCount({ plays: 0, skips: 0 });
			},
		);
	}, [tick]);
	const recount = useCallback(() => setTick((n) => n + 1), []);
	useEffect(() => {
		window.addEventListener(DATA_CHANGED, recount);
		return () => window.removeEventListener(DATA_CHANGED, recount);
	}, [recount]);
	return [count?.plays ?? null, recount, count?.skips ?? 0];
}
