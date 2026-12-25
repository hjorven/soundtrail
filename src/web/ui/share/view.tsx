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

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatShare, genreTitle } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useQuery } from "../../../app/query/useQuery";
import { useApp } from "../../../app/state";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { readLastFmConfig } from "../../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../../shared/providers/listenbrainz/client";
import type { Habits } from "../../../shared/providers/local/habits";
import { isJoined } from "../../../shared/providers/local/listens";
import { dayInYear } from "../../../shared/providers/local/memories";
import { ANY_WINDOW_SOURCES, dateKey, periodLabel } from "../../../shared/providers/periods";
import { readStatsFmConfig } from "../../../shared/providers/statsfm/client";
import type { Buckets, Summary, TopAlbum, TopArtist, TopGenre, TopTrack } from "../../../shared/providers/types";
import { Choice, SrOnly } from "../components/basics";
import { duration, formatClock, formatHour, num } from "../components/format";
import { ALL_GENRES } from "../components/genre-artists";
import { LookupNote, useCoverage } from "../components/genre-lookup";
import { dataBeside, daysText, errorText, fitOf, type Query, sourceInSentence, useReportBusy, useStat } from "../data";
import { useLite, useMotion } from "../fx/motion";
import { listenerPersona, namesGenre, noStyle, type StyleInput, styleGaps } from "../insights";
import { periodInside, periodText } from "../period-words";
import { PrivateNote } from "../private-note";
import { leaveLink, setParams, shareDay, shareYear, useRoute } from "../route";
import { serviceGap } from "../service-note";
import { bandFrame, canMakeVideo, makeCardVideo, printFrame, VideoError } from "../video";
import { busiestHour, skipPercent } from "../winner";
import { useNow, useYearWindow } from "../year-window";
import { amount, receiptItems } from "./amount";
import { loadPictures, within } from "./canvas";
import {
	type Card,
	type CardBox,
	describe,
	draw,
	type Format,
	photoLine,
	pictureUrls,
	SIZES,
	type Theme,
} from "./card";
import { endUnknown } from "./card-end";
import { glanceOf } from "./card-glance";
import { memoryInWords, memoryOf, memoryTitle } from "./card-memory";
import { loadTour, type TourData, tourColour, tourInWords, tourOf, usualYear, yearOfDays } from "./card-tour";

const CONTENTS = [
	"artists",
	"glance",
	"lineup",
	"receipt",
	"tour",
	"persona",
	"tracks",
	"albums",
	"genres",
	"numbers",
	"memory",
] as const;
type Content = (typeof CONTENTS)[number];

function accountName(id: string): string | undefined {
	if (id === "statsfm") return readStatsFmConfig()?.username;
	if (id === "lastfm") return readLastFmConfig()?.username;
	if (id === "listenbrainz") return readListenBrainzConfig()?.username;
	return undefined;
}

/** A card with what belongs to it, so a picture, its text and its file name can't come from different cards. */
interface Shown {
	what: Content;
	/** The period as it appears in file names. */
	slug: string;
	card: Card;
}

/**
 * The card as text, to tell a changed card from one that was only built again. The receipt's
 * time of printing never counts; `art: false` also leaves out the covers, which arrive late.
 */
const cardKey = (s: Shown | null, art = true) =>
	JSON.stringify(s, (k, v) => (k === "stamp" || (k === "image" && !art) ? undefined : v));

/** Exports wait this long for covers that are still on their way, then go out with letter tiles. */
const PICTURES_MS = 3000;

/** Changes this soon after each other come from one click. */
const SAME_STEP_MS = 1000;

/** A card drawn off screen, at full size. */
async function drawn(card: Card, format: Format, theme: Theme, pictures: boolean) {
	const el = document.createElement("canvas");
	const box = await draw(el, card, format, theme, pictures);
	return { el, box };
}

function save(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Two cards come in piece by piece: the receipt prints, the lineup arrives from the bottom up. How
 * long that takes, and one frame of it at 0..1 over `base` (the card without its content).
 */
function entrance(card: Card, box: CardBox | undefined) {
	if (!box || !(card.receipt || card.lineup)) return undefined;
	const { print } = box;
	return {
		ms: print ? Math.min(2200, 140 * print.lines.length) : 1800,
		frame: (ctx: CanvasRenderingContext2D, full: HTMLCanvasElement, base: HTMLCanvasElement, p: number) => {
			ctx.drawImage(base, 0, 0);
			if (print) printFrame(ctx, full, print, p);
			else bandFrame(ctx, full, box, p);
		},
	};
}

/** Failed, and no earlier numbers to show instead. */
const failedWithout = (q: Query<object>) => q.status === "error" && q.data === undefined;

const nothingOn = (card: Card | null) =>
	!!card && [card.rows, card.genres, card.lineup, card.receipt?.items].some((list) => list?.length === 0);

export function ShareView() {
	const { periodId, provider, providerId, source, window: appWindow, rank } = useApp();
	const [h24] = useSetting("use24HourTime");
	// Every choice is in the address (#/share?what=persona&format=square), so a reload, Back and
	// a copied link show the same card. What is on its first option stays out of it.
	const route = useRoute();
	const choice = <T extends string>(name: string, options: readonly T[]) => {
		const linked = options.find((o) => o === route.params.get(name)) ?? options[0];
		return [linked, (v: T) => setParams({ [name]: v === options[0] ? null : v })] as const;
	};
	const [content, setContent] = choice("what", CONTENTS);
	const [format, setFormat] = choice<Format>("format", ["story", "square", "wide"]);
	const [theme, setTheme] = choice<Theme>("colour", ["night", "mint", "colour"]);
	const [count, setCount] = choice("count", ["5", "3", "10"] as const);
	const [picturesOn, setPictures] = choice("pictures", ["on", "off"] as const);
	const [nameOn, setShowName] = choice("name", ["on", "off"] as const);
	const pictures = picturesOn === "on";
	const showName = nameOn === "on";
	const [status, setStatusText] = useState("");
	// A failure must not look like a success.
	const [statusBad, setStatusBad] = useState(false);
	/** The message says why a recording ended by itself: it stays until you do something. */
	const explains = useRef(false);
	const setStatus = (text: string, bad = false) => {
		explains.current = false;
		setStatusText(text);
		setStatusBad(bad);
	};
	const [recording, setRecording] = useState(false);
	/** The finished video with the text of the card it was made from. */
	const [video, setVideo] = useState<{ file: File; caption: string }>();
	const canvas = useRef<HTMLCanvasElement>(null);
	/** Who took the photos in the preview, for its text alternative. */
	const [credits, setCredits] = useState("");

	// #/share?year=2025 (from "Your year" on a finished year): the cards cover that whole year
	// until a period is picked above.
	const year = shareYear(route, providerId);
	const yearWin = useYearWindow(year ?? undefined);
	const artists = useStat<TopArtist[]>("topArtists", { limit: 16, window: yearWin });
	const tracks = useStat<TopTrack[]>("topTracks", { limit: 10, window: yearWin });
	const albums = useStat<TopAlbum[]>("topAlbums", { limit: 10, window: yearWin });
	const genres = useStat<TopGenre[]>("topGenres", { limit: ALL_GENRES, window: yearWin });
	const summary = useStat<Summary>("summary", { window: yearWin });
	const hourly = useStat<Buckets>("hourly", { window: yearWin });
	const habits = useStat<Habits>("habits", { window: yearWin });
	// Twelve questions, so they are only asked for the card that needs them.
	const canTour = ANY_WINDOW_SOURCES.includes(providerId) && artists.supported;
	// A year linked to, or the one the picked days lie in.
	const tourOfYear = year ?? yearOfDays(periodId);
	const tourYear = `${tourOfYear ?? "latest"}:${new Date().toDateString()}`;
	const tourSpan = { start: 0, end: useNow() + 1 };
	const tourQuery = useQuery<TourData>(
		canTour && content === "tour" ? `web:${source}:tour:${tourYear}:${rank}` : null,
		(signal) => loadTour(provider, tourOfYear, rank, signal),
		{ persist: false, asked: { span: tourSpan, copySpan: () => null } },
	);
	// The tour has a year of its own.
	const tourWin = useYearWindow(tourQuery.data?.year);
	const tourSummary = useStat<Summary>("summary", { window: tourWin, off: !tourWin || content !== "tour" });
	const tour: Query<TourData> = { ...tourQuery, supported: canTour };

	// #/share?what=memory&day=2023-12-22 (from "On this day"): one card about that day, whatever the period above.
	const day = shareDay(route, providerId);
	const dayWin = useMemo(() => (day !== null ? dayInYear(new Date(day).getFullYear(), day) : undefined), [day]);
	const noDay = !dayWin || content !== "memory";
	const dayTracks = useStat<TopTrack[]>("topTracks", { window: dayWin, limit: 3, off: noDay });
	const dayHours = useStat<Buckets>("hourly", { window: dayWin, off: noDay });
	// Only imported history knows about private sessions.
	const daySummary = useStat<Summary>("summary", { window: dayWin, off: noDay || providerId !== "local" });

	const coverage = useCoverage(content === "genres" || content === "persona" || content === "numbers");

	// Only offer what this source can fill.
	const contents = (
		[
			["artists", t("Artists"), artists.supported],
			["glance", t("At a glance"), summary.supported && artists.supported && tracks.supported],
			["lineup", t("Lineup"), artists.supported],
			["receipt", t("Receipt"), tracks.supported],
			["tour", t("Tour"), canTour],
			["persona", t("Your type"), summary.supported],
			["tracks", t("Tracks"), tracks.supported],
			["albums", t("Albums"), albums.supported],
			["genres", t("Genres"), genres.supported],
			["numbers", t("Numbers"), summary.supported],
			["memory", t("Memory"), dayWin !== undefined],
		] as const
	).filter((c) => c[2]);
	const chosen = contents.some((c) => c[0] === content) ? content : (contents[0]?.[0] ?? "numbers");

	const ofDay = chosen === "memory" ? dayWin : undefined;
	const who = showName ? accountName(providerId) : undefined;
	const n = format === "wide" ? Math.min(Number(count), 5) : Number(count);

	// What each card is made of: `needs` and `also` must be there, `uses` is waited for but may fail. Waiting
	// keeps a card from changing (or printing again) while the rest of its numbers come in.
	const inputs: Record<Content, { needs: Query<object>; also?: Query<object>[]; uses: Query<object>[] }> = {
		glance: { needs: summary, also: [artists, tracks], uses: [hourly] },
		artists: { needs: artists, uses: [] },
		lineup: { needs: artists, uses: [] },
		receipt: { needs: tracks, uses: [summary] },
		persona: { needs: summary, uses: [artists, hourly, genres, habits, coverage] },
		tour: { needs: tour, uses: [] },
		tracks: { needs: tracks, uses: [] },
		albums: { needs: albums, uses: [] },
		genres: { needs: genres, uses: [coverage] },
		numbers: { needs: summary, uses: [artists, hourly, coverage] },
		memory: { needs: dayTracks, uses: [dayHours, daySummary] },
	};
	const win = ofDay ?? yearWin ?? appWindow;
	const scope = `${source}:${win.id}:${win.start}:${rank}`;
	const { needs, also = [], uses } = inputs[chosen];
	const dated = !ofDay && chosen !== "tour";
	const parts = [
		needs,
		...also,
		...uses,
		// Where the data begins or ends is part of the date on the card (an import, all time).
		...(dated && (providerId === "local" || win.id === "all-time") ? [summary] : []),
		// ListenBrainz can be days behind with a long history, and only the summary says so: no date without it.
		...(dated && providerId === "listenbrainz" ? [summary] : []),
	];
	// A style with one of its answers missing would be another style.
	const styleGap = chosen === "persona" ? styleGaps({ summary, artists, hourly, genres, habits }) : undefined;
	const lost =
		[needs, ...also, ...(dated && providerId === "listenbrainz" ? [summary] : [])].find(failedWithout) ??
		styleGap?.lost;
	// A picture stays wrong after the page has put itself right: nothing on it from another period, from
	// before an import, or from the morning while the rest is from now.
	const fit = fitOf(parts);
	const settled = fit !== "waiting" && !lost;
	const mixed = fit === "apart" || !!styleGap?.apart;
	const noOneStyle = !!styleGap?.apart;
	// The card is about the time of its main numbers: a copy from yesterday says yesterday. What else is on
	// it has to be about the same time, or it stays away.
	const { start, end } = needs.data !== undefined && needs.span ? needs.span : win;
	const cardWin = useMemo(() => ({ ...win, start, end }), [win, start, end]);
	const period = ofDay
		? periodText(ofDay)
		: yearWin && year !== null
			? String(year)
			: `${periodLabel(periodId)}${daysText(win, cardWin)}`;
	const sum = dataBeside(summary, needs);
	const topArtists = dataBeside(artists, needs);
	const topTracks = dataBeside(tracks, needs);
	const topGenres = dataBeside(genres, needs);
	const hours = dataBeside(hourly, needs);
	const style = dataBeside(habits, needs);
	// A guessed last day would go out with the picture.
	const noEnd =
		dated &&
		endUnknown(
			providerId,
			win.id,
			summary,
			needs,
			[artists, tracks, albums].filter((q) => [needs, ...also, ...uses].includes(q)).map((q) => q.data),
			["persona", "numbers", "receipt"].includes(chosen),
		);
	const { done = 0, total = 0 } = coverage.data ?? {};
	// The top genre can still become another one.
	const someGenres = coverage.supported && (coverage.data === undefined || done < total);
	// Whoever sees the picture doesn't see the note beside it.
	const lookedUp =
		done < total
			? t("Only {done} of {total} artists looked up so far", { done: num(done), total: num(total) })
			: undefined;

	// Counted by the service itself: plays can be missing, or be in there that are deleted.
	const uncounted = ofDay || chosen === "tour" ? undefined : serviceGap(summary.data?.service, provider.name);

	// Changes at midnight, while the page is open.
	const dayTitle = ofDay ? memoryTitle(ofDay.start) : "";
	const via = sourceInSentence(provider);
	const built = useMemo<Card | null>(() => {
		if (!settled) return null;
		const input: StyleInput = {
			summary: sum,
			top: topArtists?.[0],
			hourly: hours,
			genreCount: topGenres?.length,
			genres: topGenres,
			habits: style,
		};
		const persona = chosen === "persona" && !noOneStyle ? listenerPersona(input, h24) : null;
		const gap = uncounted ?? (chosen === "genres" || (persona && namesGenre(persona)) ? lookedUp : undefined);
		const from = [
			who ? `@${who}` : null,
			// There is room for one of the two.
			gap ?? (providerId === "local" && !isJoined() ? t("via Spotify export") : t("via {source}", { source: via })),
			"soundtrail.jorven.de",
		];
		const line = from.filter(Boolean).join(" · ");
		// The line starts like a sentence: "Über Spotify-Export · …", not "über".
		const footer = line.charAt(0).toLocaleUpperCase(LOCALE) + line.slice(1);
		const base = {
			kicker: periodText(cardWin, {
				firstPlayAt: summary.data?.firstPlayAt,
				// Data from last night isn't old, but its last day was yesterday.
				dataUntil: sum?.dataUntil ?? (cardWin.id === "all-time" ? undefined : sum?.lastEntryAt),
			}),
			footer,
			gap,
		};
		const ofDifferentTimes = t(
			"The numbers for this card are from different times right now. The card is back once {source} has sent them all.",
			{ source: provider.name },
		);
		if (noEnd) return { ...base, title: "", rows: [], why: ofDifferentTimes };
		if (chosen === "glance" && sum) {
			if (mixed && (!topArtists || !topTracks)) return { ...base, title: "", rows: [], why: ofDifferentTimes };
			const glance = glanceOf(sum, topArtists, topTracks, hours, h24, rank);
			return glance
				? { ...base, title: t("At a glance"), glance, colourOf: glance.artist.name }
				: { ...base, title: "", rows: [] };
		}
		if (chosen === "artists" && topArtists)
			return {
				...base,
				title: t("My top artists"),
				rows: topArtists
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, value: amount(a, rank), image: a.image, round: true })),
			};
		if (chosen === "persona" && sum) {
			if (persona) return { ...base, title: t("My listening type"), persona, colourOf: topArtists?.[0]?.name };
			// Without a single play the empty card says "pick a longer period".
			const why = noOneStyle
				? ofDifferentTimes
				: sum.plays > 0
					? (noStyle(input, cardWin, via) ?? t("Nothing to share here yet."))
					: undefined;
			return { ...base, title: "", rows: [], why };
		}
		if (chosen === "lineup" && topArtists)
			return {
				...base,
				title: t("My lineup"),
				lineup: topArtists.map((a) => a.name),
				colourOf: topArtists[0]?.name,
			};
		if (chosen === "memory" && ofDay) {
			const memory = memoryOf(dayTracks.data, dayHours.data, h24, rank);
			const kicker = periodText(ofDay);
			return memory
				? { ...base, kicker, title: dayTitle, memory, colourOf: memory.song.name }
				: { ...base, kicker, title: "", rows: [], why: t("Nothing to share here yet.") };
		}
		if (chosen === "tour" && tour.data && tourWin) {
			const twelve = tourOf(tour.data, rank);
			// Its own year: the period picked above can be shorter or longer.
			return twelve
				? {
						...base,
						kicker: periodText(tourWin, { dataUntil: tour.data.dataUntil }),
						title: t("My tour"),
						tour: twelve,
						colourOf: tourColour(twelve),
					}
				: { ...base, title: "", rows: [] };
		}
		if (chosen === "receipt" && topTracks) {
			const s = sum;
			const totals: [string, string][] = [];
			if (s) totals.push([t("Plays"), num(s.plays)]);
			const skips = skipPercent(s?.skipRate ?? 0, s?.plays ?? 0);
			if (skips > 0) totals.push([t("Voided (skips)"), t("{n}%", { n: skips })]);
			if (s?.durationMs !== undefined) totals.push([t("Time"), duration(s.durationMs)]);
			if (s?.uniqueArtists !== undefined) totals.push([t("Artists"), num(s.uniqueArtists)]);
			const now = new Date();
			return {
				...base,
				title: t("My listening receipt"),
				colourOf: topTracks[0]?.name,
				receipt: {
					...receiptItems(topTracks.slice(0, n), rank),
					totals,
					stamp: `${now.toLocaleDateString(LOCALE)} ${formatClock(now, h24)}`,
				},
			};
		}
		if (chosen === "tracks" && topTracks)
			return {
				...base,
				title: t("My top tracks"),
				rows: topTracks
					.slice(0, n)
					.map((x) => ({ rank: x.rank, name: x.name, sub: x.artistName, value: amount(x, rank), image: x.image })),
			};
		if (chosen === "albums" && albums.data)
			return {
				...base,
				title: t("My top albums"),
				rows: albums.data
					.slice(0, n)
					.map((a) => ({ rank: a.rank, name: a.name, sub: a.artistName, value: amount(a, rank), image: a.image })),
			};
		if (chosen === "genres" && topGenres)
			return {
				...base,
				title: t("My genres"),
				genres: topGenres.slice(0, n).map((g) => ({ name: g.name, share: g.share })),
			};
		if (chosen === "numbers" && sum) {
			const s = sum;
			// "0 min of music" is nothing to share, as on every other card.
			if (s.plays === 0) return { ...base, title: "", rows: [] };
			const peak = busiestHour(hours);
			const facts: [string, string][] = [];
			if (s.durationMs !== undefined) facts.push([t("Plays"), num(s.plays)]);
			if (s.uniqueArtists !== undefined) facts.push([t("Artists"), num(s.uniqueArtists)]);
			if (s.uniqueTracks !== undefined) facts.push([t("Tracks"), num(s.uniqueTracks)]);
			if (topArtists?.[0]) facts.push([t("Top artist"), topArtists[0].name]);
			if (s.topGenre && !someGenres) facts.push([t("Top genre"), genreTitle(s.topGenre.name)]);
			if (peak >= 0) facts.push([t("Busiest hour"), formatHour(peak, h24)]);
			return {
				...base,
				title: t("My listening"),
				colourOf: topArtists?.[0]?.name,
				numbers: {
					big: s.durationMs !== undefined ? duration(s.durationMs) : num(s.plays),
					bigLabel: s.durationMs !== undefined ? t("of music") : tn(s.plays, "play", "plays"),
					facts: facts.slice(0, 6),
				},
			};
		}
		return null;
	}, [
		chosen,
		n,
		cardWin,
		who,
		via,
		providerId,
		topArtists,
		topTracks,
		albums.data,
		topGenres,
		sum,
		summary.data?.firstPlayAt,
		mixed,
		provider,
		hours,
		style,
		tour.data,
		tourWin,
		ofDay,
		dayTracks.data,
		dayHours.data,
		dayTitle,
		h24,
		rank,
		settled,
		noOneStyle,
		noEnd,
		someGenres,
		lookedUp,
		uncounted,
	]);

	const slug =
		chosen === "tour" && tour.data
			? String(tour.data.year)
			: ofDay
				? dateKey(ofDay.start)
				: yearWin && year !== null
					? String(year)
					: periodId.replace("..", "-to-");
	// The same card built again (a cover lookup, a refresh in the background) stays the same object.
	const last = useRef<{ key: string; shown: Shown | null }>({ key: "", shown: null });
	const latest = useMemo<Shown | null>(() => {
		if (!built) return null;
		const shown = { what: chosen, slug, card: built };
		const key = cardKey(shown);
		if (last.current.key !== key) last.current = { key, shown };
		return last.current.shown;
	}, [built, chosen, slug]);
	// Nothing to share, or nobody knows: with an answer missing the page says that instead.
	const broken =
		lost ?? (nothingOn(latest?.card ?? null) && !mixed && sum?.plays !== 0 ? parts.find(failedWithout) : undefined);
	const failed = broken !== undefined;
	useReportBusy(!settled && !failed);
	// Until the next card is ready the last one stays up, dimmed, with its own text; it can't be shared then.
	const shown = latest ?? (failed ? null : last.current.shown);
	const card = shown?.card ?? null;
	const empty = nothingOn(card);
	const waiting = !latest;

	// Why there is no card, honestly: no longer period to pick after "All time", and imported
	// history has no genres until its artists are looked up.
	const emptyNote = card?.why ? (
		<p className="note">{card.why}</p>
	) : chosen === "genres" && providerId === "local" ? (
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
				: periodId === "all-time" || chosen === "tour"
					? t("Nothing to share here yet.")
					: t("Nothing to share for this period yet. Pick a longer period above.")}
		</p>
	);

	const motion = useMotion();
	const lite = useLite();
	/** While a video is recorded the preview shows its frames; this puts the card back. */
	const repaint = useRef<() => void>(() => {});
	const filming = useRef(false);
	// The looks that already came in piece by piece: each does so once, numbers refreshing don't start it again.
	const played = useRef(new Set<string>());
	useLayoutEffect(() => {
		const el = canvas.current;
		// A canvas starts at 300 x 150; give it the card's size before it is first seen.
		if (el && el.width === 300 && el.height === 150) [el.width, el.height] = SIZES[format];
	});
	useEffect(() => {
		const el = canvas.current;
		if (!el || !card || empty) return;
		let raf = 0;
		let stopped = false;
		let playing = false;
		let full: HTMLCanvasElement | undefined;
		const put = () => {
			if (stopped || !full || filming.current) return;
			cancelAnimationFrame(raf);
			playing = false;
			el.width = full.width;
			el.height = full.height;
			el.getContext("2d")?.drawImage(full, 0, 0);
		};
		repaint.current = put;
		// Every card is drawn off screen and copied over only if nothing newer started meanwhile.
		const paint = async () => {
			const next = await drawn(card, format, theme, pictures);
			if (stopped) return undefined;
			full = next.el;
			setCredits(pictures ? photoLine(card) : "");
			return next.box;
		};
		void (async () => {
			// Covers already on this device take a moment to decode: don't flash letter tiles for them.
			// Slower ones follow one by one, so a host that hangs never holds back the card.
			let late = false;
			const covers = pictures
				? loadPictures(pictureUrls(card), () => late && void paint().then(() => !playing && put()))
				: null;
			await within(covers, 120);
			late = true;
			const box = await paint();
			const look = `${shown?.what}|${format}|${theme}|${pictures}`;
			const comesIn = motion && !played.current.has(look) ? entrance(card, box) : undefined;
			const base = document.createElement("canvas");
			if (comesIn) await draw(base, card, format, theme, pictures, false);
			const ctx = el.getContext("2d");
			if (stopped || filming.current) return;
			if (!comesIn || !ctx) return put();
			playing = true;
			[el.width, el.height] = SIZES[format];
			const t0 = performance.now();
			const tick = () => {
				if (stopped || filming.current || !full) return;
				const p = (performance.now() - t0) / comesIn.ms;
				// Broken off right at the start (the period changed while the page opened), it may begin again.
				if (p > 0.2) played.current.add(look);
				if (p >= 1) return put();
				comesIn.frame(ctx, full, base, p);
				raf = requestAnimationFrame(tick);
			};
			tick();
		})();
		return () => {
			stopped = true;
			cancelAnimationFrame(raf);
		};
	}, [card, empty, format, theme, pictures, motion, shown?.what]);

	/** A sentence to post with the picture. */
	const caption = useMemo(() => {
		if (!card || empty) return "";
		const where = periodInside(card.kicker);
		// Every shared card says where it came from, so people who see it can make their own.
		const tail = `${card.gap ? ` ${card.gap}.` : ""} soundtrail.jorven.de #soundtrail`;
		// "1. Mia." not "1. Mia..": a name that ends the sentence may bring its own full stop.
		const stop = (x: string) => (/[.!?…]$/.test(x) ? x : `${x}.`);
		// The number stays with its name when the caption wraps.
		const item = (rank: number, name: string) => `${rank}.\u00a0${name}`;
		if (card.rows)
			return `${stop(`${card.title} (${where}): ${card.rows.map((r) => item(r.rank, r.name)).join(", ")}`)}${tail}`;
		if (card.genres)
			return `${card.title} (${where}): ${card.genres.map((g, i) => (g.share === undefined ? item(i + 1, genreTitle(g.name)) : `${genreTitle(g.name)} ${formatShare(g.share)}`)).join(", ")}.${tail}`;
		if (card.glance)
			return `${stop(`${card.title} (${where}): ${[card.glance.artist, ...card.glance.tracks].map((x) => x.name).join(" · ")}`)}${tail}`;
		if (card.persona) return `${card.title} (${where}): ${stop(card.persona.name)} ${card.persona.line}${tail}`;
		if (card.memory) return `${card.title} (${where}). ${memoryInWords(card.memory).map(stop).join(" ")}${tail}`;
		if (card.tour) return `${stop(`${card.title} (${where}): ${tourInWords(card.tour)}`)}${tail}`;
		if (card.lineup) return `${stop(`${card.title} (${where}): ${card.lineup.join(" · ")}`)}${tail}`;
		if (card.receipt)
			return `${stop(`${card.title} (${where}): ${card.receipt.items.map((it, i) => item(i + 1, it.name)).join(", ")}`)}${tail}`;
		// "This year: 54 days 8 hr of music." The title ("My listening", „Meine Musik“) would say music twice.
		if (card.numbers) return `${card.kicker}: ${card.numbers.big} ${card.numbers.bigLabel}.${tail}`;
		return "";
	}, [card, empty]);

	const fileName = shown ? `soundtrail-${shown.what}-${shown.slug}-${format}` : "";
	/** The card as it is right now, as a PNG. Drawn anew: the preview may still be printing or recording. */
	const blob = async (of: Card) => {
		if (pictures) await within(loadPictures(pictureUrls(of)), PICTURES_MS);
		const { el } = await drawn(of, format, theme, pictures);
		return new Promise<Blob>((resolve, reject) =>
			el.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
		);
	};
	const canShare =
		typeof navigator.canShare === "function" &&
		navigator.canShare({ files: [new File([], "a.png", { type: "image/png" })] });
	const exporting = useRef(false);
	const act = async (what: "share" | "copy" | "download" | "caption") => {
		if (!card || exporting.current) return;
		exporting.current = true;
		if (statusBad) setStatus("");
		const name = `${fileName}.png`;
		try {
			if (what === "caption") {
				await navigator.clipboard.writeText(caption);
				return setStatus(t("Caption copied."));
			}
			if (pictures && loadPictures(pictureUrls(card))) setStatus(t("Loading the pictures…"));
			if (what === "copy") {
				if (typeof navigator.clipboard?.write !== "function" || typeof ClipboardItem === "undefined")
					return setStatus(t("This browser can't copy images. Use Download instead."), true);
				// The promise goes straight into the ClipboardItem: Safari only allows the write
				// while the click still counts, and drawing the card can take longer than that.
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blob(card) })]);
				return setStatus(t("Image copied. Paste it where you want it."));
			}
			const b = await blob(card);
			if (what === "share") {
				await navigator.share({ files: [new File([b], name, { type: "image/png" })], text: caption });
				return setStatus("");
			}
			save(b, name);
			setStatus(t("Saved as {file}.", { file: name }));
		} catch (err) {
			const kind = (err as Error)?.name;
			// Closing the share sheet isn't an error.
			if (kind === "AbortError") return setStatus("");
			setStatus(
				what === "copy"
					? kind === "NotAllowedError"
						? t("The browser didn't allow copying. Allow access to the clipboard for this page, or use Download.")
						: t("Copying didn't work. Try again or use Download.")
					: what === "caption"
						? t("This browser can't copy text here. Select the caption and copy it by hand.")
						: t("That didn't work. Try Download."),
				true,
			);
		} finally {
			exporting.current = false;
			showStatus();
		}
	};

	const take = useRef<{ stop: AbortController; since: number }>();
	const bar = useRef<HTMLDivElement>(null);
	const statusLine = useRef<HTMLDivElement>(null);
	/** After a click on a button above it: brings the message into view where the window is too low for it. */
	const showStatus = () => requestAnimationFrame(() => statusLine.current?.scrollIntoView({ block: "nearest" }));
	/** Ends a recording and frees the button at once; whatever the recorder still delivers is dropped. */
	const endTake = () => {
		take.current?.stop.abort();
		take.current = undefined;
		filming.current = false;
		setRecording(false);
		repaint.current();
	};
	// A video belongs to the card it was made from: changing the card, or how it looks, drops it and stops a
	// recording. The choices count at once, not only when the next card is there. Late covers don't count.
	const made = `${chosen}|${scope}|${n}|${who}|${format}|${theme}|${pictures}|${cardKey(latest, false)}`;
	const wasWaiting = useRef(waiting);
	/** What you picked; the rest of `made` can also change by itself, while numbers come in. */
	const picked = `${chosen}|${source}|${periodId}|${year}|${rank}|${n}|${who}|${format}|${theme}|${pictures}`;
	const lastPicked = useRef(picked);
	/** When a change last stopped a recording. */
	const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `made` is the trigger, not an input.
	useEffect(() => {
		// The card you switched to has arrived: what the switch said stays readable.
		const arrived = wasWaiting.current && !waiting && !take.current;
		wasWaiting.current = waiting;
		const samePick = lastPicked.current === picked;
		lastPicked.current = picked;
		if (arrived) return;
		setVideo(undefined);
		if (take.current) {
			endTake();
			setStatus(t("The video was stopped because the card changed."));
			explains.current = true;
			stoppedAt.current = performance.now();
			return;
		}
		// All time learns where it begins only when its numbers are there: the card changes a second time.
		// After Back the period comes a moment after the card: that belongs to the same step, not to a new choice.
		const sameStep = performance.now() - stoppedAt.current < SAME_STEP_MS;
		if ((samePick || sameStep) && explains.current) return;
		// "Saved as …" belongs to the card that was saved.
		setStatus("");
	}, [made]);
	// Leaving the page stops it too: no file turns up on another page.
	useEffect(() => () => take.current?.stop.abort(), []);

	const [canVideo, setCanVideo] = useState(false);
	useEffect(() => {
		void canMakeVideo().then(setCanVideo);
	}, []);
	const makeVideo = async () => {
		if (!card) return;
		const mine = { stop: new AbortController(), since: performance.now() };
		const { signal } = mine.stop;
		take.current = mine;
		const text = caption;
		setVideo(undefined);
		setRecording(true);
		const loading = pictures && loadPictures(pictureUrls(card)) !== null;
		setStatus(loading ? t("Loading the pictures…") : t("Making your 5-second video…"));
		showStatus();
		let started = false;
		try {
			const { blob: v, ext } = await makeCardVideo(card, format, theme, pictures, {
				signal,
				onFrame: (frame, progress) => {
					if (!started && loading) setStatus(t("Making your 5-second video…"));
					started = true;
					if (bar.current) {
						bar.current.style.setProperty("--done", String(progress));
						bar.current.setAttribute("aria-valuenow", String(Math.round(progress * 10) * 10));
					}
					// The preview plays along, except without motion and on devices that need their time for recording.
					const el = canvas.current;
					if (!motion || lite || !el) return;
					filming.current = true;
					if (el.width !== frame.width || el.height !== frame.height)
						[el.width, el.height] = [frame.width, frame.height];
					el.getContext("2d")?.drawImage(frame, 0, 0);
				},
			});
			if (signal.aborted) return;
			endTake();
			const file = new File([v], `${fileName}.${ext}`, { type: v.type });
			// The share sheet needs a fresh tap (the one that started the recording has expired by now), so where
			// there is one you get "Share video" and "Save video"; elsewhere the file is saved right away.
			if (
				typeof navigator.share === "function" &&
				typeof navigator.canShare === "function" &&
				navigator.canShare({ files: [file] })
			) {
				setVideo({ file, caption: text });
				return setStatus(t("Your video is ready."));
			}
			save(file, file.name);
			setStatus(t("Saved as {file}.", { file: file.name }));
		} catch (err) {
			if (signal.aborted) return;
			endTake();
			setStatus(
				err instanceof VideoError && err.why === "hidden"
					? t("The video was stopped because you left the tab. Try again.")
					: t("This browser can't make the video. Use Download for a picture instead."),
				true,
			);
		}
	};
	const cancelVideo = () => {
		// The second click of a double click doesn't cancel what the first one started.
		if (!take.current || performance.now() - take.current.since < 500) return;
		endTake();
		setStatus(t("Video cancelled."));
	};

	const shareVideo = async () => {
		if (!video) return;
		if (statusBad) setStatus("");
		try {
			await navigator.share({ files: [video.file], text: video.caption });
			setStatus("");
		} catch (err) {
			// Closing the share sheet isn't an error.
			if ((err as Error)?.name === "AbortError") return setStatus("");
			setStatus(t("That didn't work. Try Save video."), true);
		}
	};
	const saveVideo = () => {
		if (!video) return;
		save(video.file, video.file.name);
		setStatus(t("Saved as {file}.", { file: video.file.name }));
	};
	const preview = useRef<HTMLDivElement>(null);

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
				{yearWin && year !== null && !ofDay && (
					<p className="muted">
						{t("Cards for all of {year}.", { year: String(year) })}{" "}
						<button type="button" className="link" onClick={leaveLink}>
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
					{chosen === "tour" && !yearWin && (
						<p className="note">
							{t(
								"The tour always covers a calendar year, here {year}. For another year, pick days in that year above.",
								{
									year: String(tour.data?.year ?? tourOfYear ?? usualYear()),
								},
							)}
						</p>
					)}
					{ofDay && (
						<p className="note">{t("This card is about {date}, whatever period is picked above.", { date: period })}</p>
					)}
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
					{chosen !== "numbers" &&
						chosen !== "glance" &&
						chosen !== "lineup" &&
						chosen !== "persona" &&
						chosen !== "tour" &&
						chosen !== "memory" &&
						!empty && (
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
					{(chosen === "artists" ||
						chosen === "glance" ||
						chosen === "tracks" ||
						chosen === "albums" ||
						chosen === "memory" ||
						accountName(providerId)) && (
						<fieldset className="check-list">
							<legend className="choice-legend">{t("Show")}</legend>
							{(chosen === "artists" ||
								chosen === "glance" ||
								chosen === "tracks" ||
								chosen === "albums" ||
								chosen === "memory") && (
								<label className="check-row">
									<input
										type="checkbox"
										checked={pictures}
										onChange={(e) => setPictures(e.target.checked ? "on" : "off")}
									/>
									{t("Pictures")}
								</label>
							)}
							{accountName(providerId) && (
								<label className="check-row">
									<input
										type="checkbox"
										checked={showName}
										onChange={(e) => setShowName(e.target.checked ? "on" : "off")}
									/>
									{t("My username")}
								</label>
							)}
						</fieldset>
					)}
					{!empty && <PrivateNote summary={(ofDay ? daySummary : chosen === "tour" ? tourSummary : summary).data} />}
					{!empty &&
						(chosen === "genres" || chosen === "persona" || (chosen === "numbers" && summary.data?.topGenre)) && (
							<LookupNote />
						)}
					{/* Nothing to share: no buttons that can't do anything. */}
					{!empty && !failed && (
						<div className="share-actions">
							{canShare && (
								<button type="button" className="btn" disabled={waiting} onClick={() => void act("share")}>
									{t("Share")}
								</button>
							)}
							<button
								type="button"
								className={canShare ? "btn-outline" : "btn"}
								disabled={waiting}
								onClick={() => void act("download")}
							>
								{t("Download")}
							</button>
							<button type="button" className="btn-outline" disabled={waiting} onClick={() => void act("copy")}>
								{t("Copy image")}
							</button>
							{canVideo && (
								// One button for both, so the keyboard focus stays where it is.
								<button
									type="button"
									className="btn-outline"
									disabled={waiting}
									onClick={() => (recording ? cancelVideo() : void makeVideo())}
								>
									{recording ? t("Cancel") : t("Video (5 s)")}
								</button>
							)}
							{video && !recording && (
								<>
									<button type="button" className="btn" onClick={() => void shareVideo()}>
										{t("Share video")}
									</button>
									<button type="button" className="btn-outline" onClick={saveVideo}>
										{t("Save video")}
									</button>
								</>
							)}
						</div>
					)}
					{/* Right under the buttons, where you are looking after a click. */}
					<div ref={statusLine} className={status ? "share-status" : "sr-only"}>
						{recording && (
							<div
								ref={bar}
								className="share-progress"
								role="progressbar"
								aria-label={t("Video progress")}
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={0}
							/>
						)}
						<p className={status ? `note ${statusBad ? "is-error" : "is-ok"}` : undefined} role="status">
							{status}
						</p>
					</div>
					{caption && (
						<div className="share-caption">
							<span className="choice-legend">{t("Caption")}</span>
							<p>{caption}</p>
							<button type="button" className="btn-outline is-small" onClick={() => void act("caption")}>
								{t("Copy caption")}
							</button>
						</div>
					)}
				</div>
				<div className="share-preview" ref={preview} tabIndex={-1} aria-busy={waiting && !failed}>
					{failed ? null : !card ? (
						// An empty drawing of the card's size takes the room the card will take.
						<canvas className="skeleton share-canvas" width={SIZES[format][0]} height={SIZES[format][1]} />
					) : empty ? (
						<div className="share-empty">{emptyNote}</div>
					) : (
						<canvas
							ref={canvas}
							className={`share-canvas is-${format}${waiting ? " is-waiting" : ""}`}
							role="img"
							aria-label={`${describe(card)}${credits && ` ${credits}`}`}
						/>
					)}
					{/* Always there, so screen readers announce the message when it comes. */}
					<div className={failed ? "note is-error" : "sr-only"} role="status">
						{broken && (
							<>
								{broken.outdated && `${t("No numbers for this period yet.")} `}
								{errorText(broken.error)}{" "}
								<button
									type="button"
									className="link"
									onClick={() => {
										// The button goes away with the message; keep the focus here.
										preview.current?.focus();
										for (const q of parts) if (failedWithout(q)) q.retry();
									}}
								>
									{t("Retry")}
								</button>
							</>
						)}
					</div>
				</div>
			</div>
		</>
	);
}
