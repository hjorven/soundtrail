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
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../../app/state";
import { HttpError } from "../../shared/net/http";
import { connectLastFm, connectListenBrainz, connectStatsFm } from "../../shared/providers/connections";
import type { ProviderId } from "../../shared/settings/registry";
import { BRAND } from "../brand";
import { Choice, Icon, Lockup, SrOnly } from "./components";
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

const PATH = "M234 75H129a36 36 0 0 0 0 72h30a36 36 0 0 1 0 72H102";
const SPACING = 16;
const BASE_LIT = 5;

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

/** Dots along the S; `lit` of them are Mint. `done` draws the solid line and fills the ring. */
function Trail({ lit, done }: { lit: number; done: boolean }) {
	const path = useRef<SVGPathElement>(null);
	const [dots, setDots] = useState<{ x: number; y: number }[]>([]);
	const [length, setLength] = useState(0);
	useEffect(() => {
		const p = path.current;
		if (!p) return;
		const L = p.getTotalLength();
		const out: { x: number; y: number }[] = [];
		for (let s = 0; s <= L - 22; s += SPACING) {
			const pt = p.getPointAtLength(s);
			out.push({ x: pt.x, y: pt.y });
		}
		setDots(out);
		setLength(L);
	}, []);
	return (
		<svg className="trail" viewBox="62 46 196 196" aria-hidden="true">
			<path ref={path} d={PATH} fill="none" stroke="none" />
			{dots.map((d, i) => (
				<circle key={i} cx={d.x} cy={d.y} r={5.5} className={`trail-dot${i < lit || done ? " is-lit" : ""}`} />
			))}
			<path
				d={PATH}
				fill="none"
				className={`trail-line${done ? " is-done" : ""}`}
				strokeWidth={11}
				strokeLinecap="round"
				style={{ strokeDasharray: length, strokeDashoffset: done ? 0 : length }}
			/>
			<circle cx="102" cy="219" r="15" className={`trail-ring${done ? " is-done" : ""}`} />
			<circle cx="102" cy="219" r="5.4" className="trail-hole" />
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

	// Each letter adds a step; the import lights the whole trail once a file is read.
	const lit = useMemo(
		() => BASE_LIT + (isImport ? 0 : name.trim().length + key.trim().length / 4),
		[isImport, name, key],
	);

	/** Success: hold the screen long enough for the trail to run home, then show the stats. */
	const finish = (id: ProviderId, text: string) => {
		setProvider(id);
		setDoneText(text);
		setState("done");
		onBusy(true);
		setTimeout(() => onBusy(false), reduced ? 600 : 1500);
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
				<Trail lit={state === "done" ? 999 : lit} done={state === "done"} />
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
							{state === "busy" ? "Importing…" : "Choose a zip, JSON or CSV file"}
						</button>
						<span className="muted">or drop it here</span>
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
							{state === "busy" ? "Connecting…" : `Connect ${info.label}`}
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
