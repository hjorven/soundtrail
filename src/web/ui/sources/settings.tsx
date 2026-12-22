/** Settings page: options and your data. */
import { useEffect, useState } from "react";
import { t, tn } from "../../../shared/i18n/i18n";
import { buildCsvExport, buildJsonExport, saveFile } from "../../../shared/io/export";
import type { TrailInBackup } from "../../../shared/storage/data-trail";
import { SrOnly } from "../components/basics";
import { num } from "../components/format";
import { errorText } from "../data";
import { useImportState } from "../import-store";
import { useRoute } from "../route";
import { OptionsCard } from "./options";
import { OutboundCard } from "./outbound";
import { Card, ConfirmButton } from "./parts";
import { usePlayCount } from "./play-count";
import { DeleteDone, type Stored, StoredFacts, useStored } from "./stored";
import { deleteImport, resetAll } from "./upkeep";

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

function DataCard({
	plays,
	skips,
	stored,
	again,
	focus,
}: {
	plays: number;
	skips: number;
	stored: Stored | undefined;
	again: () => void;
	focus: boolean;
}) {
	const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
	const [gone, setGone] = useState<number | null>(null);
	const { busy: importing } = useImportState();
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
	const [count, , skips] = usePlayCount();
	const [stored, again] = useStored();
	const plays = count ?? 0;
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
			<div className="content sources settings">
				<OptionsCard entries={plays + skips} trail={stored?.trail} focus={show === "private"} />
				<OutboundCard />
				<DataCard plays={plays} skips={skips} stored={stored} again={again} focus={show === "data"} />
			</div>
		</>
	);
}
