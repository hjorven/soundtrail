/** Settings: the two lookups, and a list of every service this browser talks to and what it gets. */
import { type CSSProperties, useEffect, useReducer, useRef, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useQuery } from "../../../app/query/useQuery";
import { type ArtStatus, artStatus, searchArtAgain, watchArt } from "../../../shared/enrichment/art";
import { clearLookupResult, statsFmGenresAllowed } from "../../../shared/enrichment/artists";
import { t, tn } from "../../../shared/i18n/i18n";
import { historyFacts } from "../../../shared/providers/local/history-facts";
import { isJoined } from "../../../shared/providers/local/listens";
import { isConnected } from "../../../shared/providers/registry";
import { allArtistRecords } from "../../../shared/storage/artists";
import { num } from "../components/format";
import { GenreLookup, startLookup } from "../components/genre-lookup";
import { DATA_CHANGED, errorText } from "../data";
import { Enter } from "../fx/motion";
import { HISTORY_FACTS } from "./options";
import { Card, ConfirmButton } from "./parts";
import { type Service, useRequests } from "./requests";
import { coversSend, coversStay, genresSend } from "./sends";
import { SwitchRow } from "./switch-row";
import { deleteLookups } from "./upkeep";

function useArtStatus(): ArtStatus | undefined {
	const [status, setStatus] = useState<ArtStatus>();
	useEffect(() => {
		let live = true;
		const read = () => void artStatus().then((s) => live && setStatus(s));
		read();
		const stop = watchArt(read);
		window.addEventListener(DATA_CHANGED, read);
		return () => {
			live = false;
			stop();
			window.removeEventListener(DATA_CHANGED, read);
		};
	}, []);
	// Counts the seconds of a pause down.
	const until = status?.pause?.until;
	useEffect(() => {
		if (!until) return;
		const timer = setInterval(() => void artStatus().then(setStatus), 1000);
		return () => clearInterval(timer);
	}, [until]);
	return status;
}

/**
 * Whether this browser holds addresses of pictures: they load whatever the switches say. Undefined
 * until it is known. When it can't be read, "off" would be a promise nobody checked, so it's true.
 */
function usePicturesKept(): boolean | undefined {
	const found = useArtStatus()?.found;
	const [photos, setPhotos] = useState<boolean>();
	const facts = useQuery(HISTORY_FACTS, historyFacts, { persist: false });
	useEffect(() => {
		let live = true;
		const read = () =>
			void allArtistRecords()
				.then(
					(all) => [...all.values()].some((a) => a.imageUrl),
					() => true,
				)
				.then((yes) => live && setPhotos(yes));
		read();
		window.addEventListener(DATA_CHANGED, read);
		return () => {
			live = false;
			window.removeEventListener(DATA_CHANGED, read);
		};
	}, []);
	const parts = [found === undefined ? undefined : found > 0, photos, facts.error ? true : facts.data?.pictures];
	if (parts.includes(true)) return true;
	return parts.includes(undefined) ? undefined : false;
}

/** How far the picture search is: "still looking" and "there is none" look the same on a list. */
function PictureStatus() {
	const status = useArtStatus();
	const [asked, setAsked] = useState<number>();
	if (!status) return null;
	const { found, missing, open, pause } = status;
	const total = found + missing + open;
	if (total === 0) return null;
	const note = asked !== undefined && (asked === 0 || open > 0);
	const wait = pause && Math.max(1, Math.ceil((pause.until - Date.now()) / 1000));
	return (
		<div>
			<p className="note">
				{tn(total, "{found} of {n} picture found.", "{found} of {n} pictures found.", num(total)).replace(
					"{found}",
					num(found),
				)}
				{missing > 0 && ` ${tn(missing, "{n} doesn't exist.", "{n} don't exist.", num(missing))}`}
				{open > 0 && ` ${tn(open, "{n} is still open.", "{n} are still open.", num(open))}`}{" "}
				{missing + open > 0 && (
					<button type="button" className="link" onClick={() => void searchArtAgain().then(setAsked)}>
						{t("Search again")}
					</button>
				)}
				{pause && (
					<span className="block">
						{t("{service} needs a break. The search goes on in {n} s.", { service: pause.service, n: wait ?? 1 })}
					</span>
				)}
			</p>
			<p className={note ? "note" : "sr-only"} role="status">
				{note &&
					(asked > 0
						? tn(asked, "Searching for {n} picture again.", "Searching for {n} pictures again.", num(asked))
						: t("They are searched for again as soon as a page shows them."))}
			</p>
		</div>
	);
}

interface Stop {
	id: Service;
	name: string;
	/** Undefined while it isn't known yet: then nothing is claimed. */
	on: boolean | undefined;
	/** Instead of "On" or "Off". */
	state?: string;
	gets: string;
}

function stops(
	covers: boolean,
	genres: boolean,
	kept: boolean | undefined,
	asked: ReturnType<typeof useRequests>,
): Stop[] {
	const statsfm = isConnected("statsfm");
	const listenbrainz = isConnected("listenbrainz");
	const charts = !!asked.statsfm;
	return [
		{
			id: "spotify",
			name: "Spotify",
			on: covers,
			gets: t("Ids of songs without a cover."),
		},
		{
			id: "musicbrainz",
			name: t("MusicBrainz and Cover Art Archive"),
			on: covers,
			gets: t("Names of songs, albums and artists without a picture, then the id of the album found."),
		},
		{
			id: "wikimedia",
			name: t("Wikidata and Wikimedia Commons"),
			on: covers,
			gets: t("The id of an artist and the file name of the photo."),
		},
		{
			id: "statsfm",
			name: "stats.fm",
			on: genres || charts,
			// The charts are public: they are asked for without an account and without the lookup.
			state: genres ? undefined : t("Only on World charts"),
			gets: [
				t("Names of your artists, for genres and photos."),
				statsfm && t("Your stats.fm username, the period you look at and your time zone."),
				t("On World charts, which chart you open."),
			]
				.filter(Boolean)
				.join(" "),
		},
		{
			id: "listenbrainz",
			name: "ListenBrainz",
			on: listenbrainz || !!asked.listenbrainz,
			// Compare asks for the other person's stats without an account of your own.
			state: listenbrainz ? undefined : t("Only on Compare"),
			gets: [
				t("Your username there and the period you look at. On Compare, the username you enter."),
				isJoined() && t("For one history from both it is asked for all your plays."),
			]
				.filter(Boolean)
				.join(" "),
		},
		{
			id: "lastfm",
			name: "Last.fm",
			on: isConnected("lastfm"),
			gets: t("Your username there, your API key and the period you look at."),
		},
		{
			id: "pictures",
			name: t("Picture servers of these services"),
			// The genre lookup brings artist photos along.
			on: covers || genres || charts || listenbrainz || isConnected("lastfm") || kept,
			gets: [
				t("The address of every picture you see."),
				!covers && kept && t("Pictures already found or brought along by an import still load."),
			]
				.filter(Boolean)
				.join(" "),
		},
	];
}

/** The dot runs down the list once a visit. */
let shown = false;

/** The brand's trail as a list: it starts at this browser, a filled stop gets something, an empty one doesn't. */
function Trail({ covers, genres }: { covers: boolean; genres: boolean }) {
	const requests = useRequests();
	const kept = usePicturesKept();
	const [again] = useState(shown);
	useEffect(
		() => () => {
			shown = true;
		},
		[],
	);
	const items = (
		<>
			<li className="out-here">{t("This browser")}</li>
			{stops(covers, genres, kept, requests).map((s, i) => {
				const n = requests[s.id] ?? 0;
				return (
					<li key={s.id} className={s.on ? "is-on" : undefined} style={{ "--i": i + 1 } as CSSProperties}>
						<span className="out-name">
							<strong>{s.name}</strong>{" "}
							<span className="muted small">
								{[
									s.state ?? (s.on === undefined ? "" : s.on ? t("On") : t("Off")),
									n > 0 && tn(n, "{n} request this visit", "{n} requests this visit", num(n)),
								]
									.filter(Boolean)
									.join(", ")}
							</span>
						</span>
						<span className="muted small block">{s.gets}</span>
					</li>
				);
			})}
		</>
	);
	return again ? (
		<ol className="out">{items}</ol>
	) : (
		<Enter as="ol" className="out" hold={1600}>
			{items}
		</Enter>
	);
}

export function OutboundCard() {
	const [genres, setGenres] = useSetting("genresViaStatsFm");
	const [covers, setCovers] = useSetting("coverLookup");
	const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
	// Accounts connected or left in another tab.
	const [, drawAgain] = useReducer((n: number) => n + 1, 0);
	useEffect(() => {
		window.addEventListener("storage", drawAgain);
		return () => window.removeEventListener("storage", drawAgain);
	}, []);
	const forced = isConnected("statsfm");
	const status = useRef<HTMLParagraphElement>(null);
	useEffect(() => clearLookupResult, []);
	return (
		<Card
			title={t("What leaves this device")}
			description={t("Your Spotify export is never uploaded. Only this goes out, straight from your browser.")}
		>
			{/* One entry each, so the line below it stays under the progress and the result. */}
			<div className="option">
				<div className="progress-wrap">
					<SwitchRow
						label={t("Look up genres for your Spotify export")}
						hint={forced ? t("On, because stats.fm is connected.") : genresSend()}
						checked={genres || forced}
						disabled={forced}
						onChange={(v) => {
							setGenres(v);
							// Switching off ends a running lookup by itself.
							if (v) startLookup();
						}}
					/>
					<GenreLookup settings />
				</div>
			</div>
			<div className="option">
				<div className="progress-wrap">
					<SwitchRow
						label={t("Load covers and artist photos")}
						hint={`${coversSend(genres || forced)} ${coversStay()}`}
						checked={covers}
						onChange={setCovers}
					/>
					{covers && <PictureStatus />}
				</div>
			</div>
			<Trail covers={covers} genres={statsFmGenresAllowed()} />
			<p className="muted small">
				{t("Every service also sees your IP address, as any website does. The requests are counted by your browser.")}
			</p>
			<div className="danger-zone">
				<div className="source-row">
					<span className="source-text">
						{t("Delete what was looked up")}
						<span className="muted small block">
							{t("Genres and picture addresses. What is switched on is looked up again when a page needs it.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Delete")}
						confirm={t("Delete the genres and pictures found so far?")}
						onConfirm={async () => {
							try {
								await deleteLookups();
								setMsg({ ok: true, text: t("Genres and pictures are deleted from this browser.") });
							} catch (err) {
								setMsg({ ok: false, text: errorText(err) });
							}
							requestAnimationFrame(() => {
								status.current?.scrollIntoView({ block: "nearest" });
							});
						}}
					/>
				</div>
			</div>
			<p ref={status} className={msg ? `note${msg.ok ? "" : " is-error"}` : "sr-only"} role="status">
				{msg?.text}
			</p>
		</Card>
	);
}
