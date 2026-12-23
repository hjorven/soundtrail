/** One card per online source: ListenBrainz, stats.fm, Last.fm. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { statsFmGenresAllowed } from "../../../shared/enrichment/artists";
import { t, tn } from "../../../shared/i18n/i18n";
import { HttpError } from "../../../shared/net/http";
import {
	connectErrorText,
	connectLastFm,
	connectListenBrainz,
	connectStatsFm,
	playsFound,
} from "../../../shared/providers/connections";
import { readLastFmConfig } from "../../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../../shared/providers/listenbrainz/client";
import { readStatsFmConfig } from "../../../shared/providers/statsfm/client";
import type { ProviderId } from "../../../shared/settings/registry";
import { focusHeading } from "../a11y";
import { Busy, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { Roll } from "../fx/motion";
import { Card, ConfirmButton, Field } from "./parts";
import { checkPlus, leaveAccount } from "./upkeep";

/** Same height whether it's the button or the mark, so the card head never jumps. */
export function UseButton({ id }: { id: ProviderId }) {
	const { providerId, setProvider } = useApp();
	if (providerId === id) return <span className="source-active">{t("Active")}</span>;
	return (
		<button
			type="button"
			className="btn-outline is-small"
			onClick={(e) => {
				const card = e.currentTarget.closest("section");
				setProvider(id);
				// The button makes way for the mark.
				requestAnimationFrame(() => focusHeading(card));
			}}
		>
			{t("Use this source")}
		</button>
	);
}

/** What a card says after connecting or disconnecting. */
type News = { left: true } | { name: string; plays: number | null };

/** Longer than this nobody waits for the number of plays. */
const COUNT_MS = 4000;

/**
 * Connecting and disconnecting for one card. A new connection becomes active unless the user
 * already chose another account; sample data always gives way.
 */
function useAccount(id: "listenbrainz" | "statsfm" | "lastfm", label: string) {
	const { providerId, setProvider } = useApp();
	const [busy, setBusy] = useState(false);
	const [news, setNews] = useState<News | null>(null);
	/** Counts up with every connect and disconnect, so a late answer speaks for its own only. */
	const turn = useRef(0);
	/** Resolves to the error, or null when the account is connected. */
	const connect = async (form: HTMLElement, run: () => Promise<string>): Promise<unknown> => {
		const card = form.closest("section");
		const mine = ++turn.current;
		setBusy(true);
		setNews(null);
		try {
			const name = await run();
			if (providerId === "local" || providerId === "demo") setProvider(id);
			// The form is gone, and the focus with it.
			requestAnimationFrame(() => focusHeading(card));
			const late = new Promise<null>((done) => setTimeout(done, COUNT_MS, null));
			const plays = await Promise.race([playsFound(id), late]);
			if (turn.current === mine) setNews({ name, plays });
			return null;
		} catch (err) {
			return err;
		} finally {
			setBusy(false);
		}
	};
	const leave = async () => {
		turn.current++;
		setNews(null);
		await leaveAccount(id);
		setNews({ left: true });
	};
	const found = news && "name" in news ? news : null;
	const text = found
		? `${t("Connected as {name}.", { name: found.name })}${
				found.plays === null ? "" : ` ${tn(found.plays, "{n} play found.", "{n} plays found.", num(found.plays))}`
			}`
		: news
			? t("{source} is disconnected. What was saved from it in this browser is deleted.", { source: label })
			: "";
	const status = (
		<>
			{found?.plays ? (
				<p className="source-found" aria-hidden="true">
					<Roll text={num(found.plays)} /> <span>{tn(found.plays, "play found", "plays found")}</span>
				</p>
			) : null}
			<p className={news ? "note" : "sr-only"} role="status">
				{text}
			</p>
		</>
	);
	const row = (name: string, extra?: ReactNode) => (
		<div className="source-row">
			<span className="source-name">
				{t("Connected as")} <strong>@{name}</strong>
				{extra}
			</span>
			<ConfirmButton label={t("Disconnect")} confirm={t("Disconnect {source}?", { source: label })} onConfirm={leave} />
		</div>
	);
	return { busy, connect, status, row };
}

const ConnectButton = ({ busy }: { busy: boolean }) => (
	<button type="submit" className="btn-outline" disabled={busy}>
		{busy ? <Busy text={t("Checking")} /> : t("Connect")}
	</button>
);

/** Where covers and photos come from for a source that has none: other services, by name. */
function PicturesNote() {
	const [covers] = useSetting("coverLookup");
	if (!covers) return null;
	return (
		<>
			{" "}
			{statsFmGenresAllowed()
				? t(
						"For covers and photos, song, album and artist names go to MusicBrainz, Wikimedia and stats.fm and song ids to Spotify, never your account. You can switch that off in Settings.",
					)
				: t(
						"For covers and photos, song, album and artist names go to MusicBrainz and Wikimedia and song ids to Spotify, never your account. You can switch that off in Settings.",
					)}
		</>
	);
}

/** The two sources that only need a name. */
function NameForm({
	source,
	hint,
	field: fieldName,
	account,
	run,
}: {
	source: string;
	hint: string;
	field: string;
	account: ReturnType<typeof useAccount>;
	run: (name: string) => Promise<string>;
}) {
	const [name, setName] = useState("");
	const [error, setError] = useState<string>();
	const field = useRef<HTMLInputElement>(null);
	const fail = (text: string) => {
		setError(text);
		field.current?.focus();
	};
	return (
		<form
			className="source-form"
			noValidate
			onSubmit={async (e) => {
				e.preventDefault();
				if (account.busy) return;
				if (!name.trim()) return fail(t("Enter your {source} username.", { source }));
				setError(undefined);
				const err = await account.connect(e.currentTarget, () => run(name));
				if (err) fail(connectErrorText(err, source));
			}}
		>
			<Field
				label={t("{source} username", { source })}
				name={fieldName}
				hint={hint}
				error={error}
				inputRef={field}
				autoComplete="username"
				value={name}
				onChange={(e) => setName(e.target.value)}
			/>
			<ConnectButton busy={account.busy} />
		</form>
	);
}

export function ListenBrainzCard({ focus }: { focus?: boolean }) {
	const cfg = readListenBrainzConfig();
	const account = useAccount("listenbrainz", "ListenBrainz");
	return (
		<Card
			title="ListenBrainz"
			focus={focus}
			description={
				<>
					{t("Free and open. Reads your public ListenBrainz profile.")}{" "}
					<a href="https://listenbrainz.org/settings/music-services/details/" target="_blank" rel="noreferrer noopener">
						{t("Connect Spotify to ListenBrainz")}
						<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
					</a>{" "}
					{t("and it records every play from then on.")}
				</>
			}
			sent={
				<>
					{t("ListenBrainz gets your username and the period you look at.")}
					<PicturesNote />
				</>
			}
			head={cfg && <UseButton id="listenbrainz" />}
		>
			{cfg ? (
				account.row(cfg.username)
			) : (
				<NameForm
					source="ListenBrainz"
					field="listenbrainz-username"
					hint={t("As in listenbrainz.org/user/your-name")}
					account={account}
					run={connectListenBrainz}
				/>
			)}
			{account.status}
		</Card>
	);
}

export function StatsFmCard({ focus }: { focus?: boolean }) {
	const cfg = readStatsFmConfig();
	const account = useAccount("statsfm", "stats.fm");
	// Whoever just got Plus comes here to look.
	useEffect(() => void checkPlus(60_000), []);
	return (
		<Card
			title="stats.fm"
			focus={focus}
			description={t(
				"Reads your public stats.fm profile. Plus accounts also get play counts per track and ranking by time.",
			)}
			sent={t(
				"stats.fm gets your username, the period you look at and your time zone. While it is connected, it also gets artist names from your other sources, to look up genres and photos.",
			)}
			head={cfg && <UseButton id="statsfm" />}
		>
			{cfg ? (
				account.row(cfg.username, <span className="muted"> · {cfg.isPlus ? "Plus" : t("Free")}</span>)
			) : (
				<NameForm
					source="stats.fm"
					field="statsfm-username"
					hint={t("For example your-name, or a link like stats.fm/your-name")}
					account={account}
					run={connectStatsFm}
				/>
			)}
			{account.status}
		</Card>
	);
}

export function LastFmCard({ focus }: { focus?: boolean }) {
	const cfg = readLastFmConfig();
	const account = useAccount("lastfm", "Last.fm");
	const [name, setName] = useState("");
	const [key, setKey] = useState("");
	const [errors, setErrors] = useState<{ name?: string; key?: string }>({});
	const nameRef = useRef<HTMLInputElement>(null);
	const keyRef = useRef<HTMLInputElement>(null);
	const connect = async (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (account.busy) return;
		const next: { name?: string; key?: string } = {};
		if (!name.trim()) next.name = t("Enter your {source} username.", { source: "Last.fm" });
		if (!key.trim()) next.key = t("Enter your Last.fm API key.");
		setErrors(next);
		if (next.name) return nameRef.current?.focus();
		if (next.key) return keyRef.current?.focus();
		const err = await account.connect(e.currentTarget, () => connectLastFm(name, key));
		if (!err) {
			setName("");
			setKey("");
			return;
		}
		// Put the message on the field it's about.
		const text = connectErrorText(err, "Last.fm");
		const aboutKey = err instanceof HttpError ? err.kind === "auth" : /key/i.test(text);
		setErrors(aboutKey ? { key: text } : { name: text });
		(aboutKey ? keyRef : nameRef).current?.focus();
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
			sent={
				<>
					{t("Last.fm gets your username, your API key and the period you look at.")}
					<PicturesNote />
				</>
			}
			head={cfg && <UseButton id="lastfm" />}
		>
			{cfg ? (
				account.row(cfg.username)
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
					<ConnectButton busy={account.busy} />
				</form>
			)}
			{account.status}
		</Card>
	);
}
