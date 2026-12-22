/** Settings page: options and your data. */
import { useEffect, useId, useState } from "react";
import { useSetting } from "../../../app/hooks/useSetting";
import { useApp } from "../../../app/state";
import { clearLookupResult, stopLookup } from "../../../shared/enrichment/artists";
import { LANG, t } from "../../../shared/i18n/i18n";
import { buildCsvExport, buildJsonExport, saveFile } from "../../../shared/io/export";
import { fallbackSource } from "../../../shared/providers/connections";
import { isConnected } from "../../../shared/providers/registry";
import { clearDataTrail } from "../../../shared/storage/data-trail";
import { clearPlayEvents } from "../../../shared/storage/play-events";
import { wipeEverything } from "../../../shared/storage/wipe";
import { Choice, SrOnly } from "../components/basics";
import { GenreLookup, startLookup } from "../components/genre-lookup";
import { refreshAll } from "../data";
import { setMotionPref, useLite, useMotionPref } from "../fx/motion";
import { useImportState, withoutImport } from "../import-store";
import { canPlaySound, setSoundPref, useSoundPref } from "../sound";
import { usePlayCount } from "./import";
import { Card, ConfirmButton } from "./parts";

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

function DataCard({ count, onChange }: { count: number | null; onChange: () => void }) {
	const [msg, setMsg] = useState<string>();
	const { providerId, setProvider } = useApp();
	const { busy: importing } = useImportState();
	const date = new Date().toISOString().slice(0, 10);
	return (
		<Card title={t("Your data")} description={t("Everything is stored in this browser only.")}>
			<div className="source-row">
				<span className="muted">{t("Download your imported plays.")}</span>
				<span className="button-row">
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () =>
							saveFile(JSON.stringify(await buildJsonExport()), `soundtrail-backup-${date}.json`, "application/json")
						}
					>
						{t("Backup (JSON)")}
					</button>
					<button
						type="button"
						className="btn-outline is-small"
						disabled={!count}
						onClick={async () => saveFile(await buildCsvExport(), `soundtrail-plays-${date}.csv`, "text/csv")}
					>
						{t("Spreadsheet (CSV)")}
					</button>
				</span>
			</div>
			<div className="danger-zone">
				<div className="source-row">
					<span>
						{t("Delete Spotify export")}
						<span className="muted small block">
							{t("Removes imported plays and the data trail. Connected accounts stay.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Delete")}
						confirm={t("Delete all imported plays from this browser?")}
						disabled={!count && !importing}
						onConfirm={async () => {
							await stopLookup();
							clearLookupResult();
							await withoutImport(async () => {
								await clearPlayEvents();
								await clearDataTrail();
							});
							// The export was the active source: show a connected account instead of nothing.
							if (providerId === "local") setProvider(fallbackSource());
							refreshAll();
							onChange();
							setMsg(t("Imported plays deleted."));
						}}
					/>
				</div>
				<div className="source-row">
					<span>
						{t("Reset Soundtrail")}
						<span className="muted small block">
							{t("Removes plays, connected accounts and settings from this browser.")}
						</span>
					</span>
					<ConfirmButton
						label={t("Reset")}
						confirm={t("Delete all plays, accounts and settings in this browser?")}
						onConfirm={async () => {
							await stopLookup();
							await withoutImport(wipeEverything);
							location.hash = "";
							location.reload();
						}}
					/>
				</div>
			</div>
			<p className={msg ? "note is-ok" : "sr-only"} role="status">
				{msg}
			</p>
		</Card>
	);
}

export function SettingsView() {
	const [count, recount] = usePlayCount();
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
				<DataCard count={count} onChange={recount} />
			</div>
		</>
	);
}
