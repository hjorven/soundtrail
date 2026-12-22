/** Importing a Spotify export: the hook, the card and the moment it lands. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t, tn } from "../../../shared/i18n/i18n";
import { playThreshold } from "../../../shared/io/import";
import { countPlaysAndSkips } from "../../../shared/storage/play-events";
import { Busy, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { Icon } from "../components/icons";
import { DATA_CHANGED } from "../data";
import { Roll } from "../fx/motion";
import { storageProblem, storageProblemText } from "../import-errors";
import { markSeen, setCountError, startImport, useCountError, useImportState } from "../import-store";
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

/**
 * The moment an import lands: the number of new plays rolls up, and a trail
 * of dots lights from left to right once, ending in the Mint ring ("this one":
 * your listening, now here). Visual only; the status line says it in words.
 * Where a page already has its trail (the connect screen), only the count shows.
 */
export function ImportDone({ n, trail = true }: { n: number; trail?: boolean }) {
	const dots = 14;
	return (
		<div className="import-done" aria-hidden="true">
			<p className="import-done-count">
				<span className="import-done-n">
					<Roll text={`+${num(n)}`} />
				</span>
				<span className="import-done-label">{tn(n, "play added", "plays added")}</span>
			</p>
			{trail && (
				<svg className="import-trail" viewBox={`0 0 ${dots * 20 + 20} 20`} role="presentation">
					{Array.from({ length: dots }, (_, i) => (
						<circle
							key={i}
							className="import-trail-dot"
							cx={10 + i * 20}
							cy={10}
							r={3.5}
							style={{ "--i": i } as React.CSSProperties}
						/>
					))}
					<circle
						className="import-trail-ring"
						cx={10 + dots * 20}
						cy={10}
						r={7}
						style={{ "--i": dots } as React.CSSProperties}
					/>
				</svg>
			)}
		</div>
	);
}

/** Import: a button plus a visible drop zone (GOV.UK file upload); the label names every accepted type. */
export function ImportCard({ count, skips, focus }: { count: number | null; skips: number; focus?: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const { busy, outcome } = useImportState();
	const countError = useCountError();
	// On a phone the outcome lands below the fold, under the tab bar: bring it up (scroll-padding keeps it clear).
	// Not one that was here already when the page opened.
	const status = useRef<HTMLParagraphElement>(null);
	const [old] = useState(outcome);
	useEffect(() => {
		if (!outcome) return;
		markSeen();
		if (outcome !== old) status.current?.scrollIntoView({ block: "nearest" });
	}, [outcome, old]);
	const pick = (files: FileList | null | undefined) => {
		void startImport(files);
		if (input.current) input.current.value = "";
	};
	return (
		<Card
			title={t("Spotify export")}
			focus={focus}
			className={over ? "is-drop" : undefined}
			head={(count ?? 0) > 0 && <UseButton id="local" />}
			dropProps={{
				onDragOver: (e) => {
					e.preventDefault();
					setOver(true);
				},
				onDragLeave: () => setOver(false),
				onDrop: (e) => {
					e.preventDefault();
					setOver(false);
					pick(e.dataTransfer.files);
				},
			}}
		>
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
				<button type="button" className="btn-outline" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? <Busy text={t("Importing")} /> : t("Choose a zip, JSON or CSV file")}
				</button>
				<span className="muted">{t("or drop it here")}</span>
			</div>
			<ImportProgressBar />
			<p className="muted small">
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
			{outcome && outcome.tone !== "error" && outcome.added > 0 && (
				<ImportDone key={outcome.text} n={outcome.added} trail={outcome.tone === "ok"} />
			)}
			<p ref={status} className={outcome ? `note${toneClass(outcome)}` : "sr-only"} role="status">
				{outcome?.text}
			</p>
			{outcome && <ImportReport outcome={outcome} />}
			{/* The same file holds more than plays; say where to see it. */}
			{outcome?.trail && (
				<a className="text-link" href="#/datatrail">
					{t("See what else Spotify kept with every play")}
					<Icon name="chevron" size={16} />
				</a>
			)}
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
