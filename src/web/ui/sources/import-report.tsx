/** The running import, what became of each file, and the settings a backup would change. */
import { useEffect, useRef, useState } from "react";
import { longDate } from "../../../shared/i18n/dates";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { LANGUAGES, type Lang } from "../../../shared/i18n/languages";
import {
	applySettings,
	type FileResult,
	type ImportResult,
	type RestoredName,
	type SettingDifference,
} from "../../../shared/io/import";
import { asksListenBrainz, CHOICES, isChoice, readChoice } from "../../../shared/io/web-choices";
import { getSetting } from "../../../shared/settings/registry";
import { num } from "../components/format";
import { startLookup } from "../components/genre-lookup";
import { Icon } from "../components/icons";
import { refreshAll } from "../data";
import { entryProblemText, leftOutText } from "../import-errors";
import { type ImportOutcome, markSeen, stopImport, useImportState } from "../import-store";
import { yearList } from "../import-years";
import { coversSend, genresSend } from "./sends";
import { reloadPage } from "./upkeep";

/** Files up to here are listed right away; Spotify's zip can hold dozens. */
const SHOW_FILES = 4;

export const toneClass = (o: ImportOutcome): string =>
	o.tone === "ok" ? " is-ok" : o.tone === "error" ? " is-error" : " is-part";

const percent = (share: number) => share.toLocaleString(LOCALE, { style: "percent", maximumFractionDigits: 0 });

const DOTS = 14;

/**
 * How far the running import is, on every page that shows it. Nothing while none runs.
 * The trail is the share done: a dot for every fifteenth, and the ring waits for the end.
 * Below it, each year of a Spotify export lights once its file has been read.
 */
export function ImportProgressBar() {
	const { busy, progress, years, refused } = useImportState();
	const box = useRef<HTMLDivElement>(null);
	const [before] = useState(busy);
	// Started on this page: bring it up when the button sits at the lower edge.
	useEffect(() => {
		if (busy && !before) box.current?.scrollIntoView({ block: "nearest" });
	}, [busy, before]);
	if (!busy) return null;
	const share = progress?.share ?? 0;
	const step = progress?.step === "saving" ? t("Saving plays") : t("Reading your file");
	return (
		<div className="import-progress" ref={box}>
			<div
				className="import-bar"
				role="progressbar"
				aria-label={t("Importing")}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.floor(share * 100)}
				aria-valuetext={`${step}, ${percent(share)}`}
			>
				<svg className="import-trail" viewBox={`0 0 ${DOTS * 20 + 20} 20`} aria-hidden="true">
					{Array.from({ length: DOTS }, (_, i) => (
						<circle
							key={i}
							className={`import-trail-dot${share * (DOTS + 1) >= i + 1 ? " is-lit" : ""}`}
							cx={10 + i * 20}
							cy={10}
							r={3.5}
						/>
					))}
					<circle className="import-trail-end" cx={10 + DOTS * 20} cy={10} r={7} />
				</svg>
			</div>
			<ul className="import-years" aria-hidden="true">
				{yearList(years).map(({ year, read }) => (
					<li key={year} className={read ? "is-read" : undefined}>
						{year}
					</li>
				))}
			</ul>
			<p className="note import-progress-line">
				<span className="import-progress-text">
					{percent(share)} · {step}
					{progress && `: ${progress.file}`}
				</span>
				<button type="button" className="link" onClick={stopImport}>
					{t("Stop")}
				</button>
			</p>
			<p className="note">{t("You can keep looking around. The import goes on as long as this tab is open.")}</p>
			<p className={refused ? "note" : "sr-only"} role="status">
				{refused && t("An import is already running. Pick the next file when it's done.")}
			</p>
		</div>
	);
}

/** Something in the file counts as a play, new or known. */
const hasPlays = (f: FileResult) => f.imported > f.skips || f.duplicates > 0;

/** "3,000 new plays, 120 skips, 40 already there, left out: 3 podcasts" */
function counts(f: FileResult): string {
	if (f.imported + f.duplicates + f.ignored + f.errors === 0) return t("No entries");
	const plays = f.imported - f.skips;
	return [
		tn(plays, "{n} new play", "{n} new plays", num(plays)),
		f.skips && tn(f.skips, "{n} skip", "{n} skips", num(f.skips)),
		f.duplicates && tn(f.duplicates, "{n} already there", "{n} already there", num(f.duplicates)),
		f.ignored && t("left out: {list}", { list: leftOutText(f.leftOut ?? {}) }),
	]
		.filter(Boolean)
		.join(", ");
}

/** "90 not readable (date missing or impossible)" */
function problems(f: FileResult): string {
	const why = [...new Set(Object.keys(f.errorKinds ?? {}).map(entryProblemText))].join(", ");
	return `${tn(f.errors, "{n} not readable", "{n} not readable", num(f.errors))}${why && ` (${why})`}`;
}

function FileLine({ f }: { f: FileResult }) {
	const bad = f.status === "failed";
	return (
		<li className={bad || f.errors > 0 ? "is-bad" : undefined}>
			<Icon name={bad ? "close" : hasPlays(f) ? "check" : "chevron"} size={16} />
			<span>
				<span className="import-file">{f.name}</span>
				<span className="block">
					{bad
						? `${t("Not read")}: ${f.reason ?? ""}`
						: f.status === "skipped"
							? (f.reason ?? t("Not opened: not a zip, JSON or CSV file"))
							: counts(f)}
				</span>
				{f.errors > 0 && <span className="block import-bad">{problems(f)}</span>}
			</span>
		</li>
	);
}

function period(first: number, last: number): string {
	const from = longDate(first);
	const to = longDate(last);
	return from === to
		? t("The files cover {date}.", { date: from })
		: t("The files cover {from} to {to}.", { from, to });
}

/** What was read, file by file. What went wrong stands first and is never folded away. */
export function ImportReport({ outcome }: { outcome: ImportOutcome }) {
	const r = outcome.result;
	if (!r) return null;
	const bad = r.files.filter((f) => f.status === "failed" || f.errors > 0);
	const good = r.files.filter((f) => !bad.includes(f));
	const line = (f: FileResult, i: number) => <FileLine key={`${i}-${f.name}`} f={f} />;
	const long = r.files.length > SHOW_FILES;
	return (
		<div className="import-report">
			{r.first !== null && r.last !== null && <p className="note">{period(r.first, r.last)}</p>}
			{bad.length > 0 && <ul>{bad.slice(0, SHOW_FILES).map(line)}</ul>}
			{bad.length > SHOW_FILES && (
				<details>
					<summary>
						{tn(
							bad.length - SHOW_FILES,
							"{n} more file with problems",
							"{n} more files with problems",
							num(bad.length - SHOW_FILES),
						)}
					</summary>
					<ul>{bad.slice(SHOW_FILES).map(line)}</ul>
				</details>
			)}
			{good.length > 0 &&
				(long ? (
					<details>
						<summary>
							{good.some(hasPlays)
								? tn(good.length, "{n} file without problems", "{n} files without problems", num(good.length))
								: tn(good.length, "{n} file without plays", "{n} files without plays", num(good.length))}
						</summary>
						<ul>{good.map(line)}</ul>
					</details>
				) : (
					<ul>{good.map(line)}</ul>
				))}
			<BackupSettings key={outcome.id} result={r} />
		</div>
	);
}

/** The settings this page has, by name. A backup from the desktop app holds others, which do nothing here. */
function settingLabel(name: RestoredName): string | null {
	switch (name) {
		case "language":
			return t("Language");
		case "weekStart":
			return t("Week starts on");
		case "use24HourTime":
			return t("24-hour clock");
		case "rankMode":
			return t("Rank by");
		case "coverLookup":
			return t("Load covers and artist photos");
		case "countPrivate":
			return t("Count private sessions");
		case "genresViaStatsFm":
			return t("Look up genres for your Spotify export");
		case "thresholdMs":
			return t("When an entry counts as a play");
		case "motion":
			return t("Animations");
		case "sound":
			return t("Sound");
		case "compareWith":
			return t("Who you compare with");
		default:
			return null;
	}
}

const seconds = (ms: unknown) => String(Number(ms) / 1000);

function settingValue(name: RestoredName, v: unknown): string {
	if (name === "thresholdMs") return t("from {s} s on", { s: seconds(v) });
	if (name === "motion" || name === "sound") return v === "on" ? t("On") : t("Off");
	if (name === "compareWith") {
		if (asksListenBrainz(v)) return `${v.slice(3)} (ListenBrainz)`;
		return !v ? t("Nobody") : String(v).startsWith("me:") ? t("Yourself") : t("A friend's link");
	}
	if (name === "language" && v !== "auto") return LANGUAGES[v as Lang].name;
	switch (v) {
		case true:
			return t("On");
		case false:
			return t("Off");
		case "auto":
			return t("Automatic");
		case "monday":
			return t("Monday");
		case "sunday":
			return t("Sunday");
		case "streams":
			return t("Plays");
		default:
			return t("Listening time");
	}
}

/** What follows from taking it over, for what sends something out or changes the numbers. */
function effectText(d: SettingDifference): string | null {
	if (d.name === "thresholdMs")
		return t(
			"Files you import from then on count every entry of {s} s or more as a play. Plays that are already here stay as they are. There is no switch for this: only a reset, which deletes everything here, undoes it.",
			{ s: seconds(d.saved) },
		);
	if (d.name === "compareWith" && d.sends) return t("The Compare page then asks ListenBrainz about this name.");
	if (d.saved !== true) return null;
	if (d.name === "coverLookup") return coversSend();
	if (d.name === "genresViaStatsFm") return genresSend();
	return null;
}

/** What holds right now: a switch may have been used since the import. */
const valueNow = (name: RestoredName): unknown =>
	isChoice(name) ? (readChoice(name) ?? CHOICES[name].standard) : getSetting(name);

/** What was decided about an import's settings. The report comes back with its page, the question doesn't. */
const answers = new WeakMap<ImportResult, string>();

function BackupSettings({ result }: { result: ImportResult }) {
	const asked = result.settingsLeft.filter((d) => settingLabel(d.name) && valueNow(d.name) !== d.saved);
	const back = result.settingsRestored.map(settingLabel).filter(Boolean);
	// What sends something or changes the numbers starts unticked: only the user turns that on.
	const [chosen, setChosen] = useState(() => new Set(asked.filter((d) => !effectText(d)).map((d) => d.name)));
	const [answer, setAnswer] = useState(answers.get(result) ?? "");
	const settle = (text: string) => {
		answers.set(result, text);
		setAnswer(text);
	};
	const apply = () => {
		const list = asked.filter((d) => chosen.has(d.name));
		applySettings(list);
		settle(
			tn(list.length, "{n} setting taken from the backup.", "{n} settings taken from the backup.", num(list.length)),
		);
		// Every text is picked once at start, so another language needs the page to load again.
		const lookUp = list.some((d) => d.name === "genresViaStatsFm" && d.saved === true);
		if (list.some((d) => d.name === "language")) return reloadPage(lookUp);
		if (lookUp) startLookup();
		refreshAll();
	};
	return (
		<>
			{back.length > 0 && (
				<p className="note">{t("Also restored from the backup: {list}.", { list: back.join(", ") })}</p>
			)}
			{asked.length > 0 && !answer && (
				<fieldset className="import-settings">
					<legend>{t("The backup has other settings. Which ones do you want to take over?")}</legend>
					{asked.map((d) => (
						<label key={d.name}>
							<input
								type="checkbox"
								checked={chosen.has(d.name)}
								onChange={(e) => {
									const next = new Set(chosen);
									if (e.target.checked) next.add(d.name);
									else next.delete(d.name);
									setChosen(next);
								}}
							/>
							<span>
								<strong>{settingLabel(d.name)}</strong>
								<span className="block">
									{t("Now: {now}. In the backup: {saved}.", {
										now: settingValue(d.name, valueNow(d.name)),
										saved: settingValue(d.name, d.saved),
									})}
								</span>
								{effectText(d) && <span className="block">{effectText(d)}</span>}
							</span>
						</label>
					))}
					<span className="button-row">
						<button type="button" className="btn-outline is-small" disabled={chosen.size === 0} onClick={apply}>
							{t("Take over")}
						</button>
						<button
							type="button"
							className="btn-outline is-small"
							onClick={() => settle(t("Your settings stay as they are."))}
						>
							{t("Keep mine")}
						</button>
					</span>
				</fieldset>
			)}
			<p className={answer ? "note" : "sr-only"} role="status">
				{answer}
			</p>
		</>
	);
}

/** Pages that show the import themselves. */
const SHOWS_IMPORT = new Set(["sources", "datatrail"]);

/** Everywhere else: one line that an import is running, and how it ended until someone has seen it. */
export function ImportNotice({ page }: { page: string }) {
	const { busy, progress, outcome, seen } = useImportState();
	if (SHOWS_IMPORT.has(page) || !(busy || (outcome && !seen))) return null;
	return (
		<section className="notice import-notice" aria-label={t("Spotify export")}>
			{busy && (
				<span>
					<strong>{t("Your import is running.")}</strong> {percent(progress?.share ?? 0)}
				</span>
			)}
			<span className={busy ? "sr-only" : undefined} role="status">
				{!busy && outcome?.text}
			</span>
			<span className="notice-actions">
				<a className="btn-outline is-small" href="#/sources?add=import">
					{busy ? t("Show progress") : t("Show report")}
				</a>
				{!busy && (
					<button type="button" className="btn-outline is-small" onClick={markSeen}>
						{t("Close")}
					</button>
				)}
			</span>
		</section>
	);
}
