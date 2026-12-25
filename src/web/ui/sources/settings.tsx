/** Settings page: options and your data. */
import { useEffect, useState } from "react";
import { t, tn } from "../../../shared/i18n/i18n";
import type { TrailInBackup } from "../../../shared/storage/data-trail";
import { lastWriteAt } from "../../../shared/storage/play-events";
import { type BackupKind, saveBackup, useBackupState } from "../backup";
import { Busy, SrOnly } from "../components/basics";
import { num } from "../components/format";
import { errorText } from "../data";
import { useCountError, useImportState } from "../import-store";
import { useRoute } from "../route";
import { NewsCard } from "./news";
import { OptionsCard } from "./options";
import { OutboundCard } from "./outbound";
import { Card, ConfirmButton } from "./parts";
import { usePlayCount } from "./play-count";
import { DeleteDone, type Stored, StoredFacts, useStored } from "./stored";
import { deleteImport, resetAll } from "./upkeep";

/**
 * Offered next to the question: what is deleted can't be brought back without it. The button keeps
 * the focus while it works, so Escape still closes the question.
 */
function BackupFirst({ save }: { save: () => Promise<boolean> }) {
	const [done, setDone] = useState(false);
	const making = useBackupState() !== null;
	return (
		<>
			<button
				type="button"
				className="btn-outline is-small"
				aria-disabled={making}
				onClick={async () => {
					if (making) return;
					setDone(false);
					setDone(await save());
				}}
			>
				{making ? <Busy text={t("Making the backup")} /> : t("Back up first")}
			</button>
			<span className={making || done ? "confirm-note" : "sr-only"} role="status">
				{making ? t("You can delete once the backup is done.") : done && t("The backup is in your downloads.")}
			</span>
		</>
	);
}

function backupText(trail: TrailInBackup, entries: number): string {
	if (entries === 0)
		return t(
			"The backup holds your settings and the data trail with devices, countries and shortened IP addresses. Import it under Sources to bring them back.",
		);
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
	counted,
	plays,
	skips,
	stored,
	again,
	focus,
}: {
	/** The numbers are there: 0 plays then means that nothing is imported. */
	counted: boolean;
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
	const none = counted && !entries;
	// An export without music leaves only the data trail, and a backup takes that along.
	const canSave = entries > 0 || (counted && trail === "whole");
	const making = useBackupState();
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
	const backup = async (kind: BackupKind) => {
		let saved = false;
		await attempt(async () => {
			saved = await saveBackup(kind);
		});
		return saved;
	};
	const first = canSave && <BackupFirst save={() => backup("json")} />;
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
					{canSave
						? backupText(trail, entries)
						: none
							? t("No plays are imported right now, so there is nothing to save.")
							: t("Download your imported plays.")}
				</span>
				<span className="button-row">
					{(["json", "csv"] as const).map((kind) => (
						<button
							key={kind}
							type="button"
							className="btn-outline is-small"
							disabled={kind === "csv" ? !entries : !canSave}
							aria-disabled={making !== null}
							onClick={() => making === null && backup(kind)}
						>
							{making === kind ? (
								<Busy text={t("Making the file")} />
							) : kind === "json" ? (
								t("Backup (JSON)")
							) : (
								t("Spreadsheet (CSV)")
							)}
						</button>
					))}
				</span>
			</div>
			<div className="danger-zone">
				<div className="source-row">
					<span className="source-text">
						{t("Delete Spotify export")}
						<span className="muted small block">
							{none && stored && trail === "none" && !importing
								? t("Nothing is imported right now, so there is nothing to delete.")
								: t(
										"Removes the imported plays, the data trail, and the genres and covers looked up. Connected accounts stay.",
									)}
						</span>
					</span>
					<ConfirmButton
						label={t("Delete")}
						confirm={question}
						first={first}
						wait={making !== null}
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
						wait={making !== null}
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

/** What the last count found, and as of which write: deleting is a write, too. */
let lastCount = { at: 0, any: false };

export function SettingsView() {
	const show = useRoute().params.get("show");
	const [count, , skips] = usePlayCount();
	const [stored, again] = useStored();
	const failed = !!useCountError();
	const plays = count ?? 0;
	// Until the plays are counted, the time of the last import tells: the switch for private sessions
	// is there from the start, so nothing moves down and a link to it leads there at once.
	const wrote = lastWriteAt();
	const imported = count !== null ? plays + skips > 0 : wrote === lastCount.at ? lastCount.any : wrote > 0;
	useEffect(() => {
		if (count !== null && !failed) lastCount = { at: lastWriteAt(), any: count + skips > 0 };
	}, [count, skips, failed]);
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
				<OptionsCard imported={imported} trail={stored?.trail} focus={show === "private"} />
				<OutboundCard />
				<DataCard
					counted={count !== null && !failed}
					plays={plays}
					skips={skips}
					stored={stored}
					again={again}
					focus={show === "data"}
				/>
				<NewsCard focus={show === "news"} />
			</div>
		</>
	);
}
