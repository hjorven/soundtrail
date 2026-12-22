/** One card per online source: ListenBrainz, stats.fm, Last.fm. */
import { useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { HttpError } from "../../../shared/net/http";
import { connectLastFm, connectListenBrainz, connectStatsFm, disconnect } from "../../../shared/providers/connections";
import { readLastFmConfig } from "../../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../../shared/providers/listenbrainz/client";
import { readStatsFmConfig } from "../../../shared/providers/statsfm/client";
import type { ProviderId } from "../../../shared/settings/registry";
import { Busy, SrOnly } from "../components/basics";
import { errorText } from "../data";
import { Card, ConfirmButton, Field } from "./parts";

/** Same height whether it's the button or the badge, so the card head never jumps. */
export function UseButton({ id }: { id: ProviderId }) {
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

export function ListenBrainzCard({ focus }: { focus?: boolean }) {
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

export function StatsFmCard({ focus }: { focus?: boolean }) {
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

export function LastFmCard({ focus }: { focus?: boolean }) {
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
