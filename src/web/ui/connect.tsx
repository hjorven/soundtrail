/**
 * The connect screen (UX concept 2): one place to bring your listening in.
 *
 * Instead of a card per source stacked down the page, you pick the source
 * first (a radio group shaped as chips, since it's one choice of four) and
 * only that source's fields appear. The logo's trail on the left is the
 * progress: every letter you type lights one more dot, and connecting draws
 * the solid line home to the ring, which is the brand book's "you are here".
 * What to do comes first, what to read after it: on a phone the source and its
 * field are in the first view, promises and the cover note follow below.
 * Motion only happens in answer to typing or connecting; with reduced motion
 * the trail just shows its end state.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { longDate } from "../../shared/i18n/dates";
import { t, tn } from "../../shared/i18n/i18n";
import {
	connectErrorText,
	connectLastFm,
	connectListenBrainz,
	connectStatsFm,
	parseProfileLink,
} from "../../shared/providers/connections";
import { firstPlayAt } from "../../shared/providers/local/import-summary";
import { isConnected } from "../../shared/providers/registry";
import { getSetting, onSettingChange, type ProviderId } from "../../shared/settings/registry";
import { lastWriteAt } from "../../shared/storage/play-events";
import { announce, focusHeading } from "./a11y";
import { Busy, Choice, Lockup, SrOnly } from "./components/basics";
import { num } from "./components/format";
import { Icon } from "./components/icons";
import { holdDrops, useDragOver } from "./drop-zone";
import { storageProblem, storageProblemText } from "./import-errors";
import {
	type ImportOutcome,
	importState,
	markSeen,
	onImported,
	privateText,
	startImport,
	useCountError,
	useImportState,
} from "./import-store";
import { useRoute } from "./route";
import { PAGES, type Page } from "./shell/routes";
import { scrollPage } from "./shell/scroll";
import { canDrop, friendLink, ImportCount, useImportSummary } from "./sources/import";
import { ImportProgressBar, ImportReport, toneClass } from "./sources/import-report";
import { Field } from "./sources/parts";

type SourceKey = "listenbrainz" | "statsfm" | "import" | "lastfm";

/**
 * Order: free sources that keep up on their own first, then the one-off
 * export, then Last.fm, which now needs a paid Pro account for API keys.
 */
const SOURCES: { value: SourceKey; label: string; what: string }[] = [
	{
		value: "listenbrainz",
		label: "ListenBrainz",
		what: t("Free and open. Connect Spotify to ListenBrainz once and it records every play from then on."),
	},
	{
		value: "statsfm",
		label: "stats.fm",
		what: t("Free profile with your full history and covers. Play counts per track need stats.fm Plus."),
	},
	{
		value: "import",
		label: t("Spotify export"),
		what: t("No account at all. Import the history file Spotify emails you; it stays in this browser."),
	},
	{
		value: "lastfm",
		label: "Last.fm",
		what: t("Needs your own API key, and Last.fm now only issues keys to Last.fm Pro accounts."),
	},
];

/* ---------------- the trail ---------------- */

/**
 * The trail is the logo itself, drawn large with the logo's own geometry
 * (48 px grid, 4.4 stroke): five thick dots, then the solid stroke, then the
 * ring. It starts grey and follows what you do, in the logo's own order:
 *   1. typing fills up to four dots, one per letter; pasting lights them
 *      one after another; the fifth dot waits for Connect, because only
 *      then is the input known to be complete, whatever its length;
 *   2. pressing Connect draws the solid part while the name is checked,
 *      which makes it the loading indicator, and it runs back on an error;
 *   3. success lights the ring, and only then the dashboard comes in.
 * An import has a real share to show: the dots are the first third, the reading of
 * the file, the solid part the rest, and the ring is the end. Files dragged over
 * the page light the dots and the ring: this is where they go.
 */
const DOTS: [number, number][] = [
	[34, 12.5],
	[27.4, 12.5],
	[20.8, 12.54],
	[15.87, 16.42],
	[17.09, 22.56],
];
const SOLID = "M21.5 24.5h5a6 6 0 0 1 0 12H17";
/** Gap between dots lighting in one step (paste, or the run to the end on Connect). */
const STEP_MS = 70;

/** The part of an import its dots stand for: reading the file (see `progressOf` in io/import.ts). */
const READING = 0.35;

function Trail({
	lit,
	busy,
	done,
	target,
	share,
}: {
	lit: number;
	busy: boolean;
	done: boolean;
	/** Files are over the page. */
	target: boolean;
	/** How far the import is, null while none runs. */
	share: number | null;
}) {
	const all = busy || done || target;
	const shown =
		share !== null ? Math.min(DOTS.length, Math.floor((share / READING) * DOTS.length)) : all ? DOTS.length : lit;
	const line = share === null ? 0 : Math.max(0, (share - READING) / (1 - READING));
	// Dots that light in the same step do so one after another, so a pasted
	// name runs along the trail instead of all dots jumping on at once. A
	// single typed letter lights its dot right away.
	const before = useRef(shown);
	const from = before.current;
	useEffect(() => {
		before.current = shown;
	}, [shown]);
	// The solid part waits for the dots that are still on their way.
	const lead = Math.max(0, shown - from) * STEP_MS;
	return (
		<svg className="trail" viewBox="9 5 34 40" aria-hidden="true">
			<g transform="translate(2 0)">
				{DOTS.map(([x, y], i) => (
					<circle
						key={`${x}-${y}`}
						cx={x}
						cy={y}
						r={2.2}
						className={`trail-dot${i < shown ? " is-lit" : ""}`}
						style={{ "--wait": `${Math.max(0, i - from) * STEP_MS}ms` } as React.CSSProperties}
					/>
				))}
				<path d={SOLID} className="trail-solid" />
				<path
					d={SOLID}
					pathLength={1}
					className={`trail-solid is-fill${line > 0 ? " is-share" : done ? " is-done" : busy ? " is-busy" : ""}`}
					style={{ "--wait": `${lead}ms`, "--line": line } as React.CSSProperties}
				/>
				<circle
					cx="15"
					cy="36.5"
					r="5"
					className={`trail-ring${done ? " is-done" : target ? " is-target" : ""}`}
					style={{ "--wait": `${lead}ms` } as React.CSSProperties}
				/>
				<circle cx="15" cy="36.5" r="1.8" className="trail-hole" />
			</g>
		</svg>
	);
}

/* ---------------- the account form ---------------- */

/**
 * What was typed and how the check goes. Kept outside the screen: whoever looks at another page
 * meanwhile finds the name, the running check or its error when they come back.
 */
interface Account {
	source: SourceKey;
	name: string;
	key: string;
	errors: { name?: string; key?: string };
	state: "idle" | "busy" | "done";
	doneText: string;
}

const EMPTY: Account = { source: "listenbrainz", name: "", key: "", errors: {}, state: "idle", doneText: "" };
let account = EMPTY;
/** One while the screen is open. */
const subs = new Set<() => void>();

function setAccount(next: Partial<Account>): void {
	account = { ...account, ...next };
	for (const fn of subs) fn();
}

/** One function for good: with a new one at every render React would leave and enter each time. */
function onAccount(fn: () => void): () => void {
	subs.add(fn);
	return () => {
		subs.delete(fn);
		// Connected and on to the stats: the next account starts empty.
		if (account.state === "done") account = EMPTY;
	};
}

const useAccount = (): Account => useSyncExternalStore(onAccount, () => account);

// Another account was connected, or plays came in from a file: what failed here before that is
// settled. A check under way says itself how it went.
const settle = () => {
	if (account.state === "idle") setAccount(EMPTY);
};
onSettingChange("activeProvider", (id) => {
	if (id !== "local" && id !== "demo" && isConnected(id)) settle();
});
onImported(() => {
	if (importState().outcome?.added) settle();
});

const accountFailed = (): boolean => !!account.errors.name || !!account.errors.key;

/* ---------------- the screen ---------------- */

const FEEDS = new Set<Page>(["year", "tracks", "artists", "albums", "genres", "times", "history"]);

const hasProblems = (o: ImportOutcome) => o.tone !== "ok" || !!o.result?.settingsLeft.length;

/**
 * An import that brought plays, in the place of the form: how many, since when, what they hold.
 * It stays until the button is pressed or another page is opened. `later` is how a file went that
 * was dropped here afterwards and brought nothing new.
 */
function Landed({ outcome, later, onGo }: { outcome: ImportOutcome; later: ImportOutcome | null; onGo: () => void }) {
	const summary = useImportSummary(outcome);
	const [countPrivate] = useSetting("countPrivate");
	const [first, setFirst] = useState<number | null>(null);
	const go = useRef<HTMLButtonElement>(null);
	const back = useRef<HTMLAnchorElement>(null);
	const friend = friendLink(back, "btn");
	const laterRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		// The trail and the number are at the top, also on a phone that was scrolled to the file button.
		scrollPage(0);
		(back.current ?? go.current)?.focus({ preventScroll: true });
		firstPlayAt().then(setFirst, () => {});
	}, []);
	useEffect(() => {
		if (!later) return;
		laterRef.current?.scrollIntoView({ block: "nearest" });
		// Stopped with its own button, which is gone now.
		if (document.activeElement === document.body) (back.current ?? go.current)?.focus({ preventScroll: true });
	}, [later]);
	const note = [outcome.tone === "error" ? outcome.text : outcome.rest, privateText(outcome, countPrivate)]
		.filter(Boolean)
		.join(" ");
	return (
		<div className="connect-landed">
			<ImportCount n={outcome.added} />
			{/* Two lines from the start, so nothing moves when they are counted. */}
			<p className="connect-landed-facts">
				<span className="block">{first !== null && t("since {date}", { date: longDate(first) })}</span>
				<span className="block">
					{summary &&
						`${tn(summary.artists, "{n} artist", "{n} artists", num(summary.artists))}, ${tn(summary.songs, "{n} song", "{n} songs", num(summary.songs))}`}
				</span>
			</p>
			{note && <p className={`note${outcome.tone === "ok" ? "" : toneClass(outcome)}`}>{note}</p>}
			<div className="button-row">
				{friend}
				<button ref={go} type="button" className={friend ? "btn-outline" : "btn"} onClick={onGo}>
					{t("Go to your stats")}
				</button>
			</div>
			<ImportProgressBar />
			<div ref={laterRef} className="connect-later">
				<p className={later ? `note${toneClass(later)}` : "sr-only"} role="status">
					{later?.text}
				</p>
				{later && hasProblems(later) && <ImportReport outcome={later} />}
			</div>
			{hasProblems(outcome) && <ImportReport outcome={outcome} />}
		</div>
	);
}

/** The stored plays can't be counted. Says so instead of looking like a first visit. */
function StorageProblemNote({ error }: { error: unknown }) {
	const kind = storageProblem(error) ?? "unreadable";
	return (
		<div className="storage-problem" role="alert">
			<p>
				<strong>{kind === "blocked" ? t("Saving is switched off.") : t("Your plays can't be read right now.")}</strong>
			</p>
			<p className="muted">{storageProblemText(kind)}</p>
			<button type="button" className="btn" onClick={() => location.reload()}>
				{t("Reload")}
			</button>
		</div>
	);
}

export function Connect({ onBusy }: { onBusy: (holding: boolean) => void }) {
	const { setProvider } = useApp();
	const { page, visit } = useRoute();
	const { name, key, errors, state, doneText } = useAccount();
	const [source, setSource] = useState<SourceKey>(() =>
		// Only the export fills the Data trail. An account that is being checked, or whose check failed, comes first.
		state === "idle" && !accountFailed() && (importState().busy || importState().outcome || page === "datatrail")
			? "import"
			: account.source,
	);
	const nameRef = useRef<HTMLInputElement>(null);
	const keyRef = useRef<HTMLInputElement>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	// The field an error belongs to, focused once it can take the focus again.
	const focusNext = useRef<"name" | "key" | null>(null);
	// A pasted link picked another source: said once, until the next change.
	const [linkNote, setLinkNote] = useState("");
	const { busy: importing, progress, outcome } = useImportState();
	const over = useDragOver();
	const countError = useCountError();
	// Plays were written here before, so an unreadable history is not a first visit.
	const [hadPlays] = useState(() => lastWriteAt() > 0);
	// An import's outcome belongs to the import: gone once another source is picked. One that
	// brought plays and was over before this screen opened is not shown: those plays are gone since.
	// Neither is an error that was read before an account was tried.
	const [hidden, setHidden] = useState(() => {
		const { outcome: o, seen } = importState();
		return o && (o.added > 0 || (seen && (account.state !== "idle" || accountFailed()))) ? o : null;
	});
	const landed = outcome === hidden ? null : outcome;
	// Plays came in: the result stays until you go on, by its button or by opening another page.
	const [released, setReleased] = useState<ImportOutcome | null>(null);
	// A file that brings nothing new doesn't take its place, and neither does one that is still being read.
	const [kept, setKept] = useState<ImportOutcome | null>(null);
	const result = landed && landed.added > 0 ? landed : landed || importing ? kept : null;
	if (kept !== result) setKept(result);
	const arrived = !!result && released !== result;
	const chooseRef = useRef<HTMLButtonElement>(null);
	const outcomeRef = useRef<HTMLDivElement>(null);
	const info = SOURCES.find((s) => s.value === source) ?? SOURCES[0];
	const isImport = source === "import";

	// Dots follow the input, but a name can be 2 letters or 30 and nobody knows
	// which, so typing never finishes the trail: it fills at most four dots.
	// The fifth belongs to pressing Connect, which is the one moment the input
	// is known to be complete. Last.fm splits its four: two for the name, one
	// when the key is started, one when it has its 32 characters.
	const letters = name.trim().length;
	const keyLen = key.trim().length;
	const typed = DOTS.length - 1;
	const lit = isImport
		? 0
		: source === "lastfm"
			? Math.min(2, letters) + (keyLen >= 32 ? 2 : keyLen > 0 ? 1 : 0)
			: Math.min(typed, letters);

	// Whoever went on to the stats isn't held up by the next file; its outcome is told there.
	const holding = arrived || (importing && !result);
	useEffect(() => onBusy(holding), [holding, onBusy]);
	useEffect(() => () => onBusy(false), [onBusy]);
	// Dropped anywhere, the files are an export, whatever was selected.
	useEffect(() => {
		if (importing || landed) setSource("import");
	}, [importing, landed]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per outcome
	useEffect(() => {
		// Files dropped while another source was open: its import box comes up first.
		if (!landed || (!arrived && !isImport)) return;
		markSeen();
		if (arrived) {
			// How a later file went is in a status region of its own.
			if (landed !== result) return;
			const spotify = !!landed.result?.format.startsWith("Spotify");
			announce(
				landed.tone === "error"
					? landed.text
					: [
							spotify ? t("Your Spotify export is in.") : t("Your plays are in."),
							landed.text,
							privateText(landed, getSetting("countPrivate")),
						]
							.filter(Boolean)
							.join(" "),
			);
			return;
		}
		outcomeRef.current?.scrollIntoView({ block: "nearest" });
		// The button was off while the import ran and lost the focus.
		if (document.activeElement === document.body) chooseRef.current?.focus({ preventScroll: true });
	}, [landed, isImport]);
	// Opening another page is going on, too.
	const [openedOn, setOpenedOn] = useState(visit);
	if (openedOn !== visit) {
		setOpenedOn(visit);
		if (arrived) setReleased(result);
		if (page === "datatrail" && state === "idle" && !importing && !name) setSource("import");
	}
	useEffect(() => {
		holdDrops(state !== "idle");
		return () => holdDrops(false);
	}, [state]);

	/** The screen is still open. The check goes on without it. */
	const isOpen = () => subs.size > 0;

	/** Success: hold the screen long enough for the trail to run home, then show the stats. */
	const finish = (id: ProviderId, text: string) => {
		setProvider(id);
		if (!isOpen()) {
			account = EMPTY;
			return announce(text);
		}
		setAccount({ state: "done", doneText: text });
		onBusy(true);
		// Long enough to see the ring light up, short enough not to feel like waiting.
		setTimeout(() => onBusy(false), 1100);
	};

	// The fields are disabled while a name is checked, and a disabled field takes no focus.
	useEffect(() => {
		if (state !== "idle" || !focusNext.current) return;
		(focusNext.current === "key" ? keyRef : nameRef).current?.focus();
		focusNext.current = null;
	}, [state]);

	const chooseSource = (v: SourceKey) => {
		setSource(v);
		setAccount({ source: v, errors: {} });
		setLinkNote("");
		setHidden(outcome);
	};

	/** A profile link says which source it is: pick that one and keep only the name. */
	const takeLink = (text: string): boolean => {
		const link = parseProfileLink(text);
		if (!link || link.source === source) return false;
		chooseSource(link.source);
		setAccount({ name: link.name });
		const label = SOURCES.find((s) => s.value === link.source)?.label ?? "";
		setLinkNote(t("That link is from {source}, so {source} is selected now.", { source: label }));
		return true;
	};

	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		// Typed letter by letter, the link of another source is only complete now.
		if (takeLink(name)) return;
		const next: { name?: string; key?: string } = {};
		const label = info.label;
		if (!name.trim()) next.name = t("Enter your {source} username.", { source: label });
		if (source === "lastfm" && !key.trim()) next.key = t("Enter your Last.fm API key.");
		setAccount({ source, errors: next });
		if (next.name) return nameRef.current?.focus();
		if (next.key) return keyRef.current?.focus();
		setLinkNote("");
		setAccount({ state: "busy" });
		try {
			if (source === "listenbrainz") {
				const who = await connectListenBrainz(name);
				finish("listenbrainz", t("Connected as {name}.", { name: who }));
			} else if (source === "statsfm") {
				const who = await connectStatsFm(name);
				finish("statsfm", t("Connected as {name}.", { name: who }));
			} else {
				const who = await connectLastFm(name, key);
				finish("lastfm", t("Connected as {name}.", { name: who }));
			}
		} catch (err) {
			const text = connectErrorText(err, label);
			// Put the message on the field it's about.
			const field = source === "lastfm" && /key/i.test(text) ? "key" : "name";
			focusNext.current = field;
			setAccount({ state: "idle", errors: { [field]: text } });
			if (!isOpen()) announce(text);
		}
	};

	const importFile = (files: FileList | null | undefined) => {
		if (state === "idle") void startImport(files);
		if (fileRef.current) fileRef.current.value = "";
	};

	// One thing at a time: an account being checked, an import, or the moment after either.
	const locked = state !== "idle" || importing || arrived;
	const said = state === "done" ? doneText : linkNote;

	return (
		<div className="connect">
			<div className="connect-art">
				<Trail
					lit={lit}
					busy={state === "busy"}
					done={state === "done" || (arrived && !importing)}
					target={over && !importing}
					share={importing ? (progress?.share ?? 0) : null}
				/>
			</div>
			<div className="connect-head">
				<Lockup size={28} />
				<h1 tabIndex={-1}>
					{!arrived
						? t("Bring your listening.")
						: result.tone === "ok"
							? t("Your listening is here.")
							: t("Part of your listening is here.")}
				</h1>
			</div>
			{arrived && (
				<div className="connect-form">
					<Landed
						key={result.id}
						outcome={result}
						later={landed !== result ? landed : null}
						onGo={() => {
							setReleased(result);
							requestAnimationFrame(() => focusHeading());
						}}
					/>
				</div>
			)}
			<div className="connect-form" hidden={arrived}>
				{!!countError && (hadPlays || storageProblem(countError) === "blocked") && (
					<StorageProblemNote error={countError} />
				)}
				{(FEEDS.has(page) || page === "datatrail") && (
					<p className="connect-page">
						{page === "datatrail"
							? t("The data trail is made from your Spotify export.")
							: t("“{page}” fills up here once a source is connected.", { page: PAGES[page].label })}
					</p>
				)}
				<p className="muted">
					{t("Pick where your plays are. Soundtrail only reads them and keeps them in your browser.")}
				</p>
				{/* Locked while connecting, so an answer always lands on the source it is about. */}
				<fieldset className="connect-lock" disabled={locked}>
					<Choice
						variant="chips"
						legend={t("Where are your plays?")}
						value={source}
						onChange={chooseSource}
						options={SOURCES.map((s) => ({ value: s.value, label: s.label }))}
						className="connect-sources"
					/>
				</fieldset>
				<p className="connect-what">{info.what}</p>

				{isImport ? (
					<div className="drop-zone">
						<input
							ref={fileRef}
							type="file"
							accept=".json,.csv,.zip"
							className="sr-only"
							tabIndex={-1}
							aria-hidden="true"
							multiple
							onChange={(e) => importFile(e.target.files)}
						/>
						<button
							ref={chooseRef}
							type="button"
							className="btn"
							disabled={locked}
							onClick={() => fileRef.current?.click()}
						>
							{importing ? <Busy text={t("Importing")} /> : t("Choose a zip, JSON or CSV file")}
						</button>
						{canDrop() && <span className="muted">{t("or drop it anywhere on this page")}</span>}
						{!arrived && <ImportProgressBar />}
						<div ref={outcomeRef} className={`connect-outcome${landed ? "" : " is-empty"}`}>
							<p className={landed ? `note${toneClass(landed)}` : "sr-only"} role="status">
								{!arrived && landed?.text}
							</p>
						</div>
						{landed && !arrived && <ImportReport outcome={landed} />}
						<ol className="steps">
							<li>
								{t("On Spotify's privacy page, tick")} <strong>{t("Extended streaming history")}</strong>.{" "}
								{t('"Account data" only covers the last year.')}
							</li>
							<li>{t("Confirm the email Spotify sends. The download link can take up to 30 days, often a few.")}</li>
							<li>
								{canDrop()
									? t("Drop the zip here as it is. No need to unpack it.")
									: t("Pick the zip as it is. No need to unpack it.")}
							</li>
						</ol>
						<a
							className="text-link"
							href="https://www.spotify.com/account/privacy/"
							target="_blank"
							rel="noreferrer noopener"
						>
							{t("Request your export from Spotify")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
							<Icon name="external" size={14} />
						</a>
					</div>
				) : (
					<form className="connect-fields" onSubmit={connect} noValidate>
						<Field
							label={t("{source} username", { source: info.label })}
							hint={
								source === "listenbrainz"
									? t("As in listenbrainz.org/user/your-name")
									: source === "statsfm"
										? t("For example your-name, or a link like stats.fm/your-name")
										: t("As in last.fm/user/your-name")
							}
							error={errors.name}
							inputRef={nameRef}
							autoComplete="username"
							value={name}
							disabled={locked}
							onChange={(e) => {
								const text = e.target.value;
								// More than one letter at once is a paste. Not while typing: "stats.fm/a" is a link already.
								if (text.length > name.length + 1 && takeLink(text)) return;
								setAccount({ name: text, errors: { ...errors, name: undefined } });
								setLinkNote("");
							}}
						/>
						{source === "lastfm" && (
							<Field
								label={t("API key")}
								hint={t("32 characters, from last.fm/api")}
								error={errors.key}
								inputRef={keyRef}
								type="password"
								autoComplete="off"
								value={key}
								disabled={locked}
								onChange={(e) => {
									setAccount({ key: e.target.value, errors: { ...errors, key: undefined } });
								}}
							/>
						)}
						<button type="submit" className="btn" disabled={locked}>
							{state === "busy" ? (
								<Busy text={t("Connecting")} />
							) : state === "done" ? (
								t("Connected")
							) : (
								t("Connect {source}", { source: info.label })
							)}
						</button>
					</form>
				)}
				{!isImport && (
					<p className={said ? `note${state === "done" ? " is-ok" : ""}` : "sr-only"} role="status">
						{said}
					</p>
				)}
				{source === "listenbrainz" && (
					<p className="muted small">
						{t("New to ListenBrainz?")}{" "}
						<a
							className="credit"
							href="https://listenbrainz.org/settings/music-services/details/"
							target="_blank"
							rel="noreferrer noopener"
						>
							{t("Create a free account and connect Spotify")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
						</a>
						{t(". It starts recording right away.")}{" "}
						<a className="credit" href="https://listenbrainz.org/add-data/" target="_blank" rel="noreferrer noopener">
							{t("Bring in older Spotify or Last.fm history")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
						</a>
						{t(". New stats can take a day to appear.")}
					</p>
				)}
				{source === "lastfm" && (
					<p className="muted small">
						<a
							className="credit"
							href="https://www.last.fm/api/account/create"
							target="_blank"
							rel="noreferrer noopener"
						>
							{t("Get your API key at last.fm/api")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
						</a>
						{". "}
						{t("No Last.fm Pro? Import your scrobbles into ListenBrainz for free, then connect ListenBrainz here.")}{" "}
						<a className="credit" href="https://listenbrainz.org/add-data/" target="_blank" rel="noreferrer noopener">
							{t("How to import")}
							<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
						</a>
					</p>
				)}
				<p className="connect-demo">
					<button type="button" className="btn-outline" disabled={locked} onClick={() => setProvider("demo")}>
						{FEEDS.has(page) || page === "datatrail"
							? t("See “{page}” with sample data", { page: PAGES[page].label })
							: t("Look around with sample data")}
					</button>
					<span className="muted small">{t("See every page before you connect anything.")}</span>
				</p>
				<ul className="connect-promises">
					<li>
						<Icon name="check" size={16} />
						{t("Free, and no Spotify login")}
					</li>
					<li>
						<Icon name="check" size={16} />
						{t("No account here, nothing on a server")}
					</li>
					<li>
						<Icon name="check" size={16} />
						{t("Four sources, one place")}
					</li>
				</ul>
				<p className="muted small connect-note">
					{t(
						"For covers and artist photos, Soundtrail sends song, album and artist names to MusicBrainz and song ids to Spotify, then loads the pictures from the Cover Art Archive and Wikimedia. You can turn that off in Settings.",
					)}
				</p>
				{/* The credit to Listening Stats stands in the footer below, once. */}
			</div>
		</div>
	);
}
