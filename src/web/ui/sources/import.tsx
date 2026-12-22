/** Importing a Spotify export: the hook, the card and the moment it lands. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { enrichArtists } from "../../../shared/enrichment/artists";
import { t, tn } from "../../../shared/i18n/i18n";
import { importFiles, playThreshold } from "../../../shared/io/import";
import { isConnected } from "../../../shared/providers/registry";
import { countPlaysAndSkips } from "../../../shared/storage/play-events";
import { Busy, Progress, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { Icon } from "../components/icons";
import { errorText, refreshAll } from "../data";
import { Roll } from "../fx/motion";
import { holdUpdate } from "../shell/hold-update";
import { UseButton } from "./accounts";
import { Card } from "./parts";

/**
 * Importing a file: shared by the Sources page and the connect screen, so
 * both say the same thing about the same file.
 */
export function useImport(onChange?: () => void) {
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
	// How many plays the last import added: the success moment counts up to it.
	const [added, setAdded] = useState(0);
	// The last import was a Spotify export, so the Data trail page has something to show.
	const [trail, setTrail] = useState(false);
	const { setProvider, providerId } = useApp();
	const [genres] = useSetting("genresViaStatsFm");
	// A second drop while one import runs would build its duplicate check before the
	// first one has written anything, and store every play twice.
	const running = useRef(false);
	/**
	 * Plays added, or undefined when nothing was imported. Several files (Safari unpacks
	 * the zip into its JSON files) are read one after another and reported as one.
	 */
	const pick = async (input: File | FileList | File[] | null | undefined): Promise<number | undefined> => {
		const files = input instanceof File ? [input] : [...(input ?? [])];
		if (files.length === 0 || running.current) return undefined;
		running.current = true;
		const release = holdUpdate();
		setBusy(true);
		setMsg(null);
		setAdded(0);
		setTrail(false);
		try {
			const r = await importFiles(files);
			setTrail(r.trail);
			const plays = r.imported - r.skips;
			const secs = String(Math.round(playThreshold() / 1000));
			if (plays === 0 && r.duplicates === 0 && r.skips > 0) {
				// Only very short entries: stored as skips, but there is nothing to show.
				setMsg({
					ok: false,
					text: t("{file} only has entries under {s} s. Those count as skips, so there are no plays to show.", {
						file: files.map((f) => f.name).join(", "),
						s: secs,
					}),
				});
				refreshAll();
				onChange?.();
				return undefined;
			}
			if (r.imported === 0 && r.duplicates === 0) {
				// Podcasts or videos only: the file was read, but there is nothing to count.
				setMsg({
					ok: false,
					text:
						r.ignored > 0
							? t(
									"{file} has no music plays, only podcasts or videos. Pick the Streaming_History_Audio files or the whole zip.",
									{ file: files.map((f) => f.name).join(", ") },
								)
							: t("No plays found in {file}. Pick the zip from Spotify or a backup file.", {
									file: files.map((f) => f.name).join(", "),
								}),
				});
				return undefined;
			}
			const parts = [tn(plays, "Added {n} play", "Added {n} plays", num(plays))];
			if (r.skips)
				parts.push(
					r.skips === 1
						? t("{n} skip under {s} s not counted", { n: num(r.skips), s: secs })
						: t("{n} skips under {s} s not counted", { n: num(r.skips), s: secs }),
				);
			if (r.duplicates)
				parts.push(
					tn(r.duplicates, "{n} entry was already there", "{n} entries were already there", num(r.duplicates)),
				);
			if (r.errors) parts.push(tn(r.errors, "{n} couldn't be read", "{n} couldn't be read", num(r.errors)));
			setMsg({ ok: true, text: `${parts.join(". ")}.` });
			setAdded(plays);
			// Only switch when the current source can't show anything (sample data, or not connected).
			if (r.imported > 0 && (providerId === "demo" || (providerId !== "local" && !isConnected(providerId))))
				setProvider("local");
			refreshAll();
			onChange?.();
			if (genres || isConnected("statsfm")) void enrichArtists().then(refreshAll, () => {});
			return plays;
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
			return undefined;
		} finally {
			running.current = false;
			release();
			setBusy(false);
		}
	};
	return { busy, msg, added, trail, pick };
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
export function ImportCard({
	count,
	skips,
	onChange,
	focus,
}: {
	count: number | null;
	skips: number;
	onChange: () => void;
	focus?: boolean;
}) {
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const { busy, msg, added, trail, pick: pickFile } = useImport(onChange);
	// On a phone the outcome lands below the fold, under the tab bar: bring it up (scroll-padding keeps it clear).
	const outcome = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		if (msg) outcome.current?.scrollIntoView({ block: "nearest" });
	}, [msg]);
	const pick = async (files: FileList | null | undefined) => {
		await pickFile(files);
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
					void pick(e.dataTransfer.files);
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
					onChange={(e) => void pick(e.target.files)}
				/>
				<button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? <Busy text={t("Importing")} /> : t("Choose a zip, JSON or CSV file")}
				</button>
				<span className="muted">{t("or drop it here")}</span>
			</div>
			{busy && <Progress label={t("Reading your file. Big exports can take a minute.")} />}
			<p className="muted small">
				{count === null
					? t("Counting…")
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
			{msg?.ok && added > 0 && <ImportDone key={msg.text} n={added} />}
			<p ref={outcome} className={msg ? `note ${msg.ok ? "is-ok" : "is-error"}` : "sr-only"} role="status">
				{msg?.text}
			</p>
			{/* The same file holds more than plays; say where to see it. */}
			{msg?.ok && trail && (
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
		void countPlaysAndSkips().then(setCount, () => setCount({ plays: 0, skips: 0 }));
	}, [tick]);
	const recount = useCallback(() => setTick((n) => n + 1), []);
	return [count?.plays ?? null, recount, count?.skips ?? 0];
}
