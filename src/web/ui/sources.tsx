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
import { buildCsvExport, buildJsonExport, saveFile } from "../../shared/io/export";
import { importFile } from "../../shared/io/import";
import { HttpError } from "../../shared/net/http";
import { connectLastFm, connectListenBrainz, connectStatsFm, disconnect } from "../../shared/providers/connections";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../shared/providers/listenbrainz/client";
import { isConnected } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { ProviderId } from "../../shared/settings/registry";
import { clearPlayEvents, countPlayEvents } from "../../shared/storage/play-events";
import { wipeEverything } from "../../shared/storage/wipe";
import { Busy, Choice, num, Progress, SrOnly } from "./components";
import { errorText, refreshAll } from "./data";
import { setMotionPref, useMotionPref } from "./fx";

/** Same height whether it's the button or the badge, so the card head never jumps. */
function UseButton({ id }: { id: ProviderId }) {
	const { providerId, setProvider } = useApp();
	if (providerId === id) return <span className="badge">Active</span>;
	return (
		<button type="button" className="btn-outline is-small" onClick={() => setProvider(id)}>
			Use this source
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
				Cancel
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
					<SrOnly>Error: </SrOnly>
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
		if (!name.trim()) return fail("Enter your ListenBrainz username.");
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
					Free and open. Reads your public ListenBrainz profile; only your username is sent.{" "}
					<a href="https://listenbrainz.org/settings/music-services/details/" target="_blank" rel="noreferrer noopener">
						Connect Spotify to ListenBrainz
						<SrOnly> (opens in a new tab)</SrOnly>
					</a>{" "}
					and it records every play from then on.
				</>
			}
			head={cfg && <UseButton id="listenbrainz" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						Connected as <strong>@{cfg.username}</strong>
					</span>
					<ConfirmButton
						label="Disconnect"
						confirm="Disconnect ListenBrainz?"
						onConfirm={() => disconnect("listenbrainz")}
					/>
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label="ListenBrainz username"
						hint="As in listenbrainz.org/user/your-name"
						error={error}
						inputRef={field}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text="Checking" /> : "Connect"}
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
		if (!name.trim()) return fail("Enter your stats.fm username.");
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
					? "There's no public stats.fm profile with that name. Check the spelling."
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
			description="Reads your public stats.fm profile. Only your username is sent. Plus accounts also get play counts per track and ranking by time."
			head={cfg && <UseButton id="statsfm" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						Connected as <strong>@{cfg.username}</strong>
						<span className="muted"> · {cfg.isPlus ? "Plus" : "Free"}</span>
					</span>
					<ConfirmButton label="Disconnect" confirm="Disconnect stats.fm?" onConfirm={() => disconnect("statsfm")} />
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label="stats.fm username"
						hint="For example your-name, or a link like stats.fm/your-name"
						error={error}
						inputRef={field}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text="Checking" /> : "Connect"}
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
		if (!name.trim()) next.name = "Enter your Last.fm username.";
		if (!key.trim()) next.key = "Enter your Last.fm API key.";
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
					Needs your username and your own API key from{" "}
					<a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer noopener">
						last.fm/api
						<SrOnly> (opens in a new tab)</SrOnly>
					</a>
					. Last.fm doesn't record listening time, so lists rank by plays.
				</>
			}
			head={cfg && <UseButton id="lastfm" />}
		>
			{cfg ? (
				<div className="source-row">
					<span>
						Connected as <strong>@{cfg.username}</strong>
					</span>
					<ConfirmButton label="Disconnect" confirm="Disconnect Last.fm?" onConfirm={() => disconnect("lastfm")} />
				</div>
			) : (
				<form className="source-form" onSubmit={connect} noValidate>
					<Field
						label="Last.fm username"
						hint="As in last.fm/user/your-name"
						error={errors.name}
						inputRef={nameRef}
						autoComplete="username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<Field
						label="API key"
						hint="32 letters and numbers"
						error={errors.key}
						inputRef={keyRef}
						type="password"
						autoComplete="off"
						value={key}
						onChange={(e) => setKey(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy}>
						{busy ? <Busy text="Checking" /> : "Connect"}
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
	const { setProvider, providerId } = useApp();
	const [genres] = useSetting("genresViaStatsFm");
	const pick = async (file: File | undefined): Promise<boolean> => {
		if (!file) return false;
		setBusy(true);
		setMsg(null);
		try {
			const r = await importFile(file);
			if (r.imported === 0 && r.duplicates === 0) {
				setMsg({ ok: false, text: `No plays found in ${file.name}. Pick the zip from Spotify or a backup file.` });
				return false;
			}
			const parts = [`Added ${num(r.imported)} plays`];
			if (r.duplicates) parts.push(`${num(r.duplicates)} were already there`);
			if (r.errors) parts.push(`${num(r.errors)} couldn't be read`);
			setMsg({ ok: true, text: `${parts.join(". ")}.` });
			if (
				r.imported > 0 &&
				(providerId === "demo" || (providerId !== "local" && !readStatsFmConfig() && !readLastFmConfig()))
			)
				setProvider("local");
			refreshAll();
			onChange?.();
			if (genres || isConnected("statsfm")) void enrichArtists().then(refreshAll, () => {});
			return true;
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
			return false;
		} finally {
			setBusy(false);
		}
	};
	return { busy, msg, pick };
}

/** Import: a button plus a visible drop zone (GOV.UK file upload); the label names every accepted type. */
function ImportCard({ count, onChange, focus }: { count: number | null; onChange: () => void; focus?: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const { busy, msg, pick: pickFile } = useImport(onChange);
	const pick = async (file: File | undefined) => {
		await pickFile(file);
		if (input.current) input.current.value = "";
	};
	return (
		<Card
			title="Spotify export"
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
					void pick(e.dataTransfer.files[0]);
				},
			}}
		>
			<ol className="steps">
				<li>
					Request your <strong>Extended streaming history</strong> on{" "}
					<a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer noopener">
						Spotify's privacy page
						<SrOnly> (opens in a new tab)</SrOnly>
					</a>
					.
				</li>
				<li>Wait for Spotify's email. It can take a few days.</li>
				<li>Import the zip here. A backup from the Listening Stats desktop app works too.</li>
			</ol>
			<div className="drop-zone">
				<input
					ref={input}
					type="file"
					accept=".json,.csv,.zip"
					className="sr-only"
					tabIndex={-1}
					aria-hidden="true"
					onChange={(e) => void pick(e.target.files?.[0])}
				/>
				<button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? <Busy text="Importing" /> : "Choose a zip, JSON or CSV file"}
				</button>
				<span className="muted">or drop it here</span>
			</div>
			{busy && <Progress label="Reading your file. Big exports can take a minute." />}
			<p className="muted small">
				{count === null ? "Counting…" : count ? `${num(count)} plays in this browser.` : "Nothing imported yet."}
			</p>
			<p className={msg ? `note ${msg.ok ? "is-ok" : "is-error"}` : "sr-only"} role="status">
				{msg?.text}
			</p>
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
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const forced = isConnected("statsfm");
	const [motion, systemReduced] = useMotionPref();
	return (
		<Card title="Options">
			<SwitchRow
				label="Animations"
				hint={
					systemReduced
						? "Off, because your system asks for reduced motion."
						: "Charts and numbers move in once. Off shows everything right away."
				}
				checked={motion && !systemReduced}
				disabled={systemReduced}
				onChange={setMotionPref}
			/>
			<SwitchRow
				label="Look up genres for your Spotify export"
				hint={
					forced
						? "On, because stats.fm is connected."
						: "Sends artist names, never your account, to stats.fm's public search."
				}
				checked={genres || forced}
				disabled={forced}
				onChange={(v) => {
					setGenres(v);
					if (v) void enrichArtists().then(refreshAll, () => {});
				}}
			/>
			<SwitchRow
				label="24-hour clock"
				hint={h24 ? "Hours read 18:00." : "Hours read 6 pm."}
				checked={h24}
				onChange={setH24}
			/>
			<div className="option">
				<Choice
					variant="segmented"
					legend="Week starts on"
					className="is-row"
					value={weekStart}
					onChange={setWeekStart}
					options={[
						{ value: "monday", label: "Monday" },
						{ value: "sunday", label: "Sunday" },
					]}
				/>
			</div>
		</Card>
	);
}

function DataCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const [msg, setMsg] = useState<string>();
	const date = new Date().toISOString().slice(0, 10);
	return (
		<Card title="Your data" description="Everything is stored in this browser only.">
			<div className="source-row">
				<span className="muted">Download your imported plays.</span>
				<span className="button-row">
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () =>
							saveFile(JSON.stringify(await buildJsonExport()), `soundtrail-backup-${date}.json`, "application/json")
						}
					>
						Backup (JSON)
					</button>
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () => saveFile(await buildCsvExport(), `soundtrail-plays-${date}.csv`, "text/csv")}
					>
						Spreadsheet (CSV)
					</button>
				</span>
			</div>
			<div className="danger-zone">
				<div className="source-row">
					<span>
						Delete Spotify export
						<span className="muted small block">Removes imported plays. Connected accounts stay.</span>
					</span>
					<ConfirmButton
						label="Delete"
						confirm="Delete all imported plays from this browser?"
						disabled={!count}
						onConfirm={async () => {
							await clearPlayEvents();
							refreshAll();
							onChange();
							setMsg("Imported plays deleted.");
						}}
					/>
				</div>
				<div className="source-row">
					<span>
						Reset Soundtrail
						<span className="muted small block">Removes plays, connected accounts and settings from this browser.</span>
					</span>
					<ConfirmButton
						label="Reset"
						confirm="Delete all plays, accounts and settings in this browser?"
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

export function usePlayCount(): [number | null, () => void] {
	const [count, setCount] = useState<number | null>(null);
	const [tick, setTick] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tick re-runs the count
	useEffect(() => {
		void countPlayEvents().then(setCount, () => setCount(0));
	}, [tick]);
	const recount = useCallback(() => setTick((n) => n + 1), []);
	return [count, recount];
}

export function SourcesView({ focus }: { focus?: string }) {
	const [count, recount] = usePlayCount();
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						Where your stats come from
						<SrOnly>: </SrOnly>
					</span>
					Sources
				</h1>
			</header>
			<div className="content sources">
				<ListenBrainzCard focus={focus === "listenbrainz"} />
				<StatsFmCard focus={focus === "statsfm"} />
				<LastFmCard focus={focus === "lastfm"} />
				<ImportCard count={count} onChange={recount} focus={focus === "import"} />
				<Options />
				<DataCard count={count} onChange={recount} />
			</div>
		</>
	);
}
