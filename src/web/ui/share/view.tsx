/**
 * Share cards: a picture of your stats to post or send.
 *
 * What you choose is on the left as radio groups (one choice each), the card
 * itself on the right, drawn on a canvas at full export size and scaled down
 * to fit. Three ways out: the system share sheet where the browser has one
 * (phones), copy as an image, or download. The caption is offered as text
 * too, because most places you post a picture also want a sentence.
 * Colours are the brand's solid ones; covers come from the source.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { LANG, LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { readLastFmConfig } from "../../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../../shared/providers/listenbrainz/client";
import { ANY_WINDOW_SOURCES, PERIOD_LABELS, type PeriodWindow, yearWindow } from "../../../shared/providers/periods";
import { readStatsFmConfig } from "../../../shared/providers/statsfm/client";
import type { Buckets, Summary, TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import { Busy, Choice, SrOnly } from "../components/basics";
import { duration, formatHour, num } from "../components/format";
import { sourceInSentence, useStat } from "../data";
import { useMotion } from "../fx/motion";
import { listenerPersona } from "../insights";
import { bandFrame, printFrame, recordCardVideo, videoType } from "../video";
import { type Card, draw, type Format, type Theme } from "./card";

const CONTENTS = ["artists", "lineup", "receipt", "persona", "tracks", "albums", "genres", "numbers"] as const;
type Content = (typeof CONTENTS)[number];

function accountName(id: string): string | undefined {
	if (id === "statsfm") return readStatsFmConfig()?.username;
	if (id === "lastfm") return readLastFmConfig()?.username;
	if (id === "listenbrainz") return readListenBrainzConfig()?.username;
	return undefined;
}

const plays = (n?: number) => (n === undefined ? undefined : tn(n, "{n} play", "{n} plays", num(n)));

export function ShareView() {
	const { periodId, provider, providerId } = useApp();
	const [h24] = useSetting("use24HourTime");
	// #/share?what=persona opens on that card (the link from Home).
	const [content, setContent] = useState<Content>(() => {
		const what = new URLSearchParams(location.hash.split("?")[1] ?? "").get("what");
		return CONTENTS.includes(what as Content) ? (what as Content) : "artists";
	});
	const [format, setFormat] = useState<Format>("story");
	const [theme, setTheme] = useState<Theme>("night");
	const [count, setCount] = useState<"3" | "5" | "10">("5");
	const [pictures, setPictures] = useState(true);
	const [showName, setShowName] = useState(true);
	const [status, setStatusText] = useState("");
	// A failure must not look like a success.
	const [statusBad, setStatusBad] = useState(false);
	const setStatus = (text: string, bad = false) => {
		setStatusText(text);
		setStatusBad(bad);
	};
	const [recording, setRecording] = useState(false);
	const [video, setVideo] = useState<File>();
	const canvas = useRef<HTMLCanvasElement>(null);

	// #/share?year=2025 (from "Your year" on a finished year): the cards cover that whole year
	// until a period is picked above.
	const [year, setYear] = useState<number | null>(() => {
		const y = Number(new URLSearchParams(location.hash.split("?")[1] ?? "").get("year"));
		return Number.isInteger(y) && y > 1990 && y < new Date().getFullYear() ? y : null;
	});
	const firstPeriod = useRef(periodId);
	useEffect(() => {
		if (periodId !== firstPeriod.current) setYear(null);
	}, [periodId]);
	// Leaving the year also leaves the address, so a reload doesn't bring it back.
	useEffect(() => {
		if (year !== null || !/[?&]year=/.test(location.hash)) return;
		const [path, query = ""] = location.hash.split("?");
		const q = new URLSearchParams(query);
		q.delete("year");
		history.replaceState(history.state, "", `${location.pathname}${location.search}${path}${q.size ? `?${q}` : ""}`);
	}, [year]);
	const yearWin = useMemo<PeriodWindow | undefined>(
		() => (year !== null && ANY_WINDOW_SOURCES.includes(providerId) ? yearWindow(year) : undefined),
		[year, providerId],
	);
	const artists = useStat<TopArtist[]>("topArtists", { limit: 16, window: yearWin });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 10, window: yearWin });
	const albums = useStat<TopAlbum[]>("topAlbums", { limit: 10, window: yearWin });
	const genres = useStat<TopGenre[]>("topGenres", { limit: 10, window: yearWin });
	const summary = useStat<Summary>("summary", { window: yearWin });
	const hourly = useStat<Buckets>("hourly", { window: yearWin });

	// Only offer what this source can fill.
	const contents = (
		[
			["artists", t("Artists"), artists.supported],
			["lineup", t("Lineup"), artists.supported],
			["receipt", t("Receipt"), tracks.supported],
			["persona", t("Your type"), summary.supported],
			["tracks", t("Tracks"), tracks.supported],
			["albums", t("Albums"), albums.supported],
			["genres", t("Genres"), genres.supported],
			["numbers", t("Numbers"), summary.supported],
		] as const
	).filter((c) => c[2]);
	const chosen = contents.some((c) => c[0] === content) ? content : (contents[0]?.[0] ?? "numbers");

	const period = yearWin && year !== null ? String(year) : PERIOD_LABELS[periodId];
	const periodSlug = yearWin && year !== null ? String(year) : periodId;
	const who = showName ? accountName(providerId) : undefined;
	const n = format === "wide" ? Math.min(Number(count), 5) : Number(count);

	// The type needs all its inputs, or it flips while they load.
	const via = sourceInSentence(provider);
	const settled = [artists, hourly, genres].every((q) => !q.supported || q.data !== undefined || q.status === "error");
	const card = useMemo<Card | null>(() => {
		const parts = [
			who ? `@${who}` : null,
			providerId === "local" ? t("via your Spotify export") : t("via {source}", { source: via }),
			"soundtrail.jorven.de",
		];
		const line = parts.filter(Boolean).join(" · ");
		// The line starts like a sentence: "Über Spotify-Export · …", not "über".
		const footer = line.charAt(0).toLocaleUpperCase(LOCALE) + line.slice(1);
		const base = { kicker: period, footer };
		if (chosen === "artists" && artists.data)
			return {
				...base,
				title: t("My top artists"),
				rows: artists.data
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, value: plays(a.count), image: a.image, round: true })),
			};
		if (chosen === "persona" && summary.data && settled) {
			const per = listenerPersona(summary.data, artists.data?.[0], hourly.data, genres.data?.length, (h) =>
				formatHour(h, h24),
			);
			// Too few plays for a type: an empty card says "pick a longer period".
			return per ? { ...base, title: t("My listening type"), persona: per } : { ...base, title: "", rows: [] };
		}
		if (chosen === "lineup" && artists.data)
			return { ...base, title: t("My lineup"), lineup: artists.data.map((a) => a.name) };
		if (chosen === "receipt" && tracks.data) {
			const s = summary.data;
			const totals: [string, string][] = [];
			if (s) totals.push([t("Plays"), num(s.plays)]);
			const skips = Math.round((s?.skipRate ?? 0) * 100);
			if (skips > 0) totals.push([t("Voided (skips)"), t("{n}%", { n: skips })]);
			if (s?.durationMs !== undefined) totals.push([t("Time"), duration(s.durationMs)]);
			if (s?.uniqueArtists !== undefined) totals.push([t("Artists"), num(s.uniqueArtists)]);
			const now = new Date();
			return {
				...base,
				title: t("My listening receipt"),
				receipt: {
					items: tracks.data.slice(0, n).map((x) => ({
						name: x.name,
						sub: x.artistName,
						value: x.count !== undefined ? num(x.count) : undefined,
					})),
					totals,
					stamp: `${now.toLocaleDateString(LOCALE)} ${now.toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit", hourCycle: h24 || LANG === "de" ? "h23" : "h12" })}`,
				},
			};
		}
		if (chosen === "tracks" && tracks.data)
			return {
				...base,
				title: t("My top tracks"),
				rows: tracks.data
					.slice(0, n)
					.map((t) => ({ rank: t.rank, name: t.name, sub: t.artistName, value: plays(t.count), image: t.image })),
			};
		if (chosen === "albums" && albums.data)
			return {
				...base,
				title: t("My top albums"),
				rows: albums.data
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, sub: a.artistName, value: plays(a.count), image: a.image })),
			};
		if (chosen === "genres" && genres.data)
			return {
				...base,
				title: t("My genres"),
				genres: genres.data.slice(0, n).map((g) => ({ name: g.name, share: g.share })),
			};
		if (chosen === "numbers" && summary.data) {
			const s = summary.data;
			// "0 min of music" is nothing to share, as on every other card.
			if (s.plays === 0) return { ...base, title: "", rows: [] };
			const c = hourly.data?.counts;
			const peak = c?.some((v) => v > 0) ? c.indexOf(Math.max(...c)) : -1;
			const facts: [string, string][] = [];
			if (s.durationMs !== undefined) facts.push([t("Plays"), num(s.plays)]);
			if (s.uniqueArtists !== undefined) facts.push([t("Artists"), num(s.uniqueArtists)]);
			if (s.uniqueTracks !== undefined) facts.push([t("Tracks"), num(s.uniqueTracks)]);
			if (artists.data?.[0]) facts.push([t("Top artist"), artists.data[0].name]);
			if (s.topGenre) facts.push([t("Top genre"), genreTitle(s.topGenre.name)]);
			if (peak >= 0) facts.push([t("Busiest hour"), formatHour(peak, h24)]);
			return {
				...base,
				title: t("My listening"),
				numbers: {
					big: s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays),
					bigLabel: s.durationMs !== undefined ? t("of music") : t("plays"),
					facts: facts.slice(0, 6),
				},
			};
		}
		return null;
	}, [
		chosen,
		n,
		period,
		who,
		via,
		providerId,
		artists.data,
		tracks.data,
		albums.data,
		genres.data,
		summary.data,
		hourly.data,
		h24,
		settled,
	]);

	const empty = card
		? card.rows
			? card.rows.length === 0
			: card.genres
				? card.genres.length === 0
				: card.lineup
					? card.lineup.length === 0
					: card.receipt
						? card.receipt.items.length === 0
						: false
		: false;

	// Why there is no card, honestly: no longer period to pick after "All time", and imported
	// history has no genres until its artists are looked up.
	const emptyNote =
		chosen === "genres" && providerId === "local" ? (
			<>
				<p className="note">
					{t("No genres for this period. Imported listening gets its genres when its artists are looked up.")}
				</p>
				<a className="btn-outline is-small" href="#/genres">
					{t("Look them up on the Genres page")}
				</a>
			</>
		) : (
			<p className="note">
				{chosen === "genres"
					? t("No genres for this period.")
					: periodId === "all-time"
						? t("Nothing to share here yet.")
						: t("Nothing to share for this period yet. Pick a longer period above.")}
			</p>
		);

	const motion = useMotion();
	// While the receipt prints or the lineup arrives, this jumps to the finished card (Share, Copy and Download read the canvas).
	const finishPrint = useRef<() => void>(() => {});
	// The draw in progress; reading the canvas waits for it, so an export never shows the previous card.
	const ready = useRef<Promise<void>>(Promise.resolve());
	// The look the receipt or lineup last finished arriving in: data refreshing in the background doesn't replay it.
	const printed = useRef("");
	useEffect(() => {
		const el = canvas.current;
		if (!el || !card || empty) return;
		let frame = 0;
		let stopped = false;
		const key = `${chosen}|${format}|${theme}|${pictures}`;
		const print = Boolean(card.receipt || card.lineup) && motion && printed.current !== key;
		// Every card is drawn off screen and copied over only if nothing newer started meanwhile.
		const full = document.createElement("canvas");
		const show = () => {
			el.width = full.width;
			el.height = full.height;
			el.getContext("2d")?.drawImage(full, 0, 0);
		};
		finishPrint.current = () => {};
		const job = (async () => {
			const box = await draw(full, card, format, theme, pictures);
			if (stopped) return;
			if (!print || !box) {
				if (card.receipt || card.lineup) printed.current = key;
				return show();
			}
			const base = document.createElement("canvas");
			await draw(base, card, format, theme, pictures, false);
			const ctx = el.getContext("2d");
			if (stopped || !ctx) return;
			const pr = box.print;
			el.width = full.width;
			el.height = full.height;
			finishPrint.current = () => {
				if (stopped) return;
				stopped = true;
				cancelAnimationFrame(frame);
				printed.current = key;
				show();
			};
			const t0 = performance.now();
			const span = pr ? Math.min(2200, 140 * pr.lines.length) : 1800;
			const tick = () => {
				if (stopped) return;
				const p = (performance.now() - t0) / span;
				ctx.drawImage(base, 0, 0);
				if (pr) printFrame(ctx, full, pr, p);
				else bandFrame(ctx, full, box, p);
				if (p < 1) frame = requestAnimationFrame(tick);
				else finishPrint.current();
			};
			tick();
		})();
		ready.current = job.catch(() => {});
		return () => {
			stopped = true;
			cancelAnimationFrame(frame);
		};
	}, [card, empty, format, theme, pictures, motion, chosen]);

	/** A sentence to post with the picture. */
	const caption = useMemo(() => {
		if (!card || empty) return "";
		// In brackets mid-sentence the period is lower case in both languages: "(dieses Jahr)".
		const where = period.charAt(0).toLocaleLowerCase(LOCALE) + period.slice(1);
		// Every shared card says where it came from, so people who see it can make their own.
		const tail = " soundtrail.jorven.de #soundtrail";
		// "1. Mia." not "1. Mia..": a name that ends the sentence may bring its own full stop.
		const stop = (x: string) => (/[.!?…]$/.test(x) ? x : `${x}.`);
		// The number stays with its name when the caption wraps.
		const item = (rank: number, name: string) => `${rank}.\u00a0${name}`;
		if (card.rows)
			return `${stop(`${card.title} (${where}): ${card.rows.map((r) => item(r.rank, r.name)).join(", ")}`)}${tail}`;
		if (card.genres)
			return `${card.title} (${where}): ${card.genres.map((g) => `${genreTitle(g.name)} ${formatShare(g.share)}`).join(", ")}.${tail}`;
		if (card.persona) return `${card.title} (${where}): ${stop(card.persona.name)} ${card.persona.line}${tail}`;
		if (card.lineup) return `${stop(`${card.title} (${where}): ${card.lineup.join(" · ")}`)}${tail}`;
		if (card.receipt)
			return `${stop(`${card.title} (${where}): ${card.receipt.items.map((it, i) => item(i + 1, it.name)).join(", ")}`)}${tail}`;
		// "This year: 54 days 8 hr of music." The title ("My listening", „Meine Musik“) would say music twice.
		if (card.numbers) return `${period}: ${card.numbers.big} ${card.numbers.bigLabel}.${tail}`;
		return "";
	}, [card, empty, period]);

	const blob = async () => {
		await ready.current;
		finishPrint.current();
		return new Promise<Blob>((resolve, reject) =>
			canvas.current?.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
		);
	};
	const fileName = `soundtrail-${chosen}-${periodSlug}.png`;
	const canShare =
		typeof navigator.canShare === "function" &&
		navigator.canShare({ files: [new File([], "a.png", { type: "image/png" })] });
	const act = async (what: "share" | "copy" | "download" | "caption") => {
		try {
			if (what === "caption") {
				await navigator.clipboard.writeText(caption);
				return setStatus(t("Caption copied."));
			}
			if (what === "copy") {
				// The promise goes straight into the ClipboardItem: Safari only allows the write
				// while the click still counts, and drawing the card can take longer than that.
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blob() })]);
				return setStatus(t("Image copied. Paste it where you want it."));
			}
			const b = await blob();
			if (what === "share") {
				await navigator.share({ files: [new File([b], fileName, { type: "image/png" })], text: caption });
				return setStatus("");
			}
			const url = URL.createObjectURL(b);
			const a = document.createElement("a");
			a.href = url;
			a.download = fileName;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
			setStatus(t("Saved as {file}.", { file: fileName }));
		} catch (err) {
			// Closing the share sheet isn't an error.
			if ((err as Error)?.name === "AbortError") return;
			setStatus(
				what === "copy"
					? t("This browser can't copy images. Use Download instead.")
					: what === "caption"
						? t("This browser can't copy text here. Select the caption and copy it by hand.")
						: t("That didn't work. Try Download."),
				true,
			);
		}
	};

	// A finished video belongs to the card it was made from; any change to the card drops it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the dependencies are the trigger, not inputs.
	useEffect(() => {
		setVideo(undefined);
		// "Saved as …" belongs to the card that was saved.
		setStatus("");
	}, [card, format, theme, pictures]);
	const canVideo = videoType() !== undefined;
	const makeVideo = async () => {
		if (!card || recording) return;
		setVideo(undefined);
		setRecording(true);
		setStatus(t("Recording a 5-second video…"));
		try {
			const { blob: v, ext } = await recordCardVideo(card, format, theme, pictures);
			const name = `soundtrail-${chosen}-${periodSlug}.${ext}`;
			const file = new File([v], name, { type: v.type });
			// The share sheet needs a fresh tap (the one that started the recording has expired by now),
			// so a phone gets a "Share video" button; elsewhere the file is saved right away.
			if (
				typeof navigator.share === "function" &&
				typeof navigator.canShare === "function" &&
				navigator.canShare({ files: [file] })
			) {
				setVideo(file);
				return setStatus(t("Your video is ready."));
			}
			const url = URL.createObjectURL(v);
			const a = document.createElement("a");
			a.href = url;
			a.download = name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 10_000);
			setStatus(t("Saved as {file}.", { file: name }));
		} catch {
			setStatus(t("This browser can't record the video. Use Download for a picture instead."), true);
		} finally {
			setRecording(false);
		}
	};

	const shareVideo = async () => {
		if (!video) return;
		try {
			await navigator.share({ files: [video], text: caption });
			setStatus("");
		} catch (err) {
			if ((err as Error)?.name !== "AbortError") setStatus(t("That didn't work. Try Download."), true);
		}
	};

	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{period}
						<SrOnly>: </SrOnly>
					</span>
					{t("Share")}
				</h1>
				{yearWin && year !== null && (
					<p className="muted">
						{t("Cards for all of {year}.", { year: String(year) })}{" "}
						<button type="button" className="link" onClick={() => setYear(null)}>
							{t("Use the period above instead")}
						</button>
					</p>
				)}
			</header>
			<div className="content share">
				<div className="share-controls">
					<Choice
						variant="chips"
						legend={t("What")}
						value={chosen}
						onChange={setContent}
						options={contents.map(([value, label]) => ({ value, label }))}
						className="share-choice"
					/>
					<Choice
						variant="chips"
						legend={t("Shape")}
						value={format}
						onChange={setFormat}
						options={[
							{ value: "story", label: t("Story 9:16") },
							{ value: "square", label: t("Square") },
							{ value: "wide", label: t("Wide 16:9") },
						]}
						className="share-choice"
					/>
					<Choice
						variant="chips"
						legend={t("Colour")}
						value={theme}
						onChange={setTheme}
						options={[
							{ value: "night", label: t("Night") },
							{ value: "mint", label: t("Mint") },
							{ value: "colour", label: t("Your colour") },
						]}
						className="share-choice"
					/>
					{chosen !== "numbers" && chosen !== "lineup" && chosen !== "persona" && !empty && (
						<Choice
							variant="chips"
							legend={t("How many")}
							value={count}
							onChange={setCount}
							options={[
								{ value: "3", label: "3" },
								{ value: "5", label: "5" },
								{ value: "10", label: "10" },
							]}
							unavailable={format === "wide" ? { values: ["10"], reason: t("Wide fits 5 at most.") } : undefined}
							className="share-choice"
						/>
					)}
					{/* Several independent options: checkboxes, squares with a check. */}
					{(chosen === "artists" || chosen === "tracks" || chosen === "albums" || accountName(providerId)) && (
						<fieldset className="check-list">
							<legend className="choice-legend">{t("Show")}</legend>
							{(chosen === "artists" || chosen === "tracks" || chosen === "albums") && (
								<label className="check-row">
									<input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} />
									{t("Pictures")}
								</label>
							)}
							{accountName(providerId) && (
								<label className="check-row">
									<input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
									{t("My username")}
								</label>
							)}
						</fieldset>
					)}
					{/* Nothing to share: no buttons that can't do anything. */}
					{!empty && (
						<div className="share-actions">
							{canShare && (
								<button type="button" className="btn" disabled={!card || empty} onClick={() => void act("share")}>
									{t("Share")}
								</button>
							)}
							<button
								type="button"
								className={canShare ? "btn-outline" : "btn"}
								disabled={!card || empty}
								onClick={() => void act("download")}
							>
								{t("Download")}
							</button>
							<button type="button" className="btn-outline" disabled={!card || empty} onClick={() => void act("copy")}>
								{t("Copy image")}
							</button>
							{canVideo && (
								<button
									type="button"
									className="btn-outline"
									disabled={!card || empty || recording}
									onClick={() => void makeVideo()}
								>
									{recording ? <Busy text={t("Recording")} /> : t("Video (5 s)")}
								</button>
							)}
							{video && !recording && (
								<button type="button" className="btn" onClick={() => void shareVideo()}>
									{t("Share video")}
								</button>
							)}
						</div>
					)}
					{caption && (
						<div className="share-caption">
							<span className="choice-legend">{t("Caption")}</span>
							<p>{caption}</p>
							<button type="button" className="btn-outline is-small" onClick={() => void act("caption")}>
								{t("Copy caption")}
							</button>
						</div>
					)}
					<p className={status ? `note ${statusBad ? "is-error" : "is-ok"}` : "sr-only"} role="status">
						{status}
					</p>
				</div>
				<div className="share-preview">
					{!card ? (
						<div className="skeleton tall" />
					) : empty ? (
						<div className="share-empty">{emptyNote}</div>
					) : (
						<canvas ref={canvas} className={`share-canvas is-${format}`} role="img" aria-label={caption} />
					)}
				</div>
			</div>
		</>
	);
}
