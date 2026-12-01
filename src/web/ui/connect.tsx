/**
 * The connect screen (UX concept 2): one place to bring your listening in.
 *
 * Instead of a card per source stacked down the page, you pick the source
 * first (a radio group shaped as chips, since it's one choice of four) and
 * only that source's fields appear. The logo's trail on the left is the
 * progress: every letter you type lights one more dot, and connecting draws
 * the solid line home to the ring, which is the brand book's "you are here".
 * Motion only happens in answer to typing or connecting; with reduced motion
 * the trail just shows its end state.
 */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../app/state";
import { HttpError } from "../../shared/net/http";
import { connectLastFm, connectListenBrainz, connectStatsFm } from "../../shared/providers/connections";
import type { ProviderId } from "../../shared/settings/registry";
import { BRAND } from "../brand";
import { Busy, Choice, Icon, Lockup, Progress, SrOnly } from "./components";
import { errorText } from "./data";
import { Field, useImport } from "./sources";

type SourceKey = "listenbrainz" | "statsfm" | "import" | "lastfm";

/**
 * Order: free sources that keep up on their own first, then the one-off
 * export, then Last.fm, which now needs a paid Pro account for API keys.
 */
const SOURCES: { value: SourceKey; label: string; what: string }[] = [
	{
		value: "listenbrainz",
		label: "ListenBrainz",
		what: "Free and open. Connect Spotify to ListenBrainz once and it records every play from then on.",
	},
	{
		value: "statsfm",
		label: "stats.fm",
		what: "Free profile with your full history and covers. Play counts per track need stats.fm Plus.",
	},
	{
		value: "import",
		label: "Spotify export",
		what: "No account at all. Import the history file Spotify emails you; it stays in this browser.",
	},
	{
		value: "lastfm",
		label: "Last.fm",
		what: "Needs your own API key, and Last.fm now only issues keys to Last.fm Pro accounts.",
	},
];

/* ---------------- the trail ---------------- */

/**
 * The trail is the logo itself, drawn large with the logo's own geometry
 * (48 px grid, 4.4 stroke): five thick dots, then the solid stroke, then the
 * ring. It starts grey and follows what you do, in the logo's own order:
 *   1. typing fills the dots (the input spread over all five, so the last
 *      dot lights when the input looks complete);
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
	return (
		<svg className="trail" viewBox="9 5 34 40" aria-hidden="true">
			<g transform="translate(2 0)">
				{DOTS.map(([x, y], i) => (
					<circle
						key={`${x}-${y}`}
						cx={x}
						cy={y}
						r={2.2}
						className={`trail-dot${i < lit || busy || done ? " is-lit" : ""}`}
					/>
				))}
				<path d={SOLID} className="trail-solid" />
				<path d={SOLID} pathLength={1} className={`trail-solid is-fill${done ? " is-done" : busy ? " is-busy" : ""}`} />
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
	const imp = useImport();
	const info = SOURCES.find((s) => s.value === source) ?? SOURCES[0];
	const isImport = source === "import";

	// Dots follow the input. A username is usually 3 or more letters, so one dot
	// per letter up to four and the fifth once it could be a whole name; Last.fm
	// splits them: three for the name, two for the 32-character key.
	const letters = name.trim().length;
	const lit = isImport
		? 0
		: source === "lastfm"
			? Math.min(3, letters) + (key.trim().length >= 32 ? 2 : key.trim().length > 0 ? 1 : 0)
			: Math.min(DOTS.length, letters);

	/** Success: hold the screen long enough for the trail to run home, then show the stats. */
	const finish = (id: ProviderId, text: string) => {
		setProvider(id);
		setDoneText(text);
		setState("done");
		onBusy(true);
		// Long enough to see the ring light up, short enough not to feel like waiting.
		setTimeout(() => onBusy(false), reduced ? 500 : 1100);
	};

	const connect = async (e: React.FormEvent) => {
		e.preventDefault();
		const next: { name?: string; key?: string } = {};
		const label = info.label;
		if (!name.trim()) next.name = `Enter your ${label} username.`;
		if (source === "lastfm" && !key.trim()) next.key = "Enter your Last.fm API key.";
		setErrors(next);
		if (next.name) return nameRef.current?.focus();
		if (next.key) return keyRef.current?.focus();
		setState("busy");
		try {
			if (source === "listenbrainz") {
				const who = await connectListenBrainz(name);
				finish("listenbrainz", `Connected as ${who}.`);
			} else if (source === "statsfm") {
				const who = await connectStatsFm(name);
				finish("statsfm", `Connected as ${who}.`);
			} else {
				const who = await connectLastFm(name, key);
				finish("lastfm", `Connected as ${who}.`);
			}
		} catch (err) {
			setState("idle");
			const text =
				err instanceof HttpError && err.kind === "not-found"
					? `There's no public ${label} profile with that name. Check the spelling.`
					: errorText(err);
			if (source === "lastfm" && /key/i.test(text)) {
				setErrors({ key: text });
				keyRef.current?.focus();
			} else {
				setErrors({ name: text });
				nameRef.current?.focus();
			}
		}
	};

	const importFile = async (file: File | undefined) => {
		setState("busy");
		const ok = await imp.pick(file);
		if (fileRef.current) fileRef.current.value = "";
		if (ok) finish("local", "Your Spotify export is in.");
		else setState("idle");
	};

	return (
		<div className="connect">
			<div className="connect-art">
				<Trail lit={lit} busy={state === "busy"} done={state === "done"} />
			</div>
			<div className="connect-form">
				<Lockup size={28} />
				<h1 tabIndex={-1}>Bring your listening.</h1>
				<p className="muted">
					Pick where your plays are. Soundtrail only reads them, and everything stays in your browser.
				</p>

				<Choice
					variant="chips"
					legend="Where are your plays?"
					value={source}
					onChange={(v) => {
						setSource(v);
						setErrors({});
					}}
					options={SOURCES.map((s) => ({ value: s.value, label: s.label }))}
					className="connect-sources"
				/>
				<p className="connect-what">{info.what}</p>

				{isImport ? (
					<div
						className="drop-zone"
						onDragOver={(e) => e.preventDefault()}
						onDrop={(e) => {
							e.preventDefault();
							void importFile(e.dataTransfer.files[0]);
						}}
					>
						<input
							ref={fileRef}
							type="file"
							accept=".json,.csv,.zip"
							className="sr-only"
							tabIndex={-1}
							aria-hidden="true"
							onChange={(e) => void importFile(e.target.files?.[0])}
						/>
						<button type="button" className="btn" disabled={state !== "idle"} onClick={() => fileRef.current?.click()}>
							{state === "busy" ? <Busy text="Importing" /> : "Choose a zip, JSON or CSV file"}
						</button>
						<span className="muted">or drop it here</span>
						{state === "busy" && <Progress label="Reading your file. Big exports can take a minute." />}
						<a
							className="text-link"
							href="https://www.spotify.com/account/privacy/"
							target="_blank"
							rel="noreferrer noopener"
						>
							Request your export from Spotify
							<SrOnly> (opens in a new tab)</SrOnly>
							<Icon name="external" size={14} />
						</a>
					</div>
				) : (
					<form className="connect-fields" onSubmit={connect} noValidate>
						<Field
							label={`${info.label} username`}
							hint={
								source === "listenbrainz"
									? "As in listenbrainz.org/user/your-name"
									: source === "statsfm"
										? "For example xndr, or a link like stats.fm/xndr"
										: "As in last.fm/user/your-name"
							}
							error={errors.name}
							inputRef={nameRef}
							autoComplete="username"
							value={name}
							disabled={state !== "idle"}
							onChange={(e) => {
								setName(e.target.value);
								if (errors.name) setErrors({ ...errors, name: undefined });
							}}
						/>
						{source === "lastfm" && (
							<Field
								label="API key"
								hint="32 characters, from last.fm/api"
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
							{state === "busy" ? <Busy text="Connecting" /> : state === "done" ? "Connected" : `Connect ${info.label}`}
						</button>
					</form>
				)}
				<p
					className={
						state === "done" || imp.msg ? `note ${state === "done" || imp.msg?.ok ? "is-ok" : "is-error"}` : "sr-only"
					}
					role="status"
				>
					{state === "done" ? doneText : imp.msg?.text}
				</p>
				{source === "listenbrainz" && (
					<p className="muted small">
						New to ListenBrainz?{" "}
						<a
							className="credit"
							href="https://listenbrainz.org/settings/music-services/details/"
							target="_blank"
							rel="noreferrer noopener"
						>
							Create a free account and connect Spotify
							<SrOnly> (opens in a new tab)</SrOnly>
						</a>
						. It starts recording right away.
					</p>
				)}
				<p className="muted small connect-credit">
					{BRAND.name} is built on{" "}
					<a
						className="credit"
						href="https://github.com/Xndr2/listening-stats"
						target="_blank"
						rel="noreferrer noopener"
					>
						Listening Stats by Xndr
						<SrOnly> (opens in a new tab)</SrOnly>
					</a>
					.
				</p>
			</div>
		</div>
	);
}
