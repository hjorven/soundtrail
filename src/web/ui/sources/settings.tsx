/** Settings page: options and your data. */
import { useEffect, useId, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { clearLookupResult } from "../../../shared/enrichment/artists";
import { LANG, t, tn } from "../../../shared/i18n/i18n";
import { buildCsvExport, buildJsonExport, saveFile } from "../../../shared/io/export";
import { isConnected } from "../../../shared/providers/registry";
import type { TrailInBackup } from "../../../shared/storage/data-trail";
import { Choice, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { GenreLookup, startLookup } from "../components/genre-lookup";
import { errorText, refreshAll } from "../data";
import { setMotionPref, useLite, useMotionPref } from "../fx/motion";
import { useImportState } from "../import-store";
import { useRoute } from "../route";
import { canPlaySound, setSoundPref, useSoundPref } from "../sound";
import { usePlayCount } from "./import";
import { Card, ConfirmButton } from "./parts";
import { DeleteDone, StoredFacts, useStored } from "./stored";
import { deleteImport, resetAll } from "./upkeep";

/**
 * On/off settings that apply immediately are switches (NN/g, Material 3).
 * The whole row is the label, so clicking the text toggles it too; the
 * explanation is linked as its description.
 */
function SwitchRow({
	label,
	hint,
	checked,
	onChange,
	disabled,
}: {
	label: string;
	hint: string;
	checked: boolean;
	onChange: (v: boolean) => void;
	disabled?: boolean;
}) {
	const id = useId();
	return (
		<label className={`option${disabled ? " is-off" : ""}`}>
			<span>
				{label}
				<span id={`${id}-hint`} className="muted small block">
					{hint}
				</span>
			</span>
			<input
				type="checkbox"
				role="switch"
				aria-checked={checked}
				className="switch"
				checked={checked}
				disabled={disabled}
				aria-describedby={`${id}-hint`}
				onChange={(e) => onChange(e.target.checked)}
			/>
		</label>
	);
}

function Options() {
	const [genres, setGenres] = useSetting("genresViaStatsFm");
	const [covers, setCovers] = useSetting("coverLookup");
	const [h24, setH24] = useSetting("use24HourTime");
	const [weekStart, setWeekStart] = useSetting("weekStart");
	const [language, setLanguage] = useSetting("language");
	const forced = isConnected("statsfm");
	const [motion, systemReduced] = useMotionPref();
	const lite = useLite();
	const sound = useSoundPref();
	useEffect(() => clearLookupResult, []);
	return (
		<Card title={t("Options")}>
			<SwitchRow
				label={t("Animations")}
				hint={
					systemReduced
						? t("Off, because your system asks for reduced motion.")
						: lite && motion
							? t("On, in a lighter version because this device is busy: no physics, no page crossfade.")
							: t(
									"Charts and numbers move in once, and phones tick softly when you change page. Off shows everything right away.",
								)
				}
				checked={motion && !systemReduced}
				disabled={systemReduced}
				onChange={setMotionPref}
			/>
			{canPlaySound && (
				<SwitchRow
					label={t("Sound")}
					hint={t("Bars play a soft plucked note when you point at them. Taller bars sound higher.")}
					checked={sound}
					onChange={setSoundPref}
				/>
			)}
			{/* One entry, so the line below it stays under the progress and the result. */}
			<div className="option">
				<div className="progress-wrap">
					<SwitchRow
						label={t("Look up genres for your Spotify export")}
						hint={
							forced
								? t("On, because stats.fm is connected.")
								: t("Sends artist names, never your account, to stats.fm's public search.")
						}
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
			<SwitchRow
				label={t("Load covers and artist photos")}
				hint={t(
					"For sources without pictures. Sends song, album and artist names, never your account, to MusicBrainz and Wikimedia, and song ids to Spotify.",
				)}
				checked={covers}
				onChange={(v) => {
					setCovers(v);
					if (v) refreshAll();
				}}
			/>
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
				onChange={setH24}
			/>
			<div className="option">
				<Choice
					variant="segmented"
					legend={t("Language")}
					className="is-row"
					value={language}
					onChange={(v) => {
						setLanguage(v);
						// Every text is picked once at start, so a reload shows the new language everywhere at once.
						location.reload();
					}}
					options={[
						{ value: "auto", label: t("Automatic") },
						{ value: "en", label: "English" },
						{ value: "de", label: "Deutsch" },
					]}
				/>
			</div>
			<div className="option">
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
			</div>
		</Card>
	);
}

/** Offered next to the question: what is deleted can't be brought back without it. */
function BackupFirst({ save }: { save: () => Promise<boolean> }) {
	const [done, setDone] = useState(false);
	return (
		<>
			<button type="button" className="btn-outline is-small" onClick={async () => setDone(await save())}>
				{t("Back up first")}
			</button>
			<span className={done ? "confirm-note" : "sr-only"} role="status">
				{done && t("The backup is in your downloads.")}
			</span>
		</>
	);
}

function backupText(trail: TrailInBackup): string {
	if (trail === "whole")
		return t(
			"The backup holds your plays, your settings and the data trail with devices, countries and shortened IP addresses. Import it under Sources to bring them back.",
		);
	if (trail === "part")
		return t(
			"The backup holds your plays and settings. The data trail is only complete in it after you import Spotify's zip once more.",
		);
	return t("The backup holds your plays and settings. Import it under Sources to bring them back.");
}

function DataCard({ focus }: { focus: boolean }) {
	const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
	const [gone, setGone] = useState<number | null>(null);
	const [count, , skips] = usePlayCount();
	const [stored, again] = useStored();
	const { busy: importing } = useImportState();
	const plays = count ?? 0;
	const entries = plays + skips;
	const trail = stored?.trail ?? "none";
	const date = new Date().toISOString().slice(0, 10);
	const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
		setMsg(undefined);
		try {
			await run();
			return true;
		} catch (err) {
			setMsg({ ok: false, text: errorText(err) });
			return false;
		}
	};
	const backup = () =>
		attempt(async () =>
			saveFile(JSON.stringify(await buildJsonExport()), `soundtrail-backup-${date}.json`, "application/json"),
		);
	const first = entries > 0 && <BackupFirst save={backup} />;
	const span = stored?.span;
	const question =
		plays > 0 && span
			? tn(plays, "Delete {n} play ({span})?", "Delete {n} plays ({span})?", num(plays)).replace("{span}", span)
			: skips > 0 && span
				? tn(skips, "Delete {n} skip ({span})?", "Delete {n} skips ({span})?", num(skips)).replace("{span}", span)
				: trail !== "none"
					? t("Delete the data trail from this browser?")
					: t("Delete all imported plays from this browser?");
	// New plays came in: the farewell to the old ones is over.
	useEffect(() => {
		if (plays > 0) setGone(null);
	}, [plays]);
	return (
		<Card title={t("Your data")} description={t("Everything is stored in this browser only.")} focus={focus}>
			{stored && <StoredFacts plays={plays} skips={skips} stored={stored} again={again} />}
			<div className="source-row">
				<span className="muted source-text">
					{entries > 0 ? backupText(trail) : t("Download your imported plays.")}
				</span>
				<span className="button-row">
					<button type="button" className="btn-outline is-small" disabled={!entries} onClick={backup}>
						{t("Backup (JSON)")}
					</button>
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!entries}
						onClick={() =>
							attempt(async () => saveFile(await buildCsvExport(), `soundtrail-plays-${date}.csv`, "text/csv"))
						}
					>
						{t("Spreadsheet (CSV)")}
					</button>
				</span>
			</div>
			<div className="danger-zone">
				<div className="source-row">
					<span className="source-text">
						{t("Delete Spotify export")}
						<span className="muted small block">
							{t(
								"Removes the imported plays, the data trail, and the genres and covers looked up. Connected accounts stay.",
							)}
						</span>
					</span>
					<ConfirmButton
						label={t("Delete")}
						confirm={question}
						first={first}
						disabled={!entries && trail === "none" && !importing}
						onConfirm={async () => {
							if (!(await attempt(deleteImport))) return;
							setGone(plays);
							setMsg({ ok: true, text: t("The Spotify export is deleted from this browser.") });
						}}
					/>
				</div>
				<div className="source-row">
					<span className="source-text">
						{t("Reset Soundtrail")}
						<span className="muted small block">
							{t("Removes plays, connected accounts and settings from this browser.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Reset")}
						confirm={t("Delete all plays, accounts and settings in this browser?")}
						first={first}
						onConfirm={async () => {
							await attempt(resetAll);
						}}
					/>
				</div>
			</div>
			{gone ? <DeleteDone key={gone} n={gone} /> : null}
			<p className={msg ? `note${msg.ok ? "" : " is-error"}` : "sr-only"} role="status">
				{msg?.text}
			</p>
		</Card>
	);
}

export function SettingsView() {
	const show = useRoute().params.get("show");
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{t("Options and your data")}
						<SrOnly>: </SrOnly>
					</span>
					{t("Settings")}
				</h1>
			</header>
			<div className="content sources">
				<Options />
				<DataCard focus={show === "data"} />
			</div>
		</>
	);
}
