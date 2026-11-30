/**
 * Sources page: connect, import, options, your data. Safe actions and
 * destructive ones are kept apart; destructive ones ask inside the page.
 */
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { enrichArtists } from "../../shared/enrichment/artists";
import { buildCsvExport, buildJsonExport, saveFile } from "../../shared/io/export";
import { importFile } from "../../shared/io/import";
import { connectLastFm, connectStatsFm, disconnect } from "../../shared/providers/connections";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { isConnected } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { ProviderId } from "../../shared/settings/registry";
import { clearPlayEvents, countPlayEvents } from "../../shared/storage/play-events";
import { wipeEverything } from "../../shared/storage/wipe";
import { num } from "./components";
import { errorText, refreshAll } from "./data";

type Msg = { ok: boolean; text: string } | null;

/** Feedback sits right under the control that caused it. */
function Note({ msg }: { msg: Msg }) {
	if (!msg) return null;
	return (
		<p className={`note ${msg.ok ? "is-ok" : "is-error"}`} role={msg.ok ? "status" : "alert"}>
			{msg.text}
		</p>
	);
}

/** Same height whether it's the button or the badge, so the card head never jumps. */
function UseButton({ id }: { id: ProviderId }) {
	const { providerId, setProvider } = useApp();
	if (providerId === id) return <span className="badge">Active</span>;
	return (
		<button type="button" className="btn-outline is-small" disabled={!isConnected(id)} onClick={() => setProvider(id)}>
			Use this source
		</button>
	);
}

/** A new connection becomes active unless the user already chose another account. */
function useAdopt() {
	const { providerId, setProvider } = useApp();
	return (id: ProviderId) => {
		if (providerId === "local") setProvider(id);
	};
}

/**
 * Two-step destructive action: the button turns into "Sure? [Confirm] [Cancel]"
 * in place, so the question appears where the user is looking.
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
	if (!asking)
		return (
			<button
				type="button"
				className="btn-outline is-small is-danger"
				disabled={disabled}
				onClick={() => setAsking(true)}
			>
				{label}
			</button>
		);
	return (
		<fieldset className="confirm">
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
			<button type="button" className="btn-outline is-small" onClick={() => setAsking(false)}>
				Cancel
			</button>
		</fieldset>
	);
}

function Card({
	id,
	title,
	description,
	head,
	children,
	focus,
}: {
	id?: string;
	title: string;
	description?: ReactNode;
	head?: ReactNode;
	children: ReactNode;
	focus?: boolean;
}) {
	const ref = useRef<HTMLElement>(null);
	// Arriving from a welcome card: bring that card into view and put the cursor in its first field.
	useEffect(() => {
		if (!focus || !ref.current) return;
		ref.current.scrollIntoView({ block: "start" });
		ref.current.querySelector<HTMLElement>("input:not([type=file]), button")?.focus({ preventScroll: true });
	}, [focus]);
	return (
		<section className="source-card" id={id} ref={ref}>
			<div className="source-head">
				<div>
					<h3>{title}</h3>
					{description && <p className="muted">{description}</p>}
				</div>
				{head}
			</div>
			{children}
		</section>
	);
}

function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
	const id = useId();
	return (
		<div className="field">
			<label htmlFor={id}>
				{label}
				{hint && <span className="field-hint"> · {hint}</span>}
			</label>
			{children(id)}
		</div>
	);
}

function StatsFmCard({ focus }: { focus?: boolean }) {
	const cfg = readStatsFmConfig();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<Msg>(null);
	const adopt = useAdopt();
	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		setBusy(true);
		setMsg(null);
		try {
			await connectStatsFm(name);
			adopt("statsfm");
			setName("");
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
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
				<form className="source-form" onSubmit={connect}>
					<Field label="stats.fm username">
						{(id) => (
							<input
								id={id}
								placeholder="e.g. xndr or stats.fm/xndr"
								autoComplete="username"
								value={name}
								onChange={(e) => setName(e.target.value)}
							/>
						)}
					</Field>
					<button type="submit" className="btn" disabled={busy || !name.trim()}>
						{busy ? "Checking…" : "Connect"}
					</button>
				</form>
			)}
			<Note msg={msg} />
		</Card>
	);
}

function LastFmCard({ focus }: { focus?: boolean }) {
	const cfg = readLastFmConfig();
	const [name, setName] = useState("");
	const [key, setKey] = useState("");
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<Msg>(null);
	const adopt = useAdopt();
	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		setBusy(true);
		setMsg(null);
		try {
			await connectLastFm(name, key);
			adopt("lastfm");
			setName("");
			setKey("");
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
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
						last.fm/api ↗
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
				<form className="source-form" onSubmit={connect}>
					<Field label="Last.fm username">
						{(id) => <input id={id} autoComplete="username" value={name} onChange={(e) => setName(e.target.value)} />}
					</Field>
					<Field label="API key" hint="32 characters">
						{(id) => (
							<input id={id} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
						)}
					</Field>
					<button type="submit" className="btn" disabled={busy || !name.trim() || !key.trim()}>
						{busy ? "Checking…" : "Connect"}
					</button>
				</form>
			)}
			<Note msg={msg} />
		</Card>
	);
}

function ImportCard({ count, onChange, focus }: { count: number | null; onChange: () => void; focus?: boolean }) {
	const input = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<Msg>(null);
	const { setProvider, providerId } = useApp();
	const [genres] = useSetting("genresViaStatsFm");
	const pick = async (file: File | undefined) => {
		if (!file) return;
		setBusy(true);
		setMsg(null);
		try {
			const r = await importFile(file);
			const parts = [`Added ${num(r.imported)} plays`];
			if (r.duplicates) parts.push(`${num(r.duplicates)} were already there`);
			if (r.errors) parts.push(`${num(r.errors)} couldn't be read`);
			setMsg({ ok: true, text: `${parts.join(". ")}.` });
			if (r.imported > 0 && providerId !== "local" && !readStatsFmConfig() && !readLastFmConfig()) setProvider("local");
			refreshAll();
			onChange();
			if (genres || isConnected("statsfm")) void enrichArtists().then(refreshAll, () => {});
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
		} finally {
			setBusy(false);
			if (input.current) input.current.value = "";
		}
	};
	return (
		<Card title="Spotify export" focus={focus} head={(count ?? 0) > 0 && <UseButton id="local" />}>
			<ol className="steps">
				<li>
					Request your <strong>Extended streaming history</strong> on{" "}
					<a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer noopener">
						Spotify's privacy page ↗
					</a>
					.
				</li>
				<li>Wait for Spotify's email. It can take a few days.</li>
				<li>Import the zip here. A backup from the Listening Stats desktop app works too.</li>
			</ol>
			<div className="source-row">
				<span className="muted">
					{count === null ? "Counting…" : count ? `${num(count)} plays in this browser` : "Nothing imported yet"}
				</span>
				<input
					ref={input}
					type="file"
					accept=".json,.csv,.zip"
					hidden
					onChange={(e) => void pick(e.target.files?.[0])}
				/>
				<button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? "Importing…" : "Import zip or JSON"}
				</button>
			</div>
			<Note msg={msg} />
		</Card>
	);
}

function Toggle({
	checked,
	onChange,
	label,
	disabled,
}: {
	checked: boolean;
	onChange: (v: boolean) => void;
	label: string;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			className="switch"
			disabled={disabled}
			onClick={() => onChange(!checked)}
		>
			<span />
		</button>
	);
}

function Options() {
	const [genres, setGenres] = useSetting("genresViaStatsFm");
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const forced = isConnected("statsfm");
	return (
		<Card title="Options">
			<div className="option">
				<span>
					Look up genres for your Spotify export
					<span className="muted small block">
						{forced
							? "On, because stats.fm is connected."
							: "Sends artist names, never your account, to stats.fm's public search."}
					</span>
				</span>
				<Toggle
					label="Look up genres for your Spotify export"
					checked={genres || forced}
					disabled={forced}
					onChange={(v) => {
						setGenres(v);
						if (v) void enrichArtists().then(refreshAll, () => {});
					}}
				/>
			</div>
			<div className="option">
				<span>
					24-hour clock
					<span className="muted small block">{h24 ? "Hours read 18:00." : "Hours read 6 pm."}</span>
				</span>
				<Toggle label="24-hour clock" checked={h24} onChange={setH24} />
			</div>
			<div className="option">
				<span>
					Week starts on
					<span className="muted small block">For "This week".</span>
				</span>
				<fieldset className="segmented">
					<legend className="segmented-label">Week starts on</legend>
					{(["monday", "sunday"] as const).map((d) => (
						<button
							key={d}
							type="button"
							aria-pressed={weekStart === d}
							className={weekStart === d ? "is-on" : ""}
							onClick={() => setWeekStart(d)}
						>
							{d === "monday" ? "Monday" : "Sunday"}
						</button>
					))}
				</fieldset>
			</div>
		</Card>
	);
}

function DataCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const [msg, setMsg] = useState<Msg>(null);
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
						confirm="Delete all imported plays?"
						disabled={!count}
						onConfirm={async () => {
							await clearPlayEvents();
							refreshAll();
							onChange();
							setMsg({ ok: true, text: "Imported plays deleted." });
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
						confirm="Remove everything?"
						onConfirm={async () => {
							await wipeEverything();
							location.hash = "";
							location.reload();
						}}
					/>
				</div>
			</div>
			<Note msg={msg} />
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
				<div>
					<span className="kicker">Where your stats come from</span>
					<h1 className="page-title">Sources</h1>
				</div>
			</header>
			<div className="content sources">
				<StatsFmCard focus={focus === "statsfm"} />
				<LastFmCard focus={focus === "lastfm"} />
				<ImportCard count={count} onChange={recount} focus={focus === "import"} />
				<Options />
				<DataCard count={count} onChange={recount} />
			</div>
		</>
	);
}
