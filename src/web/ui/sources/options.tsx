/** Settings: how the pages look, move and sound, and what counts. Each switch shows what it does on your own plays. */
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { formatHour, WEEKDAYS_LONG, WEEKDAYS_SHORT } from "../../../app/format";
import { useSetting } from "../../../app/hooks/useSetting";
import { useQuery } from "../../../app/query/useQuery";
import { browserLang, LANG, t, tn } from "../../../shared/i18n/i18n";
import { historyFacts } from "../../../shared/providers/local/history-facts";
import type { Buckets } from "../../../shared/providers/types";
import { defaultOf, resetSetting, type SettingValue } from "../../../shared/settings/registry";
import type { TrailInBackup } from "../../../shared/storage/data-trail";
import { Choice } from "../components/basics";
import { num } from "../components/format";
import { useStat } from "../data";
import { Roll, setMotionPref, useLite, useMotionPref } from "../fx/motion";
import { languageHeld, useUpdateHeld } from "../shell/hold-update";
import { canPlaySound, pluck, setSoundPref, useSoundPref } from "../sound";
import { soleWinner } from "../winner";
import { Card } from "./parts";
import { SwitchRow } from "./switch-row";
import { countPrivateSessions } from "./upkeep";

type Language = SettingValue<"language">;

/** Four equal parts of the day, from midnight on. */
const PARTS = [t("Night"), t("Morning"), t("Afternoon"), t("Evening")];
const SAMPLE = [2, 5, 4, 8];

/** A row with a small example below it that answers the switch. It rests until the switch is used. */
function WithPreview({ children, preview }: { children: ReactNode; preview: ReactNode }) {
	return (
		<div className="option">
			<div className="progress-wrap">
				{children}
				{preview}
			</div>
		</div>
	);
}

/** The parts of your day as bars. With `play` they are buttons that sound like the bars in the charts. */
function DayBars({ hours, play, grow }: { hours: number[] | undefined; play?: boolean; grow?: boolean }) {
	const sums = PARTS.map((_, p) => (hours ?? []).slice(p * 6, p * 6 + 6).reduce((a, b) => a + b, 0));
	const mine = sums.some((n) => n > 0);
	const values = mine ? sums : SAMPLE;
	const most = Math.max(...values);
	const bar = (p: number) => (
		<span
			className={`set-bar${values[p] === most ? " is-peak" : ""}${grow ? " is-growing" : ""}`}
			style={{ "--h": Math.max(0.08, values[p] / most), "--i": p } as CSSProperties}
		/>
	);
	if (!play)
		return (
			<div className="set-bars" aria-hidden="true">
				{PARTS.map((name, p) => (
					<span key={name}>
						{bar(p)}
						{name}
					</span>
				))}
			</div>
		);
	return (
		<div className="set-bars">
			{PARTS.map((name, p) => (
				<button
					key={name}
					type="button"
					aria-label={mine ? `${name}: ${tn(sums[p], "{n} play", "{n} plays", num(sums[p]))}` : name}
					onClick={() => pluck(values[p] / most, values[p] === most)}
				>
					{bar(p)}
					{name}
				</button>
			))}
		</div>
	);
}

/** The seven days in their order, each dot as big as its plays, the ring on the first. */
function WeekDots({ days, first }: { days: number[] | undefined; first: "monday" | "sunday" }) {
	const most = Math.max(...(days ?? []), 0);
	const order = first === "sunday" ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
	return (
		<div className="set-week" aria-hidden="true">
			{order.map((d, i) => (
				<span key={d} className={i === 0 ? "is-first" : undefined} title={WEEKDAYS_LONG[d]}>
					<i style={{ "--s": most ? 0.35 + 0.65 * Math.sqrt((days?.[d] ?? 0) / most) : 0.6 } as CSSProperties} />
					{WEEKDAYS_SHORT[d]}
				</span>
			))}
		</div>
	);
}

/** One reading of the history for both cards that need to know something about it. */
export const HISTORY_FACTS = "web:local:history-facts";

const BACK_KEY = "soundtrail:language-changed";
const LANGUAGE_NAMES = { en: "English", de: "Deutsch" };

/**
 * Every text is picked once at start, so another language needs a reload. A click switches at once.
 * Arrow keys only move through the choices (WCAG 3.2.2); Enter or the button switches. After the
 * reload the focus is back on the choice.
 */
function LanguageChoice() {
	const [language, setLanguage] = useSetting("language");
	const [picked, setPicked] = useState<Language>(language);
	const box = useRef<HTMLFieldSetElement>(null);
	const pressed = useRef(false);
	useEffect(() => {
		try {
			if (!sessionStorage.getItem(BACK_KEY)) return;
			sessionStorage.removeItem(BACK_KEY);
		} catch {
			return;
		}
		const frame = requestAnimationFrame(() => {
			box.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	const spoken = (v: Language) => (v === "auto" ? browserLang() : v);
	const held = useUpdateHeld();
	const use = (v: Language) => {
		// The reload would cut an import off halfway.
		if (v === language || held) return;
		setLanguage(v);
		if (spoken(v) === LANG) return;
		try {
			sessionStorage.setItem(BACK_KEY, "1");
		} catch {
			// The focus then starts at the top.
		}
		location.reload();
	};
	const automatic = t("Automatic ({language})", { language: LANGUAGE_NAMES[browserLang()] });
	return (
		<fieldset
			ref={box}
			className="progress-wrap set-language"
			onPointerDown={() => {
				pressed.current = true;
			}}
			onKeyDown={(e) => {
				pressed.current = false;
				if (e.key === "Enter" && e.target instanceof HTMLInputElement) use(picked);
			}}
			onClick={(e) => {
				// Already picked with the arrow keys: the browser reports no change for this click.
				if (pressed.current && e.target instanceof HTMLInputElement && e.target.value === picked) use(picked);
			}}
		>
			<Choice<Language>
				variant="segmented"
				legend={t("Language")}
				className="is-row"
				value={picked}
				onChange={(v) => {
					setPicked(v);
					if (pressed.current || spoken(v) === LANG) use(v);
				}}
				unavailable={
					held
						? { values: (["auto", "en", "de"] as const).filter((v) => v !== language), reason: languageHeld() }
						: undefined
				}
				options={[
					{ value: "auto", label: automatic },
					{ value: "en", label: LANGUAGE_NAMES.en },
					{ value: "de", label: LANGUAGE_NAMES.de },
				]}
			/>
			<div className={picked === language ? "sr-only" : "set-pending"} role="status">
				{picked !== language && (
					<>
						<span className="muted small">{t("Press Enter to switch. The page loads again.")}</span>
						<button type="button" className="btn-outline is-small" disabled={held} onClick={() => use(picked)}>
							{t("Switch to {language}", { language: LANGUAGE_NAMES[spoken(picked)] })}
						</button>
					</>
				)}
			</div>
		</fieldset>
	);
}

/** Back to how it was before the reset. */
interface Before {
	motion: boolean;
	sound: boolean;
	h24?: boolean;
	weekStart?: "monday" | "sunday";
}

/** Only what is seen and heard: a reset never switches on something that sends or counts more. */
function ResetOptions() {
	const [motion] = useMotionPref();
	const sound = useSoundPref();
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const [before, setBefore] = useState<Before>();
	const ownClock = LANG !== "de" && h24 !== defaultOf("use24HourTime");
	const ownWeek = weekStart !== defaultOf("weekStart");
	const own = !motion || sound || ownClock || ownWeek;
	if (!own && !before) return null;
	const reset = () => {
		setBefore({ motion, sound, h24: ownClock ? h24 : undefined, weekStart: ownWeek ? weekStart : undefined });
		if (!motion) setMotionPref(true);
		if (sound) setSoundPref(false);
		if (ownClock) resetSetting("use24HourTime");
		if (ownWeek) resetSetting("weekStart");
	};
	const undo = () => {
		if (!before) return;
		setBefore(undefined);
		if (!before.motion) setMotionPref(false);
		if (before.sound) setSoundPref(true);
		if (before.h24 !== undefined) setH24(before.h24);
		if (before.weekStart) setWeekStart(before.weekStart);
	};
	return (
		<p className="note set-reset">
			<span role="status">{!own && t("Clock, week, animations and sound are back to standard.")}</span>{" "}
			{/* One button for both, so the focus stays on it. */}
			<button type="button" className="link" onClick={own ? reset : undo}>
				{own ? t("Clock, week, animations and sound back to standard") : t("Undo")}
			</button>
		</p>
	);
}

/**
 * `trail`: whether the data trail can tell for every stored play if it was private. The switch
 * doesn't wait for it, nor for the number of private plays: both only add to its text.
 */
function PrivateSessions({ trail, focus }: { trail: TrailInBackup | undefined; focus: boolean }) {
	const [counts] = useSetting("countPrivate");
	const n = useQuery(HISTORY_FACTS, historyFacts, { persist: false }).data?.privatePlays;
	const hint =
		n === undefined
			? counts
				? t("Plays from private sessions count in lists, numbers, share cards and compare links.")
				: t("Plays from private sessions are left out, for lookups too. The data trail and your backup keep them.")
			: n === 0
				? t("No imported play is marked as a private session, so this changes nothing right now.")
				: counts
					? tn(
							n,
							"{n} play from a private session counts in lists, numbers, share cards and compare links.",
							"{n} plays from private sessions count in lists, numbers, share cards and compare links.",
							num(n),
						)
					: tn(
							n,
							"{n} play from a private session is left out, for lookups too. The data trail and your backup keep it.",
							"{n} plays from private sessions are left out, for lookups too. The data trail and your backup keep them.",
							num(n),
						);
	const unsure =
		trail === undefined || trail === "whole"
			? ""
			: ` ${t("Older imports and CSV files don't say which plays were private. Import Spotify's zip once more to add that. No play is counted twice.")}`;
	return (
		<section className="set-group">
			<h3>{t("What counts")}</h3>
			<SwitchRow
				label={t("Count private sessions")}
				hint={hint + unsure}
				checked={counts}
				onChange={countPrivateSessions}
				focus={focus}
			/>
		</section>
	);
}

export function OptionsCard({
	imported,
	trail,
	focus,
}: {
	/** There are imported entries in this browser. */
	imported: boolean;
	trail: TrailInBackup | undefined;
	focus: boolean;
}) {
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const [motion, systemReduced] = useMotionPref();
	const lite = useLite();
	const sound = useSoundPref();
	const hourly = useStat<Buckets>("hourly").data;
	const hours = hourly?.counts;
	const days = useStat<Buckets>("weekday").data?.counts;
	// How often each switch was used: its example plays once for every time.
	const [moved, setMoved] = useState(0);
	const [clocked, setClocked] = useState(0);
	// Named only where one hour is ahead and all plays were counted by their own time.
	const busiest = hours && !hourly?.partial && !hourly?.approx ? soleWinner(hours) : -1;
	const time = formatHour(busiest >= 0 ? busiest : 18, h24);
	const vibrates = typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;
	const moving = motion && !systemReduced;
	return (
		<Card title={t("Options")}>
			<section className="set-group">
				<h3>{t("Display")}</h3>
				<div className="option">
					<LanguageChoice />
				</div>
				<WithPreview
					preview={
						LANG !== "de" && (
							<p className="set-clock muted small">
								{busiest >= 0 ? t("Your busiest hour:") : t("An hour in the evening:")}{" "}
								<strong>{clocked ? <Roll key={clocked} text={time} /> : time}</strong>
							</p>
						)
					}
				>
					<SwitchRow
						label={t("24-hour clock")}
						hint={
							LANG === "de"
								? t("German always uses the 24-hour clock.")
								: h24
									? t("Hours read 18:00.")
									: t("Hours read 6 pm.")
						}
						checked={h24 || LANG === "de"}
						disabled={LANG === "de"}
						onChange={(v) => {
							setH24(v);
							setClocked((n) => n + 1);
						}}
					/>
				</WithPreview>
				<WithPreview preview={<WeekDots days={days} first={weekStart} />}>
					<Choice
						variant="segmented"
						legend={t("Week starts on")}
						className="is-row"
						value={weekStart}
						onChange={setWeekStart}
						options={[
							{ value: "monday", label: t("Monday") },
							{ value: "sunday", label: t("Sunday") },
						]}
					/>
				</WithPreview>
			</section>
			<section className="set-group">
				<h3>{t("Motion and sound")}</h3>
				<WithPreview preview={<DayBars key={moved} hours={hours} grow={moving && moved > 0} />}>
					<SwitchRow
						label={t("Animations")}
						hint={
							systemReduced
								? t("Off, because your system asks for reduced motion.")
								: lite && motion
									? t(
											"On, in a lighter version because this device is busy: no physics, no movement when you change page.",
										)
									: `${t("Charts and numbers move in once. Off shows everything right away.")}${
											vibrates
												? ` ${t("With it on, this phone vibrates briefly when you change page or slide and when you touch the highest value.")}`
												: ""
										}`
						}
						checked={moving}
						disabled={systemReduced}
						onChange={(v) => {
							setMotionPref(v);
							if (v) setMoved((n) => n + 1);
						}}
					/>
				</WithPreview>
				{canPlaySound && (
					<WithPreview preview={sound && <DayBars hours={hours} play />}>
						<SwitchRow
							label={t("Sound")}
							hint={t(
								"Charts and the country map play a soft plucked note when you point at them. Higher values sound higher.",
							)}
							checked={sound}
							onChange={setSoundPref}
						/>
					</WithPreview>
				)}
			</section>
			{imported && <PrivateSessions trail={trail} focus={focus} />}
			<ResetOptions />
		</Card>
	);
}
