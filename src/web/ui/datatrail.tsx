/**
 * "Data trail": what Spotify's export says about you besides the music.
 * Every entry also holds the device, the country, the IP address, why the
 * play started and why it stopped. The numbers come from data-trail.ts.
 *
 * Decisions:
 * - The name. "Data trail" is what people call the traces they leave, and
 *   it is the product name turned around: Soundtrail draws the trail of your
 *   music, this page draws the one you left behind while listening.
 * - It is the file talking, not Soundtrail guessing. Every number is a count
 *   of what stands in the export; where a label is our reading of one of
 *   Spotify's codes, the table next to the chart shows the code itself.
 * - Private by default. IP addresses are cut before anything is saved and
 *   shown cut; nothing is looked up; plays from private sessions are counted,
 *   their titles only appear when you ask for them. No share card.
 * - One showpiece: a single play, printed field by field as a trail of dots
 *   that ends in the Mint ring ("this one": you). It plays once and again
 *   when you ask for another entry. Everything else is a short entrance.
 * - The page doesn't follow the period chips: the point is the whole file.
 */
import { Children, type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useSetting } from "../../app/hooks/useSetting";
import { useApp } from "../../app/state";
import { LANG, LOCALE, t, tn } from "../../shared/i18n/i18n";
import type {
	DataTrail,
	DeviceFamily,
	TrailDevice,
	TrailEntry,
	TrailJourney,
	TrailTrack,
} from "../../shared/io/data-trail";
import { readableModel } from "../../shared/io/device-names";
import { demoDataTrail } from "../../shared/providers/demo/demo-trail";
import { loadDataTrail } from "../../shared/storage/data-trail";
import { focusHeading } from "./a11y";
import { Busy, SrOnly } from "./components/basics";
import { ChartFigure } from "./components/charts";
import { duration, num } from "./components/format";
import { Icon } from "./components/icons";
import { mouseMoved, useRowReadout } from "./components/readout";
import { TileShapes } from "./components/shapes";
import { DATA_CHANGED } from "./data";
import { Enter, haptic, useMotion } from "./fx/motion";
import { frameFor, needsTrip, onMap, viewsOf } from "./map-camera";
import { freshStrike, pluck } from "./sound";
import { useImport } from "./sources/import";
import { ImportProgressBar, ImportReport, toneClass } from "./sources/import-report";
import { usePlayCount } from "./sources/play-count";
import { Tile } from "./views/shared";
import { soleWinner } from "./winner";
import { type MapTrip, WorldMap } from "./worldmap";

/* ---------------- words ---------------- */

const dayFmt = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "numeric" });
const STAMP: Intl.DateTimeFormatOptions = {
	weekday: "short",
	day: "numeric",
	month: "short",
	year: "numeric",
	// "1:12:28 PM", not "01:12:28 PM"; German keeps its two digits anyway.
	hour: "numeric",
	minute: "2-digit",
	second: "2-digit",
};
const stampFmt = new Intl.DateTimeFormat(LOCALE, { ...STAMP, hourCycle: LANG === "de" ? "h23" : "h12" });
/** With "24-hour clock" on in Settings, "13:12:28" in English too. */
const stamp24Fmt = new Intl.DateTimeFormat(LOCALE, { ...STAMP, hourCycle: "h23" });
const day = (ts: number) => dayFmt.format(ts);
/** "Oct 15 – 24, 2026" where the browser can write a range, both dates in full where it can't. */
function range(fmt: Intl.DateTimeFormat, from: number, to: number): string {
	try {
		return fmt.formatRange(from, to);
	} catch {
		const a = fmt.format(from);
		const b = fmt.format(to);
		return a === b ? a : `${a} – ${b}`;
	}
}
const days = (from: number, to: number) => range(dayFmt, from, to);
const months = (from: number, to: number) => range(monthFmt, from, to);

let regions: Intl.DisplayNames | undefined;
try {
	regions = new Intl.DisplayNames([LOCALE], { type: "region" });
} catch {
	// very old browsers: country codes stay codes
}
function countryName(code: string): string {
	try {
		return regions?.of(code) ?? code;
	} catch {
		return code;
	}
}

/** A share in whole percent; one that rounds to nothing or to everything, but isn't, says so. */
function percent(part: number, whole: number): string {
	const p = whole > 0 ? Math.round((part / whole) * 100) : 0;
	if (p === 100 && part < whole) return t("over 99%");
	return p === 0 && part > 0 ? t("under 1%") : t("{n}%", { n: p });
}

/** "3 min 19 s": an entry holds milliseconds, so the card is exact too. */
function clock(ms: number): string {
	const s = Math.round(ms / 1000);
	return s < 60 ? t("{s} s", { s }) : t("{m} min {s} s", { m: num(Math.floor(s / 60)), s: s % 60 });
}

const LEAD = t(
	"Every play in Spotify's file comes with more than the song: where you were, on which device, from which IP address, and why it started and stopped. This is your file, read in this browser.",
);

/** The address as it is kept: the start stays, the rest is covered. */
const maskIp = (prefix: string, v6: boolean) => (v6 ? `${prefix}:••••:…` : `${prefix}.•••.•••`);

const FAMILY: Record<DeviceFamily, string> = {
	android: t("Android device"),
	ios: t("iPhone or iPad"),
	windows: t("Windows computer"),
	mac: t("Mac"),
	linux: t("Linux computer"),
	web: t("Web player"),
	playstation: "PlayStation",
	xbox: "Xbox",
	tv: t("TV"),
	cast: "Chromecast",
	speaker: t("Speaker"),
	car: t("Car"),
	watch: t("Watch"),
	unknown: t("Not recorded"),
	other: t("Other device"),
};

function deviceName(d: TrailDevice): string {
	return d.model ? readableModel(d.model) : FAMILY[d.family];
}

function deviceDetail(d: TrailDevice): string {
	return [d.model ? FAMILY[d.family] : null, d.systems.join(", ")].filter(Boolean).join(" · ");
}

/** The model as the file has it, where the page shows a name people know instead. */
const deviceCode = (d: TrailDevice) => (d.model && deviceName(d) !== d.model ? d.model : null);

/** Soundtrail's reading of Spotify's reason codes. An unknown code is shown as it is. */
const STARTS: Record<string, string> = {
	trackdone: t("The track before ended"),
	fwdbtn: t("You pressed next"),
	backbtn: t("You pressed back"),
	clickrow: t("You picked it from a list"),
	playbtn: t("You pressed play"),
	appload: t("The app started"),
	remote: t("Another device started it"),
	trackerror: t("The track before failed"),
	uriopen: t("You opened a link"),
	"switched-to-video": t("You switched to the video"),
	"switched-to-audio": t("You switched to audio"),
	unknown: t("Not recorded"),
};
const ENDS: Record<string, string> = {
	trackdone: t("It played to the end"),
	fwdbtn: t("You pressed next"),
	backbtn: t("You pressed back"),
	endplay: t("Playback stopped"),
	logout: t("The session ended"),
	"unexpected-exit": t("The app quit unexpectedly"),
	"unexpected-exit-while-paused": t("The app quit while paused"),
	remote: t("Another device took over"),
	trackerror: t("Playback failed"),
	clickrow: t("You picked another track"),
	"switched-to-video": t("You switched to the video"),
	"switched-to-audio": t("You switched to audio"),
	unknown: t("Not recorded"),
};

/** What each field holds, after Spotify's own read-me file. */
const FIELDS: Record<string, string> = {
	ts: t("When the play stopped"),
	username: t("Your Spotify username"),
	platform: t("The device or system it played on"),
	ms_played: t("How long it played, in milliseconds"),
	conn_country: t("The country you were connected from"),
	ip_addr: t("The IP address you were connected from"),
	ip_addr_decrypted: t("The IP address you were connected from"),
	user_agent_decrypted: t("The browser or app that played it"),
	master_metadata_track_name: t("Track"),
	master_metadata_album_artist_name: t("Artist"),
	master_metadata_album_album_name: t("Album"),
	spotify_track_uri: t("Spotify's id for the track"),
	episode_name: t("Podcast episode"),
	episode_show_name: t("Podcast show"),
	spotify_episode_uri: t("Spotify's id for the episode"),
	audiobook_title: t("Audiobook"),
	audiobook_uri: t("Spotify's id for the audiobook"),
	audiobook_chapter_uri: t("Spotify's id for the chapter"),
	audiobook_chapter_title: t("Audiobook chapter"),
	reason_start: t("Why the play started"),
	reason_end: t("Why the play ended"),
	shuffle: t("Whether shuffle was on"),
	skipped: t("Whether you skipped it"),
	offline: t("Whether it played offline"),
	offline_timestamp: t("When offline mode was used"),
	incognito_mode: t("Whether it was a private session"),
};
const FIELD_ORDER = Object.keys(FIELDS);

const yesNo = (v: boolean | null) => (v === null ? t("Not recorded") : v ? t("Yes") : t("No"));

/* ---------------- loading ---------------- */

type Loaded = { status: "loading" } | { status: "none" } | { status: "ready"; trail: DataTrail };

/** The saved trail, or the made-up one while the sample data is on. Reloads after an import or a delete. */
function useDataTrail(demo: boolean): Loaded {
	const [state, setState] = useState<Loaded>({ status: "loading" });
	useEffect(() => {
		let live = true;
		const load = () =>
			void (demo ? demoDataTrail() : loadDataTrail()).then(
				(trail) => live && setState(trail ? { status: "ready", trail } : { status: "none" }),
				() => live && setState({ status: "none" }),
			);
		load();
		window.addEventListener(DATA_CHANGED, load);
		return () => {
			live = false;
			window.removeEventListener(DATA_CHANGED, load);
		};
	}, [demo]);
	return state;
}

/** True once a quarter of the element is in view, or as much of it as fits the window; stays true. */
function useSeen<T extends Element>(): [React.RefObject<T>, boolean] {
	const ref = useRef<T>(null);
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (!el || seen) return;
		if (!("IntersectionObserver" in window)) return setSeen(true);
		const io = new IntersectionObserver(
			(entries) => {
				const half = window.innerHeight / 2;
				if (entries.some((e) => e.intersectionRatio >= 0.25 || e.intersectionRect.height >= half)) {
					io.disconnect();
					setSeen(true);
				}
			},
			{ threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.25] },
		);
		io.observe(el);
		return () => io.disconnect();
	}, [seen]);
	return [ref, seen];
}

/** The element's width in pixels, 0 until it is measured. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
	const ref = useRef<T>(null);
	const [width, setWidth] = useState(0);
	useEffect(() => {
		const el = ref.current;
		if (!el || !("ResizeObserver" in window)) return;
		const ro = new ResizeObserver(() => setWidth(el.clientWidth));
		ro.observe(el);
		return () => ro.disconnect();
	}, []);
	return [ref, width];
}

/** Tiles in full rows, as on the home page: the last one takes the room that would stay empty. */
function Tiles({ children }: { children: ReactNode }) {
	const list = Children.toArray(children);
	// The main tile is two columns wide.
	const slots = list.length + (list.some((x) => typeof x === "object" && "props" in x && x.props.main) ? 1 : 0);
	return (
		<div className={`stats fill4-${(4 - (slots % 4)) % 4} fill3-${(3 - (slots % 3)) % 3} fill2-${slots % 2}`}>
			{list}
		</div>
	);
}

/* ---------------- one play (the showpiece) ---------------- */

/**
 * One entry of the file, field by field. The dots down the left are the
 * logo's trail: one dot per thing Spotify wrote down, and the Mint ring at
 * the end is where they all lead. Lines print one after the other, the way
 * the receipt does, in about two seconds; with motion off they are all there.
 * The big number beside them is the card in one line: how much was noted
 * for how little music.
 */
function OnePlay({ trail }: { trail: DataTrail }) {
	const [index, setIndex] = useState(0);
	const [ref, seen] = useSeen<HTMLDivElement>();
	const [h24] = useSetting("use24HourTime");
	const list = trail.samples;
	if (list.length === 0) return null;
	const i = index % list.length;
	const e: TrailEntry = list[i];
	const device = trail.devices[e.device];
	const what = e.kind === "episode" ? t("Podcast episode") : e.kind === "audiobook" ? t("Audiobook") : t("Track");
	const rows: [string, string, ReactNode][] = [
		[t("Stopped at"), "ts", (h24 ? stamp24Fmt : stampFmt).format(e.ts)],
		[
			what,
			e.kind === "track" ? "master_metadata_track_name" : e.kind === "episode" ? "episode_name" : "audiobook_title",
			<>
				{e.title}
				{e.by && <span className="dt-by"> · {e.by}</span>}
			</>,
		],
		[t("Played for"), "ms_played", `${clock(e.ms)} (${num(e.ms)} ms)`],
		[
			t("Device"),
			"platform",
			device ? [deviceName(device), deviceDetail(device)].filter(Boolean).join(" · ") : t("Not recorded"),
		],
		[t("Country"), "conn_country", e.country ? countryName(e.country) : t("Not recorded")],
		[t("IP address"), "ip_addr", maskIp(e.ip, e.ipV6)],
		[t("Why it started"), "reason_start", STARTS[e.reasonStart] ?? (e.reasonStart || t("Not recorded"))],
		[t("Why it ended"), "reason_end", ENDS[e.reasonEnd] ?? (e.reasonEnd || t("Not recorded"))],
		[t("Shuffle"), "shuffle", e.shuffle === null ? t("Not recorded") : e.shuffle ? t("On") : t("Off")],
		[t("Skipped"), "skipped", yesNo(e.skipped)],
		[t("Offline"), "offline", yesNo(e.offline)],
		[t("Private session"), "incognito_mode", t("No")],
	];
	return (
		<section className="panel dt-play" aria-labelledby="dt-play-title">
			<div className="panel-head">
				<h2 id="dt-play-title">{t("One play, the way Spotify kept it")}</h2>
				<span className="panel-aside" role="status">
					{t("Entry {n} of {m}", { n: i + 1, m: list.length })}
				</span>
			</div>
			<div ref={ref} className={`dt-entry ${seen ? "is-in" : "is-wait"}`}>
				<div key={i} className="dt-entry-body">
					<dl className="dt-lines">
						{rows.map(([label, field, value], n) => (
							<div key={field} className="dt-line" style={{ "--i": n } as CSSProperties}>
								<dt>
									{label}
									<code>{field}</code>
								</dt>
								<dd>{value}</dd>
							</div>
						))}
						<div className="dt-line is-you" style={{ "--i": rows.length } as CSSProperties}>
							<dt>{t("Filed under")}</dt>
							<dd>{t("Your account")}</dd>
						</div>
					</dl>
					{/* The sum of the card, said once the last line is there. */}
					<p className="dt-sum" style={{ "--i": rows.length + 1 } as CSSProperties}>
						<span className="dt-sum-n">{rows.length}</span>
						<span className="dt-sum-text">
							{t("details kept for one play of {time}", { time: clock(e.ms).replace(/ /g, "\u00a0") })}
						</span>
					</p>
				</div>
			</div>
			<div className="dt-play-foot">
				{list.length > 1 && (
					<button
						type="button"
						className="btn-outline is-small"
						onClick={() => {
							haptic();
							setIndex(i + 1);
						}}
					>
						{t("Another entry")}
					</button>
				)}
				<p className="muted small">
					{t("Spotify's file has the whole address. Soundtrail cut it before keeping anything.")}
				</p>
			</div>
		</section>
	);
}

/* ---------------- charts ---------------- */

/** Lying bars with room for a name: countries, networks, reasons. Same marks and motion as the weekday bars. */
function NamedBars({
	items,
	hold = 1300,
}: {
	items: { key: string; label: string; value: number; text: string; tip: string }[];
	hold?: number;
}) {
	const max = Math.max(1, ...items.map((x) => x.value));
	const top = soleWinner(items.map((x) => x.value));
	const read = useRowReadout({
		count: items.length,
		rest: 0,
		top,
		tip: (i) => items[i]?.tip ?? "",
		height: (i) => items[i].value / max,
		row: ".hbar-row",
		track: ".hbar-track",
		bar: ".hbar",
		end: (i) => items[i].value / max,
	});
	return (
		<div className="readout" ref={read.ref} {...read.bind}>
			<Enter className="hbars dt-bars" aria-hidden="true" hold={hold}>
				{items.map((x, i) => (
					<div key={x.key} className={`hbar-row${i === read.index ? " is-read" : ""}`} data-tip={x.tip}>
						<span className="hbar-label">{x.label}</span>
						<span className="hbar-track">
							<span
								className={`hbar${i === top ? " is-peak" : ""}`}
								style={{ width: `${(x.value / max) * 100}%`, "--i": i } as CSSProperties}
							/>
							{i === read.index && <span className="read-ring" style={{ "--at": x.value / max } as CSSProperties} />}
						</span>
						<span className="hbar-value">{x.text}</span>
					</div>
				))}
			</Enter>
			{read.value}
		</div>
	);
}

const plays = (n: number) => tn(n, "1 play", "{n} plays", num(n));

/** Under a chart that shows the first few: how many rows only the table has. */
function MoreInTable({ n }: { n: number }) {
	if (n <= 0) return null;
	return <p className="note">{tn(n, "{n} more is in the table.", "{n} more are in the table.", num(n))}</p>;
}

/** A share with one decimal below ten percent, where 2.4% and 0.6% tell two trips apart. */
const shareFmt = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });
const shareBigFmt = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 0 });
function share(part: number, whole: number): string {
	const p = whole > 0 ? part / whole : 0;
	if (p > 0 && p < 0.0005) return t("under 0.1%");
	if (p >= 0.995 && p < 1) return t("over 99%");
	return (p >= 0.1 ? shareBigFmt : shareFmt).format(p);
}

/** "Antarctica is not on the map.", or nothing when all of them are. */
function offMap(codes: string[]): string {
	const names = codes.filter((c) => !onMap(c)).map(countryName);
	if (names.length === 0) return "";
	return names.length === 1
		? t("{country} is not on the map.", { country: names[0] })
		: t("{countries} are not on the map.", { countries: names.join(", ") });
}

/** Countries beside the map before "Show all". */
const SHORT_PLACES = 6;

/** Where home was when a journey began. */
function homeAt(trail: DataTrail, ts: number): string | null {
	const homes = trail.homes ?? [];
	let code = homes[0]?.code ?? trail.home;
	for (const h of homes) if (h.from <= ts) code = h.code;
	return code;
}

/** Brings the map back into the window when less than `part` of it shows; what was picked is on it. */
function showMap(el: HTMLElement | null, part: number, motion: boolean): void {
	const box = el?.getBoundingClientRect();
	if (!el || !box) return;
	// 72 px: the sticky bar, as in scroll-padding-top.
	const seen = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 72);
	if (seen < box.height * part) el.scrollIntoView({ block: "center", behavior: motion ? "smooth" : "auto" });
}

/**
 * The map and the journeys, which show themselves on it. One thing at a time:
 * picking a journey puts the picked country away, and the other way round.
 */
function Places({ trail }: { trail: DataTrail }) {
	const map = useRef<HTMLDivElement>(null);
	const motion = useMotion();
	const [picked, setPicked] = useState<number | null>(null);
	const journey = trail.journeys.find((j) => j.from === picked) ?? null;
	return (
		<>
			<Countries trail={trail} journey={journey} onLeave={() => setPicked(null)} mapRef={map} />
			<Journeys
				trail={trail}
				picked={journey}
				onPick={(j) => {
					haptic();
					if (j === journey) return setPicked(null);
					setPicked(j.from);
					showMap(map.current, 1, motion);
				}}
			/>
		</>
	);
}

/**
 * The countries on a map, the one with most plays in Mint, and the first few
 * beside it with their share. Pointing at either lifts the country in both;
 * picking one (click, tap, Enter) keeps it lifted, and the map goes there
 * where it can't be made out from here.
 *
 * The map starts on the countries that count, so a single play over a VPN
 * doesn't shrink home to a speck. The line under it says what is left out,
 * with the button to see it; that line is always there, so nothing jumps.
 */
function Countries({
	trail,
	journey,
	onLeave,
	mapRef,
}: {
	trail: DataTrail;
	journey: TrailJourney | null;
	/** The map stops showing the journey. */
	onLeave: () => void;
	mapRef: React.RefObject<HTMLDivElement>;
}) {
	const [hover, setHover] = useState<string | null>(null);
	const [picked, setPicked] = useState<string | null>(null);
	const [wide, setWide] = useState(false);
	/** The country the map went to, because it was picked in the list. */
	const [visited, setVisited] = useState<string | null>(null);
	const [all, setAll] = useState(false);
	const [chart, width] = useWidth<HTMLDivElement>();
	const motion = useMotion();
	const list = trail.countries;
	const total = list.reduce((sum, c) => sum + c.plays, 0);
	const top = soleWinner(list.map((c) => c.plays));
	const items = useMemo(
		() =>
			list.map((c) => ({
				code: c.code,
				plays: c.plays,
				label: countryName(c.code),
				detail: `${share(c.plays, total)} · ${plays(c.plays)}`,
			})),
		[list, total],
	);
	const views = useMemo(() => viewsOf(list), [list]);
	const trip = useMemo<MapTrip | null>(() => {
		if (!journey) return null;
		const home = homeAt(trail, journey.from);
		const codes = [...new Set(home ? [home, ...journey.stops] : journey.stops)];
		return { id: journey.from, codes: codes.filter(onMap) };
	}, [trail, journey]);
	const base = wide ? views.all : views.near;
	const frame = useMemo(
		() => (trip ? frameFor(trip.codes) : visited ? frameFor([visited]) : base),
		[trip, visited, base],
	);

	useEffect(() => {
		if (!journey) return;
		setPicked(null);
		setVisited(null);
	}, [journey]);
	// Escape puts everything back; a press elsewhere on the page only the card, the map stays where it is.
	const open = picked !== null || journey !== null;
	useEffect(() => {
		if (!open) return;
		const key = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			setHover(null);
			setPicked(null);
			setVisited(null);
			onLeave();
		};
		const press = (e: PointerEvent) => {
			const own = mapRef.current?.closest("figure");
			if (!own?.contains(e.target as Node)) setPicked(null);
		};
		document.addEventListener("keydown", key);
		document.addEventListener("pointerdown", press);
		return () => {
			document.removeEventListener("keydown", key);
			document.removeEventListener("pointerdown", press);
		};
	}, [open, onLeave, mapRef]);

	// The country that sounded last: a mouse hears it on the way in, a finger or a key when it picks.
	const heard = useRef<string | null>(null);
	const note = (code: string) => {
		if (heard.current === code) return;
		heard.current = code;
		const i = list.findIndex((c) => c.code === code);
		if (i >= 0 && freshStrike(`country ${code}`)) pluck(list[i].plays / Math.max(1, list[0].plays), i === top);
	};
	// Put away, however: picking it again sounds again.
	useEffect(() => {
		if (picked === null) heard.current = null;
	}, [picked]);
	const point = (code: string | null) => {
		setHover(code);
		if (code) note(code);
		else heard.current = null;
	};

	if (list.length === 0) return null;
	const shown = all ? items : items.slice(0, SHORT_PLACES);
	const away = trip !== null || visited !== null || wide;
	const pick = (code: string) => {
		onLeave();
		if (code === picked) {
			setPicked(null);
			setVisited(null);
			return;
		}
		note(code);
		setPicked(code);
		setVisited(needsTrip(base, code) ? code : null);
		// Half of it will do: the list stays under the finger while the map is in sight.
		if (onMap(code)) showMap(mapRef.current, 0.5, motion);
	};
	const back = () => {
		// Without anything outside the first view the button goes with this press.
		if (views.outside.length === 0) focusHeading(mapRef.current?.closest("figure"));
		setPicked(null);
		setVisited(null);
		setWide(false);
		onLeave();
	};
	const one = items.find((c) => c.code === (picked ?? visited));
	const status = journey
		? [`${days(journey.from, journey.to)} · ${journey.stops.map(countryName).join(", ")}`, offMap(journey.stops)]
				.filter(Boolean)
				.join(". ")
		: one && !onMap(one.code)
			? offMap([one.code])
			: one
				? `${one.label} · ${one.detail}`
				: wide
					? t("All countries you played from.")
					: views.outside.length > 0
						? tn(
								views.outside.length,
								"{n} more country lies outside.",
								"{n} more countries lie outside.",
								num(views.outside.length),
							)
						: t("Pick a country to find it on the map.");
	return (
		<ChartFigure
			level={2}
			title={t("Countries")}
			summary={tn(list.length, "{n} country", "{n} countries", num(list.length))}
			head={[t("Country"), t("Plays")]}
			rows={list.map((c) => [
				countryName(c.code),
				`${share(c.plays, total)} · ${num(c.plays)} · ${tn(c.days, "{n} day", "{n} days", num(c.days))} · ${days(c.first, c.last)}`,
			])}
		>
			<div className="cal-layout">
				<div ref={chart} className="dt-chart">
					<div ref={mapRef}>
						<Enter className="dt-map" hold={1400}>
							<WorldMap
								countries={items}
								top={list[top]?.code ?? null}
								name={countryName}
								none={t("No plays from here")}
								frame={frame}
								width={width}
								trip={trip}
								lifted={hover ?? picked}
								onHover={point}
								onPick={(code) => {
									if (code && code !== picked) note(code);
									setPicked(code === picked ? null : code);
								}}
							/>
						</Enter>
					</div>
					<div className="dt-map-foot">
						<p role="status">{status}</p>
						{(away || views.outside.length > 0) && (
							<button type="button" className="btn-outline is-small" onClick={away ? back : () => setWide(true)}>
								{away ? t("Main view") : t("All countries")}
							</button>
						)}
					</div>
					<p className="note">
						{t(
							"Spotify takes the country from your connection. A VPN or roaming shows up as the country it runs through.",
						)}
					</p>
				</div>
				<div className="dt-places-wrap">
					<ol className="dt-places">
						{shown.map((c, i) => (
							<li key={c.code}>
								<button
									type="button"
									className={`dt-place${i === top ? " is-top" : ""}${(hover ?? picked) === c.code ? " is-on" : ""}`}
									aria-pressed={picked === c.code}
									onClick={() => pick(c.code)}
									onPointerMove={(e) => mouseMoved(e) && hover !== c.code && point(c.code)}
									onPointerLeave={(e) => e.pointerType === "mouse" && point(null)}
									onFocus={(e) => e.target.matches(":focus-visible") && setHover(c.code)}
									onBlur={() => setHover(null)}
								>
									<span className="dt-place-dot" aria-hidden="true" />
									<span className="dt-place-name">{c.label}</span>
									<span className="dt-place-share">{share(c.plays, total)}</span>
								</button>
							</li>
						))}
					</ol>
					{items.length > SHORT_PLACES && (
						<button type="button" className="text-link chart-toggle" aria-expanded={all} onClick={() => setAll(!all)}>
							<Icon name="chevronDown" size={16} />
							{all ? t("Show fewer") : t("Show all {n}", { n: num(items.length) })}
						</button>
					)}
				</div>
			</div>
		</ChartFigure>
	);
}

/**
 * Stretches away from home, each one a short trail: a dot per country in
 * the order it first showed up. The text carries everything; the dots are
 * the picture. Pick one and the map above shows it.
 */
function Journeys({
	trail,
	picked,
	onPick,
}: {
	trail: DataTrail;
	picked: TrailJourney | null;
	onPick: (j: TrailJourney) => void;
}) {
	const [all, setAll] = useState(false);
	const list = trail.journeys;
	const homes = trail.homes ?? [];
	const moved = homes.length > 1;
	if (!trail.home || (list.length === 0 && !moved)) return null;
	const short = 5;
	const shown = all ? list : list.slice(0, short);
	// One step per country, and no more than 16 steps of delay: a long journey must not stretch the entrance.
	let dot = 0;
	const line = (j: TrailJourney) => {
		const names = j.stops.map(countryName);
		const about = (
			<>
				<span className="dt-stops">
					{names.map((name, n) => (
						<span key={name} className="dt-stop" style={{ "--i": Math.min(dot++, 16) } as CSSProperties}>
							{n > 0 && <span className="dt-leg" aria-hidden="true" />}
							<span className="dt-dot" aria-hidden="true" />
							{name}
							{n < names.length - 1 && <SrOnly>, </SrOnly>}
						</span>
					))}
					{j.stopCount > j.stops.length && (
						<span className="dt-stop is-more">{t("+{n} more", { n: j.stopCount - j.stops.length })}</span>
					)}
				</span>
				<span className="dt-journey-meta">
					{days(j.from, j.to)} · {plays(j.plays)}
				</span>
			</>
		);
		return (
			<li key={j.from}>
				{j.stops.some(onMap) ? (
					<button type="button" className="dt-journey" aria-pressed={j === picked} onClick={() => onPick(j)}>
						{about}
					</button>
				) : (
					<div className="dt-journey">{about}</div>
				)}
			</li>
		);
	};
	return (
		<section className="panel dt-away" aria-labelledby="dt-away-title">
			<div className="panel-head">
				<h2 id="dt-away-title">{t("Away from home")}</h2>
				{list.length > 0 && (
					<span className="panel-aside">
						{tn(trail.journeyCount, "{n} time", "{n} times", num(trail.journeyCount))}
					</span>
				)}
			</div>
			{moved && (
				<p className="dt-homes">
					<strong>{t("Home:")}</strong>{" "}
					{homes
						.map((h, n) =>
							n < homes.length - 1
								? t("{country} until {month}", { country: countryName(h.code), month: monthFmt.format(h.to) })
								: t("{country} since then", { country: countryName(h.code) }),
						)
						.join(", ")}
				</p>
			)}
			{list.length > 0 && (
				<Enter as="ol" className="dt-journeys" hold={1600}>
					{shown.map(line)}
				</Enter>
			)}
			{list.length > short && (
				<button type="button" className="text-link chart-toggle" aria-expanded={all} onClick={() => setAll(!all)}>
					<Icon name="chevronDown" size={16} />
					{all
						? t("Show fewer")
						: list.length < trail.journeyCount
							? t("Show the latest {n}", { n: num(list.length) })
							: t("Show all {n}", { n: num(list.length) })}
				</button>
			)}
			<p className="note">
				{list.length > 0 &&
					t("Each line is a run of plays from abroad, with the countries in the order they first appeared.")}{" "}
				{list.length > 0 && t("Pick a line to see it on the map.")}{" "}
				{moved
					? t("A country counts as home when most plays came from it for three months or longer.")
					: t("Counted as home: {country}.", { country: countryName(homes[0]?.code ?? trail.home) })}
			</p>
		</section>
	);
}

/** "12 addresses", or "up to 12 addresses" where a backup's can't be told from this browser's. */
const addressCount = (n: number, atMost?: boolean): string =>
	atMost ? tn(n, "up to {n} address", "up to {n} addresses", num(n)) : tn(n, "{n} address", "{n} addresses", num(n));

function Addresses({ trail }: { trail: DataTrail }) {
	const ip = trail.ips;
	if (ip.distinct === 0) return null;
	return (
		<ChartFigure
			level={2}
			title={t("IP addresses")}
			summary={
				ip.atMost
					? addressCount(ip.distinct, true)
					: tn(ip.distinct, "{n} address", "{n} different addresses", num(ip.distinct))
			}
			head={[t("Network"), t("Plays")]}
			rows={ip.networks.map((n) => [
				maskIp(n.prefix, n.v6),
				`${num(n.plays)} · ${addressCount(n.addresses, n.atMost)} · ${months(n.first, n.last)}`,
			])}
		>
			{/* The chart with its facts beside it, as on the calendar. */}
			<div className="cal-layout">
				<div className="dt-chart">
					<h3 className="dt-sub">{t("The networks you used most")}</h3>
					<NamedBars
						items={ip.networks.slice(0, 8).map((n) => ({
							key: n.prefix,
							label: maskIp(n.prefix, n.v6),
							value: n.plays,
							text: num(n.plays),
							tip: `${maskIp(n.prefix, n.v6)}: ${plays(n.plays)}, ${addressCount(n.addresses, n.atMost)}, ${months(n.first, n.last)}`,
						}))}
					/>
					<MoreInTable n={ip.networks.length - 8} />
					{ip.atMost && (
						<p className="note">
							{t(
								"Some addresses come from a backup, where they can't be compared with newer ones. Import the whole zip from Spotify once more for the exact number.",
							)}
						</p>
					)}
					<p className="note">
						{t(
							"An IP address tells a service which provider you are with and roughly where you are. The network you used most is probably home. Soundtrail never looks an address up.",
						)}
					</p>
				</div>
				<dl className="cal-facts">
					<div>
						<dt>{t("Address changed")}</dt>
						<dd>{tn(ip.changes, "{n} time", "{n} times", num(ip.changes))}</dd>
						<dd className="cal-fact-sub">{t("from one play to the next")}</dd>
					</div>
					<div>
						<dt>{t("Networks")}</dt>
						<dd>{num(ip.networkCount)}</dd>
						<dd className="cal-fact-sub">{t("such as home, work or mobile data")}</dd>
					</div>
					{ip.v6 > 0 && (
						<div>
							<dt>{t("The newer kind (IPv6)")}</dt>
							<dd>{percent(ip.v6, ip.distinct)}</dd>
							<dd className="cal-fact-sub">{t("of the addresses")}</dd>
						</div>
					)}
				</dl>
			</div>
		</ChartFigure>
	);
}

/** Room for a year under the axis, in pixels, with a gap to the next. */
const YEAR_PX = 44;
/** Lanes shown before "Show all". */
const SHORT_LANES = 8;

/**
 * Devices as lanes on one time axis: each bar runs from the first to the
 * last play Spotify logged on that device, so a new phone shows as one lane
 * ending and the next beginning. Both ends of a bar are values, so both are
 * rounded. Mint marks #1, the device with the most plays, as in every other
 * chart and list, and none when two share the lead; the lanes are in that order. The years stand on top, where
 * the first lane needs them.
 */
function Devices({ trail }: { trail: DataTrail }) {
	const [all, setAll] = useState(false);
	const [axis, width] = useWidth<HTMLSpanElement>();
	const list = trail.devices;
	const shown = all ? list : list.slice(0, SHORT_LANES);
	const span = Math.max(1, trail.last - trail.first);
	const top = soleWinner(list.map((d) => d.plays));
	const about = (d: TrailDevice) => [deviceName(d), deviceCode(d), deviceDetail(d)].filter(Boolean).join(", ");
	const tip = (d: TrailDevice) => `${about(d)}: ${plays(d.plays)}, ${months(d.first, d.last)}`;
	const read = useRowReadout({
		label: t("Devices"),
		count: shown.length,
		rest: 0,
		top,
		tip: (i) => (shown[i] ? tip(shown[i]) : ""),
		height: (i) => shown[i].plays / Math.max(1, list[0].plays),
		row: ".dt-lane",
		track: ".dt-lane-track",
		bar: ".dt-span",
		end: (i) => (shown[i].last - trail.first) / span,
	});
	if (list.length === 0) return null;
	const named = list.filter((d) => d.model && d.family !== "other");
	// A label where a year starts, as many as fit side by side, counted back from the newest.
	const firstYear = new Date(trail.first).getFullYear();
	const lastYear = new Date(trail.last).getFullYear();
	const place = (y: number) => ((new Date(y, 0, 1).getTime() - trail.first) / span) * width;
	const perYear = (365 * 86_400_000 * width) / span;
	const every = Math.max(1, Math.ceil(YEAR_PX / Math.max(1, perYear)));
	const ticks: number[] = [];
	if (width > 0)
		for (let y = lastYear; y > firstYear; y -= every) {
			const x = place(y);
			// Labels sit centred on their year; the first one starts at the left edge.
			if (x > YEAR_PX * 1.5 && x < width - 14) ticks.unshift(y);
		}
	return (
		<ChartFigure
			level={2}
			title={t("Devices")}
			summary={t("{n} since {date}", { n: num(trail.deviceCount), date: monthFmt.format(trail.first) })}
			head={[t("Device"), t("Plays")]}
			rows={list.map((d) => [about(d), `${num(d.plays)} · ${months(d.first, d.last)}`])}
		>
			<div className="dt-lane is-axis" aria-hidden="true">
				<span />
				<span ref={axis} className="dt-lane-ticks">
					<span className="is-first">{firstYear}</span>
					{ticks.map((y) => (
						<span key={y} style={{ left: `${place(y)}px` }}>
							{y}
						</span>
					))}
				</span>
				<span />
			</div>
			<div className="readout" ref={read.ref} {...read.bind}>
				<Enter className="dt-lanes" aria-hidden="true" hold={1500}>
					{shown.map((d, i) => {
						const left = ((d.first - trail.first) / span) * 100;
						const width = Math.max(0, ((d.last - d.first) / span) * 100);
						return (
							<div
								key={`${d.family}${d.model ?? ""}`}
								className={`dt-lane${i === read.index ? " is-read" : ""}`}
								data-tip={tip(d)}
							>
								<span className="dt-lane-name">
									<span>{deviceName(d)}</span>
									{deviceDetail(d) && <small>{deviceDetail(d)}</small>}
								</span>
								<span className="dt-lane-track">
									<span
										className={`dt-span${i === top ? " is-peak" : ""}`}
										style={{ marginLeft: `${left}%`, width: `${width}%`, "--i": Math.min(i, 18) } as CSSProperties}
									/>
									{i === read.index && (
										<span className="read-ring" style={{ "--at": (d.last - trail.first) / span } as CSSProperties} />
									)}
								</span>
								<span className="dt-lane-value">{num(d.plays)}</span>
							</div>
						);
					})}
				</Enter>
				{read.value}
			</div>
			{list.length > SHORT_LANES && (
				<button
					type="button"
					className="text-link chart-toggle dt-more"
					aria-expanded={all}
					onClick={() => setAll(!all)}
				>
					<Icon name="chevronDown" size={16} />
					{all ? t("Show fewer") : t("Show all {n}", { n: num(list.length) })}
				</button>
			)}
			<p className="note">
				{named.length > 0
					? t("Some entries name the exact model: {model}. Others only say the system.", {
							model: named
								.slice(0, 2)
								.map((d) => [deviceName(d), d.systems[d.systems.length - 1]].filter(Boolean).join(", "))
								.join("; "),
						})
					: t("Your entries only name the system, not the model.")}
			</p>
		</ChartFigure>
	);
}

function Reasons({
	title,
	codes,
	labels,
}: {
	title: string;
	codes: [string, number][];
	labels: Record<string, string>;
}) {
	if (codes.length === 0) return null;
	const total = codes.reduce((s, [, n]) => s + n, 0);
	const top = codes.slice(0, 7);
	const name = (code: string) => labels[code] ?? code;
	return (
		<ChartFigure
			level={2}
			title={title}
			summary={tn(codes.length, "{n} reason", "{n} reasons", num(codes.length))}
			head={[t("Spotify's code"), t("Plays")]}
			rows={codes.map(([code, n]) => [labels[code] ? `${labels[code]} (${code})` : code, num(n)])}
		>
			<NamedBars
				items={top.map(([code, n]) => ({
					key: code,
					label: name(code),
					value: n,
					text: percent(n, total),
					tip: `${name(code)} (${code}): ${num(n)}`,
				}))}
			/>
			<MoreInTable n={codes.length - top.length} />
		</ChartFigure>
	);
}

/* ---------------- habits ---------------- */

/**
 * The songs you pressed next on, without titles from private sessions. Trails
 * from before those were counted apart may have one among them: titles known
 * to be private go, and where the private list was cut at five, all go.
 */
function openNexted(trail: DataTrail): TrailTrack[] {
	if (trail.rules) return trail.nexted;
	const top = trail.private.top;
	if (top.length >= 5) return [];
	return trail.nexted.filter((x) => !top.some((p) => p.title === x.title && p.by === x.by));
}

function Habits({ trail }: { trail: DataTrail }) {
	const [open, setOpen] = useState(false);
	const nexted = openNexted(trail);
	const nextCount = trail.ends.find(([code]) => code === "fwdbtn")?.[1] ?? 0;
	const known = (x: { yes: number; no: number }) => x.yes + x.no;
	return (
		<section className="panel dt-habits" aria-labelledby="dt-habits-title">
			<div className="panel-head">
				<h2 id="dt-habits-title">{t("How you listen")}</h2>
				<span className="panel-aside">{t("a yes or no on every play")}</span>
			</div>
			<Tiles>
				{known(trail.shuffle) > 0 && (
					<Tile
						label={t("Shuffle on")}
						value={percent(trail.shuffle.yes, known(trail.shuffle))}
						sub={t("of your plays")}
					/>
				)}
				{nextCount > 0 && (
					<Tile label={t("Pressed next")} value={percent(nextCount, trail.entries)} sub={t("before the end")} />
				)}
				{trail.offline.yes > 0 && (
					<Tile
						label={t("Offline")}
						value={num(trail.offline.yes)}
						sub={tn(
							trail.offline.yes,
							"play, reported once you were back online",
							"plays, reported once you were back online",
						)}
					/>
				)}
				{trail.crashes > 0 && (
					<Tile
						label={t("Unexpected exits")}
						value={num(trail.crashes)}
						sub={tn(
							trail.crashes,
							"time the app quit during a play or a pause",
							"times the app quit during a play or a pause",
						)}
					/>
				)}
			</Tiles>
			{nexted.length > 0 && (
				<>
					<h3 className="dt-sub">{t("The songs you pressed next on most")}</h3>
					<ol className="dt-list">
						{nexted.map((x) => (
							<li key={`${x.title}${x.by}`}>
								<span className="dt-list-main">
									{x.title}
									<span className="dt-by"> · {x.by}</span>
								</span>
								<span className="dt-list-value">
									{t("{n} of {total} plays", { n: num(x.nexted ?? 0), total: num(x.plays) })}
								</span>
							</li>
						))}
					</ol>
				</>
			)}
			{trail.private.plays > 0 && (
				<div className="dt-private">
					<h3 className="dt-sub">{t("Private sessions")}</h3>
					<p>
						{tn(
							trail.private.plays,
							"{n} play in a private session is in the file like any other, with its title.",
							"{n} plays in private sessions are in the file like any other, with their titles.",
							num(trail.private.plays),
						)}
					</p>
					{trail.private.top.length > 0 && (
						<>
							<button
								type="button"
								className="text-link chart-toggle"
								aria-expanded={open}
								aria-controls="dt-private-list"
								onClick={() => setOpen(!open)}
							>
								<Icon name="chevronDown" size={16} />
								{open ? t("Hide them") : t("Show what you played most in them")}
							</button>
							{/* Not on the page at all until asked for. */}
							<ol id="dt-private-list" className="dt-list" hidden={!open}>
								{(open ? trail.private.top : []).map((x) => (
									<li key={`${x.title}${x.by}`}>
										<span className="dt-list-main">
											{x.title}
											<span className="dt-by"> · {x.by}</span>
										</span>
										<span className="dt-list-value">{plays(x.plays)}</span>
									</li>
								))}
							</ol>
						</>
					)}
				</div>
			)}
		</section>
	);
}

/* ---------------- the whole file ---------------- */

function Fields({ trail }: { trail: DataTrail }) {
	const order = (name: string) => {
		const i = FIELD_ORDER.indexOf(name);
		return i < 0 ? FIELD_ORDER.length : i;
	};
	const list = [...trail.fields].sort((a, b) => order(a.name) - order(b.name));
	return (
		<section className="panel dt-fields" aria-labelledby="dt-fields-title">
			<div className="panel-head">
				<h2 id="dt-fields-title">{t("Every field in the file")}</h2>
				<span className="panel-aside">{tn(list.length, "{n} field", "{n} fields", num(list.length))}</span>
			</div>
			<div className="dt-table-wrap">
				<table className="data-table dt-table">
					<thead>
						<tr>
							<th scope="col">{t("Field")}</th>
							<th scope="col">{t("What it holds")}</th>
							<th scope="col">{t("Entries")}</th>
						</tr>
					</thead>
					<tbody>
						{list.map((f) => (
							<tr key={f.name}>
								<th scope="row">
									{/* Long names may break after an underscore, not in the middle of a word. */}
									<code>
										{f.name.split("_").map((part, n) => (
											<span key={n}>
												{n > 0 && "_"}
												{n > 0 && <wbr />}
												{part}
											</span>
										))}
									</code>
								</th>
								<td className="is-text">{FIELDS[f.name] ?? ""}</td>
								<td>{num(f.filled)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<p className="note">
				{t(
					"This is the streaming history only. On its privacy page Spotify also offers your account data and technical log information; this page doesn't read those.",
				)}
			</p>
		</section>
	);
}

/* ---------------- without a trail yet ---------------- */

/**
 * No trail saved: say what the page shows and take the zip right here.
 * People who imported before this page existed have plays but no trail,
 * because those fields were not kept then; they are told to import once more.
 */
function NoTrail({ importer }: { importer: ReturnType<typeof useImport> }) {
	const input = useRef<HTMLInputElement>(null);
	const [count] = usePlayCount();
	const { busy, outcome, pick: pickFile } = importer;
	const pick = async (files: FileList | null | undefined) => {
		await pickFile(files);
		if (input.current) input.current.value = "";
	};
	return (
		<section className="empty-page dt-empty" aria-label={t("Import your Spotify export")}>
			<p className="dt-empty-lead">
				{t(
					"Spotify's export says more than what you played. Every entry also has your device, your country and your IP address, and why the play started and stopped.",
				)}
			</p>
			<p className="muted">
				{(count ?? 0) > 0
					? t(
							"Your plays are already here, but these details weren't kept until now. Import the zip from Spotify once more; plays you already have are skipped.",
						)
					: t("Import the zip from Spotify and this page shows what is in it.")}
			</p>
			<div className="drop-zone">
				<input
					ref={input}
					type="file"
					accept=".json,.zip"
					multiple
					className="sr-only"
					tabIndex={-1}
					aria-hidden="true"
					onChange={(e) => void pick(e.target.files)}
				/>
				<button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
					{busy ? <Busy text={t("Importing")} /> : t("Choose the zip from Spotify")}
				</button>
				<span className="muted">{t("or drop it here")}</span>
			</div>
			<ImportProgressBar />
			<p className={outcome ? `note${toneClass(outcome)}` : "sr-only"} role="status">
				{outcome?.text}
			</p>
			{outcome && <ImportReport outcome={outcome} />}
			<a className="text-link" href="#/sources?add=import">
				{t("How to get the zip")}
				<Icon name="chevron" size={16} />
			</a>
			<p className="muted small">
				{t(
					"The file is read in this browser and not uploaded. Soundtrail keeps its entries only here and cuts every IP address first; a scrambled code in its place shows whether the same one comes up again.",
				)}
			</p>
		</section>
	);
}

/* ---------------- the page ---------------- */

export function DataTrailView() {
	const { providerId } = useApp();
	const state = useDataTrail(providerId === "demo");
	const trail = state.status === "ready" ? state.trail : null;
	// Held here, not in the import box: the box is gone as soon as its import has filled the page.
	const importer = useImport();
	const done = useRef<HTMLParagraphElement>(null);
	const landed = trail ? importer.outcome : null;
	useEffect(() => {
		if (!landed) return;
		// The button that had the focus went with the box. On a phone the page is scrolled past the message by now.
		done.current?.focus({ preventScroll: true });
		done.current?.scrollIntoView({ block: "nearest" });
	}, [landed]);
	const named = trail?.devices.filter((d) => d.model && d.family !== "other").length ?? 0;
	const songFields = trail?.fields.filter((f) => /^(master_metadata_|spotify_track_uri$)/.test(f.name)).length ?? 0;
	return (
		<>
			<header className="page-head">
				<div>
					<h1 className="page-title">
						<span className="kicker">
							{t("What Spotify knows about you")}
							<SrOnly>: </SrOnly>
						</span>
						{t("Data trail")}
					</h1>
				</div>
			</header>
			<div className="content data-trail">
				{state.status === "loading" && (
					<>
						<p className="dt-lead is-waiting">{LEAD}</p>
						<TileShapes n={7} />
						<div className="skeleton is-rest" aria-hidden="true" />
					</>
				)}
				{state.status === "none" && <NoTrail importer={importer} />}
				{trail && (
					<>
						{/* An import that was running when the page opened. */}
						<ImportProgressBar />
						{landed && (
							<div className="dt-landed">
								<p ref={done} className={`note${toneClass(landed)}`} role="status" tabIndex={-1}>
									{landed.text}
								</p>
								{/* What went wrong or needs an answer; when all is well the page itself is the report. */}
								{(landed.tone !== "ok" || !!landed.result?.settingsLeft.length) && <ImportReport outcome={landed} />}
							</div>
						)}
						{!trail.rules && providerId !== "demo" && (
							<p className="note dt-old">
								{t(
									"These numbers were counted by an earlier version. Import the zip from Spotify once more to count moves, trips and days correctly.",
								)}{" "}
								<a href="#/sources?add=import">{t("Import again")}</a>
							</p>
						)}
						<p className="dt-lead">{LEAD}</p>
						<Tiles>
							<Tile
								main
								label={t("Entries Spotify kept")}
								value={num(trail.entries)}
								sub={days(trail.first, trail.last)}
							/>
							{trail.ips.distinct > 0 && (
								<Tile
									label={t("IP addresses")}
									value={trail.ips.atMost ? t("up to {n}", { n: num(trail.ips.distinct) }) : num(trail.ips.distinct)}
									sub={tn(trail.ips.changes, "changed {n} time", "changed {n} times", num(trail.ips.changes))}
								/>
							)}
							{trail.deviceCount > 0 && (
								<Tile
									label={t("Devices")}
									value={num(trail.deviceCount)}
									sub={named > 0 ? tn(named, "{n} named by model", "{n} named by model", num(named)) : undefined}
								/>
							)}
							{trail.countries.length > 0 && (
								<Tile
									label={t("Countries")}
									value={num(trail.countries.length)}
									sub={
										trail.home && trail.journeyCount > 0
											? tn(
													trail.journeyCount,
													"{n} time away from home",
													"{n} times away from home",
													num(trail.journeyCount),
												)
											: undefined
									}
								/>
							)}
							<Tile
								label={t("Fields per entry")}
								value={num(trail.fields.length)}
								sub={
									songFields > 0
										? tn(songFields, "{n} is about the song", "{n} are about the song", num(songFields))
										: undefined
								}
							/>
							{trail.private.plays > 0 && (
								<Tile
									label={t("Private session")}
									value={num(trail.private.plays)}
									sub={tn(trail.private.plays, "play, logged anyway", "plays, logged anyway")}
								/>
							)}
							{trail.ms > 0 && (
								<Tile label={t("Time logged")} value={duration(trail.ms)} sub={t("counted in milliseconds")} />
							)}
						</Tiles>
						<OnePlay trail={trail} />
						<Places trail={trail} />
						<Addresses trail={trail} />
						<Devices trail={trail} />
						<div className="two-col dt-two">
							<Reasons title={t("Why plays started")} codes={trail.starts} labels={STARTS} />
							<Reasons title={t("Why plays ended")} codes={trail.ends} labels={ENDS} />
						</div>
						<Habits trail={trail} />
						<Fields trail={trail} />
						<p className="note dt-foot">
							{t(
								"Soundtrail keeps all of this in this browser and nowhere else. Deleting the Spotify export in Settings deletes it too.",
							)}{" "}
							{providerId !== "demo" && t("Last import: {date}.", { date: day(trail.builtAt) })}
						</p>
					</>
				)}
			</div>
		</>
	);
}
