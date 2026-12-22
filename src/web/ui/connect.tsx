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
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../app/state";
import { t } from "../../shared/i18n/i18n";
import {
	connectErrorText,
	connectLastFm,
	connectListenBrainz,
	connectStatsFm,
	parseProfileLink,
} from "../../shared/providers/connections";
import type { ProviderId } from "../../shared/settings/registry";
import { Busy, Choice, Lockup, Progress, SrOnly } from "./components/basics";
import { Icon } from "./components/icons";
import { ImportDone, useImport } from "./sources/import";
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

function useReducedMotion(): boolean {
	const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
	useEffect(() => {
		const mq = matchMedia("(prefers-reduced-motion: reduce)");
		const on = () => setReduced(mq.matches);
		mq.addEventListener("change", on);
		return () => mq.removeEventListener("change", on);
	}, []);
	return reduced;
}

function Trail({ lit, busy, done }: { lit: number; busy: boolean; done: boolean }) {
	const shown = busy || done ? DOTS.length : lit;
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
					className={`trail-solid is-fill${done ? " is-done" : busy ? " is-busy" : ""}`}
					style={{ "--wait": `${lead}ms` } as React.CSSProperties}
				/>
				<circle cx="15" cy="36.5" r="5" className={`trail-ring${done ? " is-done" : ""}`} />
				<circle cx="15" cy="36.5" r="1.8" className="trail-hole" />
			</g>
		</svg>
	);
}

/* ---------------- the screen ---------------- */

export function Connect({ onBusy }: { onBusy: (holding: boolean) => void }) {
	const { setProvider } = useApp();
	const reduced = useReducedMotion();
	const [source, setSource] = useState<SourceKey>("listenbrainz");
	const [name, setName] = useState("");
	const [key, setKey] = useState("");
	const [errors, setErrors] = useState<{ name?: string; key?: string }>({});
	const [state, setState] = useState<"idle" | "busy" | "done">("idle");
	const [doneText, setDoneText] = useState("");
	const nameRef = useRef<HTMLInputElement>(null);
	const keyRef = useRef<HTMLInputElement>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	// The field an error belongs to, focused once it can take the focus again.
	const focusNext = useRef<"name" | "key" | null>(null);
	// A pasted link picked another source: said once, until the next change.
	const [linkNote, setLinkNote] = useState("");
	const imp = useImport();
	// An import's outcome belongs to the import: gone once another source is picked.
	const [seenMsg, setSeenMsg] = useState<typeof imp.msg>(null);
	const impMsg = imp.msg === seenMsg ? null : imp.msg;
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

	/** Success: hold the screen long enough for the trail to run home, then show the stats. */
	const finish = (id: ProviderId, text: string, hold = 1100) => {
		setProvider(id);
		setDoneText(text);
		setState("done");
		onBusy(true);
		// Long enough to see the ring light up, short enough not to feel like waiting.
		setTimeout(() => onBusy(false), reduced ? 500 : hold);
	};

	// The fields are disabled while a name is checked, and a disabled field takes no focus.
	useEffect(() => {
		if (state !== "idle" || !focusNext.current) return;
		(focusNext.current === "key" ? keyRef : nameRef).current?.focus();
		focusNext.current = null;
	}, [state]);

	// How an import went must be on screen when it happens, on a short window too.
	const outcome = isImport && (state === "done" || impMsg !== null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: state adds the count above the message, so look again
	useEffect(() => {
		if (outcome) outcomeRef.current?.scrollIntoView({ block: "nearest" });
	}, [outcome, state]);

	const chooseSource = (v: SourceKey) => {
		setSource(v);
		setErrors({});
		setLinkNote("");
		setSeenMsg(imp.msg);
	};

	/** A profile link says which source it is: pick that one and keep only the name. */
	const takeLink = (text: string): boolean => {
		const link = parseProfileLink(text);
		if (!link || link.source === source) return false;
		chooseSource(link.source);
		setName(link.name);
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
		setErrors(next);
		if (next.name) return nameRef.current?.focus();
		if (next.key) return keyRef.current?.focus();
		setLinkNote("");
		setState("busy");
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
			setState("idle");
			const text = connectErrorText(err, label);
			// Put the message on the field it's about.
			const field = source === "lastfm" && /key/i.test(text) ? "key" : "name";
			setErrors({ [field]: text });
			focusNext.current = field;
		}
	};

	const importFile = async (files: FileList | null | undefined) => {
		if (!files?.length || state !== "idle") return;
		setState("busy");
		const added = await imp.pick(files);
		if (fileRef.current) fileRef.current.value = "";
		// New plays are counted up on screen, which needs a moment longer.
		if (added !== undefined) finish("local", t("Your Spotify export is in."), added > 0 ? 2000 : undefined);
		else setState("idle");
	};

	const tone = state === "done" || (isImport && impMsg?.ok) ? " is-ok" : isImport ? " is-error" : "";
	const said = state === "done" ? doneText : isImport ? impMsg?.text : linkNote;
	const status = (
		<p className={said ? `note${tone}` : "sr-only"} role="status">
			{said}
		</p>
	);

	return (
		<div className="connect">
			<div className="connect-art">
				<Trail lit={lit} busy={state === "busy"} done={state === "done"} />
			</div>
			<div className="connect-head">
				<Lockup size={28} />
				<h1 tabIndex={-1}>{t("Bring your listening.")}</h1>
			</div>
			<div className="connect-form">
				<p className="muted">
					{t("Pick where your plays are. Soundtrail only reads them and keeps them in your browser.")}
				</p>
				{/* Locked while connecting, so an answer always lands on the source it is about. */}
				<fieldset className="connect-lock" disabled={state !== "idle"}>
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
					<div
						className="drop-zone"
						onDragOver={(e) => e.preventDefault()}
						onDrop={(e) => {
							e.preventDefault();
							void importFile(e.dataTransfer.files);
						}}
					>
						<input
							ref={fileRef}
							type="file"
							accept=".json,.csv,.zip"
							className="sr-only"
							tabIndex={-1}
							aria-hidden="true"
							multiple
							onChange={(e) => void importFile(e.target.files)}
						/>
						<button type="button" className="btn" disabled={state !== "idle"} onClick={() => fileRef.current?.click()}>
							{state === "busy" ? <Busy text={t("Importing")} /> : t("Choose a zip, JSON or CSV file")}
						</button>
						<span className="muted">{t("or drop it here")}</span>
						{state === "busy" && <Progress label={t("Reading your file. Big exports can take a minute.")} />}
						<div ref={outcomeRef} className={`connect-outcome${outcome ? "" : " is-empty"}`}>
							{state === "done" && imp.added > 0 && <ImportDone n={imp.added} trail={false} />}
							{status}
						</div>
						<ol className="steps">
							<li>
								{t("On Spotify's privacy page, tick")} <strong>{t("Extended streaming history")}</strong>.{" "}
								{t('"Account data" only covers the last year.')}
							</li>
							<li>{t("Confirm the email Spotify sends. The download link can take up to 30 days, often a few.")}</li>
							<li>
								{/* Phones can't drag a file onto the page. */}
								{matchMedia("(pointer: coarse)").matches
									? t("Pick the zip as it is. No need to unpack it.")
									: t("Drop the zip here as it is. No need to unpack it.")}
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
							disabled={state !== "idle"}
							onChange={(e) => {
								const text = e.target.value;
								// More than one letter at once is a paste. Not while typing: "stats.fm/a" is a link already.
								if (text.length > name.length + 1 && takeLink(text)) return;
								setName(text);
								setLinkNote("");
								if (errors.name) setErrors({ ...errors, name: undefined });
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
								disabled={state !== "idle"}
								onChange={(e) => {
									setKey(e.target.value);
									if (errors.key) setErrors({ ...errors, key: undefined });
								}}
							/>
						)}
						<button type="submit" className="btn" disabled={state !== "idle"}>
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
				{!isImport && status}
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
					<button type="button" className="btn-outline" disabled={state !== "idle"} onClick={() => setProvider("demo")}>
						{t("Look around with sample data")}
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
