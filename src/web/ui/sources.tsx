/**
 * Sources page: connect, import, options, your data.
 * Form rules (GOV.UK, NN/g): visible labels above fields, hints on their own
 * line under the label, no placeholders, buttons never disabled just
 * because a field is empty; errors are checked on submit and shown on the
 * field (label, hint, error, input), and focus moves to that field.
 * Destructive actions sit apart from safe ones and ask in place.
 */
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { enrichArtists } from "../../shared/enrichment/artists";
import { LANG, t, tn } from "../../shared/i18n/i18n";
import { buildCsvExport, buildJsonExport, saveFile } from "../../shared/io/export";
import { importFiles, playThreshold } from "../../shared/io/import";
import { HttpError } from "../../shared/net/http";
import {
	connectLastFm,
	connectListenBrainz,
	connectStatsFm,
	disconnect,
	fallbackSource,
} from "../../shared/providers/connections";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../shared/providers/listenbrainz/client";
import { isConnected } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { ProviderId } from "../../shared/settings/registry";
import { clearDataTrail } from "../../shared/storage/data-trail";
import { clearPlayEvents, countPlaysAndSkips } from "../../shared/storage/play-events";
import { wipeEverything } from "../../shared/storage/wipe";
import { Busy, Choice, Icon, num, Progress, SrOnly } from "./components";
import { errorText, refreshAll } from "./data";
import { Roll, setMotionPref, useLite, useMotionPref } from "./fx";
import { canPlaySound, setSoundPref, useSoundPref } from "./sound";

/** Same height whether it's the button or the badge, so the card head never jumps. */
function UseButton({ id }: { id: ProviderId }) {
	const { providerId, setProvider } = useApp();
	if (providerId === id) return <span className="badge">{t("Active")}</span>;
	return (
		<button type="button" className="btn-outline is-small" onClick={() => setProvider(id)}>
			{t("Use this source")}
		</button>
	);
}

/** A new connection becomes active unless the user already chose another account. Sample data always gives way. */
function useAdopt() {
	const { providerId, setProvider } = useApp();
	return (id: ProviderId) => {
		if (providerId === "local" || providerId === "demo") setProvider(id);
	};
}

/**
 * Two-step destructive action: the button turns into "Question? [Action]
 * [Cancel]" in place. Focus goes to Cancel (the safe choice), Escape
 * cancels, and focus returns to the button that started it.
 */
function ConfirmButton({
	label,
	confirm,
	onConfirm,
	disabled,
}: {
	label: string;
	confirm: string;
	onConfirm: () => void | Promise<void>;
	disabled?: boolean;
}) {
	const [asking, setAsking] = useState(false);
	const start = useRef<HTMLButtonElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const returnFocus = useRef(false);
	useEffect(() => {
		if (asking) cancel.current?.focus();
		else if (returnFocus.current) {
			returnFocus.current = false;
			start.current?.focus();
		}
	}, [asking]);
	const stop = () => {
		returnFocus.current = true;
		setAsking(false);
	};
	if (!asking)
		return (
			<button
				ref={start}
				type="button"
				className="btn-outline is-small is-danger"
				disabled={disabled}
				onClick={() => setAsking(true)}
			>
				{label}
			</button>
		);
	return (
		<fieldset
			className="confirm"
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					stop();
				}
			}}
		>
			<legend className="confirm-q">{confirm}</legend>
			<button
				type="button"
				className="btn-danger is-small"
				onClick={async () => {
					setAsking(false);
					await onConfirm();
				}}
			>
				{label}
			</button>
			<button ref={cancel} type="button" className="btn-outline is-small" onClick={stop}>
				{t("Cancel")}
			</button>
		</fieldset>
	);
}

function Card({
	title,
	description,
	head,
	children,
	focus,
	className,
	dropProps,
}: {
	title: string;
	description?: ReactNode;
	head?: ReactNode;
	children: ReactNode;
	focus?: boolean;
	className?: string;
	dropProps?: React.HTMLAttributes<HTMLElement>;
}) {
	const ref = useRef<HTMLElement>(null);
	const id = useId();
	// Arriving from a welcome card: bring that card into view and put the cursor in its first field.
	useEffect(() => {
		if (!focus || !ref.current) return;
		ref.current.scrollIntoView({ block: "start" });
		ref.current.querySelector<HTMLElement>("input:not([type=file]), button")?.focus({ preventScroll: true });
	}, [focus]);
	return (
		<section className={`source-card${className ? ` ${className}` : ""}`} ref={ref} aria-labelledby={id} {...dropProps}>
			<div className="source-head">
				<div>
					<h2 id={id}>{title}</h2>
					{description && <p className="muted">{description}</p>}
				</div>
				{head}
			</div>
			{children}
		</section>
	);
}

/** Label, then hint, then error, then the input (GOV.UK order), wired with aria-describedby. */
export function Field({
	label,
	hint,
	error,
	inputRef,
	...input
}: {
	label: string;
	hint?: string;
	error?: string;
	inputRef?: React.Ref<HTMLInputElement>;
} & React.InputHTMLAttributes<HTMLInputElement>) {
	const id = useId();
	const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
	return (
		<div className={`field${error ? " has-error" : ""}`}>
			<label htmlFor={id}>{label}</label>
			{hint && (
				<span id={`${id}-hint`} className="field-hint">
					{hint}
				</span>
			)}
			{error && (
				<span id={`${id}-err`} className="field-error">
					<SrOnly>{t("Error: ")}</SrOnly>
					{error}
				</span>
			)}
			<input
				ref={inputRef}
				id={id}
				aria-invalid={error ? true : undefined}
				aria-describedby={describedBy}
				spellCheck={false}
				autoCapitalize="off"
				{...input}
			/>
		</div>
	);
}

function ListenBrainzCard({ focus }: { focus?: boolean }) {
	const cfg = readListenBrainzConfig();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const field = useRef<HTMLInputElement>(null);
	const adopt = useAdopt();
	const fail = (text: string) => {
		setError(text);
		field.current?.focus();
	};
	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!name.trim()) return fail(t("Enter your {source} username.", { source: "ListenBrainz" }));
		setBusy(true);
		setError(undefined);
		try {
			await connectListenBrainz(name);
			adopt("listenbrainz");
			setName("");
		} catch (err) {
			fail(errorText(err));
		} finally {
			setBusy(false);
		}
	};
	return (
		<Card
			title="ListenBrainz"
			focus={focus}
			description={
				<>
					{t("Free and open. Reads your public ListenBrainz profile; only your username is sent.")}{" "}
					<a href="https://listenbrainz.org/settings/music-services/details/" target="_blank" rel="noreferrer noopener">
						{t("Connect Spotify to ListenBrainz")}
						<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
					</a>{" "}
					{t("and it records every play from then on.")}
				</>
			}
			head={cfg && <UseButton id="listenbrainz" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						{t("Connected as")} <strong>@{cfg.username}</strong>
					</span>
					<ConfirmButton
						label={t("Disconnect")}
						confirm={t("Disconnect {source}?", { source: "ListenBrainz" })}
						onConfirm={() => disconnect("listenbrainz")}
					/>
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label={t("{source} username", { source: "ListenBrainz" })}
						name="listenbrainz-username"
						hint={t("As in listenbrainz.org/user/your-name")}
						error={error}
						inputRef={field}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text={t("Checking")} /> : t("Connect")}
					</button>
				</form>
			)}
		</Card>
	);
}

function StatsFmCard({ focus }: { focus?: boolean }) {
	const cfg = readStatsFmConfig();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const field = useRef<HTMLInputElement>(null);
	const adopt = useAdopt();
	const fail = (text: string) => {
		setError(text);
		field.current?.focus();
	};
	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!name.trim()) return fail(t("Enter your {source} username.", { source: "stats.fm" }));
		setBusy(true);
		setError(undefined);
		try {
			await connectStatsFm(name);
			adopt("statsfm");
			setName("");
		} catch (err) {
			// Say what went wrong in this form's words, not the server's.
			fail(
				err instanceof HttpError && err.kind === "not-found"
					? t("There's no public {source} profile with that name. Check the spelling.", { source: "stats.fm" })
					: errorText(err),
			);
		} finally {
			setBusy(false);
		}
	};
	return (
		<Card
			title="stats.fm"
			focus={focus}
			description={t(
				"Reads your public stats.fm profile. Only your username is sent. Plus accounts also get play counts per track and ranking by time.",
			)}
			head={cfg && <UseButton id="statsfm" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						{t("Connected as")} <strong>@{cfg.username}</strong>
						<span className="muted"> · {cfg.isPlus ? "Plus" : t("Free")}</span>
					</span>
					<ConfirmButton
						label={t("Disconnect")}
						confirm={t("Disconnect {source}?", { source: "stats.fm" })}
						onConfirm={() => disconnect("statsfm")}
					/>
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label={t("{source} username", { source: "stats.fm" })}
						name="statsfm-username"
						hint={t("For example your-name, or a link like stats.fm/your-name")}
						error={error}
						inputRef={field}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text={t("Checking")} /> : t("Connect")}
					</button>
				</form>
			)}
		</Card>
	);
}

function LastFmCard({ focus }: { focus?: boolean }) {
	const cfg = readLastFmConfig();
	const [name, setName] = useState("");
	const [key, setKey] = useState("");
	const [busy, setBusy] = useState(false);
	const [errors, setErrors] = useState<{ name?: string; key?: string }>({});
	const nameRef = useRef<HTMLInputElement>(null);
	const keyRef = useRef<HTMLInputElement>(null);
	const adopt = useAdopt();
	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		const next: { name?: string; key?: string } = {};
		if (!name.trim()) next.name = t("Enter your {source} username.", { source: "Last.fm" });
		if (!key.trim()) next.key = t("Enter your Last.fm API key.");
		setErrors(next);
		if (next.name) return nameRef.current?.focus();
		if (next.key) return keyRef.current?.focus();
		setBusy(true);
		try {
			await connectLastFm(name, key);
			adopt("lastfm");
			setName("");
			setKey("");
		} catch (err) {
			const text = errorText(err);
			// Put the message on the field it's about.
			if (/key/i.test(text)) {
				setErrors({ key: text });
				keyRef.current?.focus();
			} else {
				setErrors({ name: text });
				nameRef.current?.focus();
			}
		} finally {
			setBusy(false);
		}
	};
	return (
		<Card
			title="Last.fm"
			focus={focus}
			description={
				<>
					{t("Needs your username and your own API key from")}{" "}
					<a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer noopener">
						last.fm/api
						<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
					</a>
					{t(". Last.fm doesn't record listening time, so lists rank by plays.")}{" "}
					{t("Last.fm now only issues API keys to Last.fm Pro accounts.")}
				</>
			}
			head={cfg && <UseButton id="lastfm" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						{t("Connected as")} <strong>@{cfg.username}</strong>
					</span>
					<ConfirmButton
						label={t("Disconnect")}
						confirm={t("Disconnect {source}?", { source: "Last.fm" })}
						onConfirm={() => disconnect("lastfm")}
					/>
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label={t("{source} username", { source: "Last.fm" })}
						name="lastfm-username"
						hint={t("As in last.fm/user/your-name")}
						error={errors.name}
						inputRef={nameRef}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<Field
						label={t("API key")}
						hint={t("32 characters, from last.fm/api")}
						error={errors.key}
						inputRef={keyRef}
						type="password"
						autoComplete="off"
						value={key}
						onChange={(e) => setKey(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text={t("Checking")} /> : t("Connect")}
					</button>
				</form>
			)}
		</Card>
	);
}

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
function ImportCard({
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
 * On/off settings that apply immediately are switches (NN/g, Material 3).
 * The whole row is the label, so clicking the text toggles it too; the
 * explanation is linked as its description.
 */
function SwitchRow({
	label,
	hint,
	checked,
	onChange,
	disabled,
}: {
	label: string;
	hint: string;
	checked: boolean;
	onChange: (v: boolean) => void;
	disabled?: boolean;
}) {
	const id = useId();
	return (
		<label className={`option${disabled ? " is-off" : ""}`}>
			<span>
				{label}
				<span id={`${id}-hint`} className="muted small block">
					{hint}
				</span>
			</span>
			<input
				type="checkbox"
				role="switch"
				aria-checked={checked}
				className="switch"
				checked={checked}
				disabled={disabled}
				aria-describedby={`${id}-hint`}
				onChange={(e) => onChange(e.target.checked)}
			/>
		</label>
	);
}

function Options() {
	const [genres, setGenres] = useSetting("genresViaStatsFm");
	const [covers, setCovers] = useSetting("coverLookup");
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const [language, setLanguage] = useSetting("language");
	const forced = isConnected("statsfm");
	const [motion, systemReduced] = useMotionPref();
	const lite = useLite();
	const sound = useSoundPref();
	return (
		<Card title={t("Options")}>
			<SwitchRow
				label={t("Animations")}
				hint={
					systemReduced
						? t("Off, because your system asks for reduced motion.")
						: lite && motion
							? t("On, in a lighter version because this device is busy: no physics, no page crossfade.")
							: t(
									"Charts and numbers move in once, and phones tick softly when you change page. Off shows everything right away.",
								)
				}
				checked={motion && !systemReduced}
				disabled={systemReduced}
				onChange={setMotionPref}
			/>
			{canPlaySound && (
				<SwitchRow
					label={t("Sound")}
					hint={t("Bars play a soft plucked note when you point at them. Taller bars sound higher.")}
					checked={sound}
					onChange={setSoundPref}
				/>
			)}
			<SwitchRow
				label={t("Look up genres for your Spotify export")}
				hint={
					forced
						? t("On, because stats.fm is connected.")
						: t("Sends artist names, never your account, to stats.fm's public search.")
				}
				checked={genres || forced}
				disabled={forced}
				onChange={(v) => {
					setGenres(v);
					if (v) void enrichArtists().then(refreshAll, () => {});
				}}
			/>
			<SwitchRow
				label={t("Load covers and artist photos")}
				hint={t(
					"For sources without pictures. Sends song, album and artist names, never your account, to MusicBrainz and Wikimedia, and song ids to Spotify.",
				)}
				checked={covers}
				onChange={(v) => {
					setCovers(v);
					if (v) refreshAll();
				}}
			/>
			<SwitchRow
				label={t("24-hour clock")}
				hint={
					LANG === "de"
						? t("German always uses the 24-hour clock.")
						: h24
							? t("Hours read 18:00.")
							: t("Hours read 6 pm.")
				}
				checked={h24 || LANG === "de"}
				disabled={LANG === "de"}
				onChange={setH24}
			/>
			<div className="option">
				<Choice
					variant="segmented"
					legend={t("Language")}
					className="is-row"
					value={language}
					onChange={(v) => {
						setLanguage(v);
						// Every text is picked once at start, so a reload shows the new language everywhere at once.
						location.reload();
					}}
					options={[
						{ value: "auto", label: t("Automatic") },
						{ value: "en", label: "English" },
						{ value: "de", label: "Deutsch" },
					]}
				/>
			</div>
			<div className="option">
				<Choice
					variant="segmented"
					legend={t("Week starts on")}
					className="is-row"
					value={weekStart}
					onChange={setWeekStart}
					options={[
						{ value: "monday", label: t("Monday") },
						{ value: "sunday", label: t("Sunday") },
					]}
				/>
			</div>
		</Card>
	);
}

function DataCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const [msg, setMsg] = useState<string>();
	const { providerId, setProvider } = useApp();
	const date = new Date().toISOString().slice(0, 10);
	return (
		<Card title={t("Your data")} description={t("Everything is stored in this browser only.")}>
			<div className="source-row">
				<span className="muted">{t("Download your imported plays.")}</span>
				<span className="button-row">
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () =>
							saveFile(JSON.stringify(await buildJsonExport()), `soundtrail-backup-${date}.json`, "application/json")
						}
					>
						{t("Backup (JSON)")}
					</button>
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () => saveFile(await buildCsvExport(), `soundtrail-plays-${date}.csv`, "text/csv")}
					>
						{t("Spreadsheet (CSV)")}
					</button>
				</span>
			</div>
			<div className="danger-zone">
				<div className="source-row">
					<span>
						{t("Delete Spotify export")}
						<span className="muted small block">
							{t("Removes imported plays and the data trail. Connected accounts stay.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Delete")}
						confirm={t("Delete all imported plays from this browser?")}
						disabled={!count}
						onConfirm={async () => {
							await clearPlayEvents();
							await clearDataTrail();
							// The export was the active source: show a connected account instead of nothing.
							if (providerId === "local") setProvider(fallbackSource());
							refreshAll();
							onChange();
							setMsg(t("Imported plays deleted."));
						}}
					/>
				</div>
				<div className="source-row">
					<span>
						{t("Reset Soundtrail")}
						<span className="muted small block">
							{t("Removes plays, connected accounts and settings from this browser.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Reset")}
						confirm={t("Delete all plays, accounts and settings in this browser?")}
						onConfirm={async () => {
							await wipeEverything();
							location.hash = "";
							location.reload();
						}}
					/>
				</div>
			</div>
			<p className={msg ? "note is-ok" : "sr-only"} role="status">
				{msg}
			</p>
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

export function SourcesView({ focus }: { focus?: string }) {
	const [count, recount, skips] = usePlayCount();
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{t("Where your stats come from")}
						<SrOnly>: </SrOnly>
					</span>
					{t("Sources")}
				</h1>
			</header>
			<div className="content sources">
				<ListenBrainzCard focus={focus === "listenbrainz"} />
				<StatsFmCard focus={focus === "statsfm"} />
				<LastFmCard focus={focus === "lastfm"} />
				<ImportCard count={count} skips={skips} onChange={recount} focus={focus === "import"} />
				<SampleData />
			</div>
		</>
	);
}

/** The sample data stays one click away after a real source is in; the banner it shows leads back. */
function SampleData() {
	const { providerId, setProvider } = useApp();
	if (providerId === "demo") return null;
	return (
		<p className="muted small sources-sample">
			{t("Want to look around with made-up listening again?")}{" "}
			<button type="button" className="link" onClick={() => setProvider("demo")}>
				{t("Show sample data")}
			</button>
		</p>
	);
}

export function SettingsView() {
	const [count, recount] = usePlayCount();
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{t("Options and your data")}
						<SrOnly>: </SrOnly>
					</span>
					{t("Settings")}
				</h1>
			</header>
			<div className="content sources">
				<Options />
				<DataCard count={count} onChange={recount} />
			</div>
		</>
	);
}
