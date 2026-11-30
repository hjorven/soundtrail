import { useCallback, useEffect, useRef, useState } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { enrichArtists, statsFmGenresAllowed } from "../../shared/enrichment/artists";
import { buildJsonExport, saveFile } from "../../shared/io/export";
import { importFile } from "../../shared/io/import";
import { connectLastFm, connectStatsFm, disconnect } from "../../shared/providers/connections";
import { readLastFmConfig } from "../../shared/providers/lastfm/client";
import { isConnected } from "../../shared/providers/registry";
import { readStatsFmConfig } from "../../shared/providers/statsfm/client";
import type { ProviderId } from "../../shared/settings/registry";
import { getSetting } from "../../shared/settings/registry";
import { clearPlayEvents, countPlayEvents } from "../../shared/storage/play-events";
import { wipeEverything } from "../../shared/storage/wipe";
import { num } from "./components";
import { errorText, refreshAll } from "./data";

type Msg = { ok: boolean; text: string } | null;

function Note({ msg }: { msg: Msg }) {
	if (!msg) return null;
	return <p className={msg.ok ? "ok" : "error"}>{msg.text}</p>;
}

function UseButton({ id }: { id: ProviderId }) {
	const { providerId, setProvider } = useApp();
	if (providerId === id) return <span className="badge">In use</span>;
	return (
		<button type="button" className="btn-outline" disabled={!isConnected(id)} onClick={() => setProvider(id)}>
			Use
		</button>
	);
}

/** A new connection becomes the source in use when the user hasn't picked another account. */
function useAdopt() {
	const { providerId, setProvider } = useApp();
	return (id: ProviderId) => {
		if (providerId === "local") setProvider(id);
	};
}

function StatsFmCard() {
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
			const who = await connectStatsFm(name);
			adopt("statsfm");
			setMsg({ ok: true, text: `Connected as ${who}.` });
			setName("");
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
		} finally {
			setBusy(false);
		}
	};
	return (
		<section className="source-card">
			<div className="source-head">
				<div>
					<h3>stats.fm</h3>
					<p className="muted">
						Your public stats.fm profile. Plus accounts also get play counts per item. Only your username is sent.
					</p>
				</div>
				{cfg && <UseButton id="statsfm" />}
			</div>
			{cfg ? (
				<div className="source-row">
					<span>
						Connected as <strong>{cfg.username}</strong>
						<span className="muted"> · {cfg.isPlus ? "Plus" : "Free"}</span>
					</span>
					<button type="button" className="link" onClick={() => disconnect("statsfm")}>
						Disconnect
					</button>
				</div>
			) : (
				<form className="source-form" onSubmit={connect}>
					<input
						aria-label="stats.fm username"
						placeholder="Username or stats.fm/your-name"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy || !name.trim()}>
						{busy ? "Checking…" : "Connect"}
					</button>
				</form>
			)}
			<Note msg={msg} />
		</section>
	);
}

function LastFmCard() {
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
			const who = await connectLastFm(name, key);
			adopt("lastfm");
			setMsg({ ok: true, text: `Connected as ${who}.` });
			setName("");
			setKey("");
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
		} finally {
			setBusy(false);
		}
	};
	return (
		<section className="source-card">
			<div className="source-head">
				<div>
					<h3>Last.fm</h3>
					<p className="muted">
						Username and your own API key from{" "}
						<a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer noopener">
							last.fm/api
						</a>
						. Last.fm only accepts keys from Pro accounts and doesn't know listening time.
					</p>
				</div>
				{cfg && <UseButton id="lastfm" />}
			</div>
			{cfg ? (
				<div className="source-row">
					<span>
						Connected as <strong>{cfg.username}</strong>
					</span>
					<button type="button" className="link" onClick={() => disconnect("lastfm")}>
						Disconnect
					</button>
				</div>
			) : (
				<form className="source-form" onSubmit={connect}>
					<input
						aria-label="Last.fm username"
						placeholder="Username"
						value={name}
						onChange={(e) => setName(e.target.value)}
					/>
					<input
						aria-label="Last.fm API key"
						placeholder="API key"
						type="password"
						value={key}
						onChange={(e) => setKey(e.target.value)}
					/>
					<button type="submit" className="btn" disabled={busy || !name.trim() || !key.trim()}>
						{busy ? "Checking…" : "Connect"}
					</button>
				</form>
			)}
			<Note msg={msg} />
		</section>
	);
}

function ImportCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const input = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState<Msg>(null);
	const { setProvider, providerId } = useApp();
	const pick = async (file: File | undefined) => {
		if (!file) return;
		setBusy(true);
		setMsg(null);
		try {
			const r = await importFile(file);
			const parts = [`Added ${num(r.imported)} plays`];
			if (r.duplicates) parts.push(`${num(r.duplicates)} already there`);
			if (r.errors) parts.push(`${num(r.errors)} unreadable`);
			setMsg({ ok: true, text: `${parts.join(", ")}.` });
			if (r.imported > 0 && providerId !== "local" && !readStatsFmConfig() && !readLastFmConfig()) setProvider("local");
			refreshAll();
			onChange();
			// Genres for the imported artists, in the background.
			if (statsFmGenresAllowed()) void enrichArtists().then(refreshAll, () => {});
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
		} finally {
			setBusy(false);
			if (input.current) input.current.value = "";
		}
	};
	return (
		<section className="source-card">
			<div className="source-head">
				<div>
					<h3>Imported history</h3>
					<p className="muted">
						Request <em>Extended streaming history</em> on your{" "}
						<a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer noopener">
							Spotify privacy page
						</a>
						, then pick the zip here once it arrives. A backup from the Listening Stats desktop app works too. It stays
						in this browser.
					</p>
				</div>
				<UseButton id="local" />
			</div>
			<div className="source-row">
				<span>{count === null ? "Counting…" : `${num(count)} plays stored in this browser`}</span>
				<input
					ref={input}
					type="file"
					accept=".json,.csv,.zip"
					hidden
					onChange={(e) => void pick(e.target.files?.[0])}
				/>
				<button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? "Importing…" : "Import file"}
				</button>
			</div>
			<Note msg={msg} />
		</section>
	);
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			className="switch"
			onClick={() => onChange(!checked)}
		>
			<span />
		</button>
	);
}

function Options() {
	const [genres, setGenres] = useSetting("genresViaStatsFm");
	const { rank, setRank, provider } = useApp();
	return (
		<section className="source-card">
			<h3>Options</h3>
			<div className="option">
				<span>
					Rank by listening time
					<span className="muted small block">
						{provider.rankByMinutes() ? "Instead of play count." : `${provider.name} can only rank by plays.`}
					</span>
				</span>
				<Toggle
					label="Rank by listening time"
					checked={rank === "minutes"}
					onChange={(v) => provider.rankByMinutes() && setRank(v ? "minutes" : "streams")}
				/>
			</div>
			<div className="option">
				<span>
					Genres for imported history via stats.fm
					<span className="muted small block">
						Sends artist names (never your account) to stats.fm's public search.
					</span>
				</span>
				<Toggle
					label="Genres via stats.fm"
					checked={genres || isConnected("statsfm")}
					onChange={(v) => {
						setGenres(v);
						if (v) void enrichArtists().then(refreshAll, () => {});
					}}
				/>
			</div>
		</section>
	);
}

function DataCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const [msg, setMsg] = useState<Msg>(null);
	const exportJson = async () => {
		const data = await buildJsonExport();
		saveFile(
			JSON.stringify(data),
			`listening-history-${new Date().toISOString().slice(0, 10)}.json`,
			"application/json",
		);
	};
	const clear = async () => {
		if (!window.confirm("Delete all imported plays from this browser?")) return;
		await clearPlayEvents();
		refreshAll();
		onChange();
		setMsg({ ok: true, text: "Imported history deleted." });
	};
	const reset = async () => {
		if (!window.confirm("Remove everything: history, connected accounts and settings?")) return;
		await wipeEverything();
		location.reload();
	};
	return (
		<section className="source-card">
			<h3>Your data</h3>
			<div className="source-actions">
				<button type="button" className="btn-outline" disabled={!count} onClick={() => void exportJson()}>
					Export backup
				</button>
				<button type="button" className="btn-outline" disabled={!count} onClick={() => void clear()}>
					Delete imported history
				</button>
				<button type="button" className="btn-outline is-danger" onClick={() => void reset()}>
					Remove everything
				</button>
			</div>
			<Note msg={msg} />
		</section>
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

export function SourcesView() {
	const [count, recount] = usePlayCount();
	return (
		<>
			<header className="page-head">
				<span className="hero-kicker">Where your stats come from</span>
				<h1 className="page-title">Sources</h1>
			</header>
			<div className="content sources">
				<StatsFmCard />
				<LastFmCard />
				<ImportCard count={count} onChange={recount} />
				<Options />
				<DataCard count={count} onChange={recount} />
			</div>
		</>
	);
}

/** Shown on Home until something is connected or imported. */
export function hasAnySource(count: number | null): boolean {
	return (
		isConnected("statsfm") || isConnected("lastfm") || (count ?? 0) > 0 || getSetting("activeProvider") !== "local"
	);
}
