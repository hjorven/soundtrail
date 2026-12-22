/** Said before something is shared: plays from private sessions are part of it, and how to leave them out. */
import { useSetting } from "../../app/hooks/useSetting";
import { t, tn } from "../../shared/i18n/i18n";
import type { Summary } from "../../shared/providers/types";
import { num } from "./components/format";

/** `summary`: of the period that is shared. Only imported history knows about private sessions. */
export function PrivateNote({ summary }: { summary: Summary | undefined }) {
	const [counts] = useSetting("countPrivate");
	const n = summary?.privatePlays ?? 0;
	if (!counts || n === 0) return null;
	return (
		<p className="note">
			{tn(n, "{n} play from a private session counts here.", "{n} plays from private sessions count here.", num(n))}{" "}
			<a className="link" href="#/settings?show=private">
				{t("Leave them out")}
			</a>
		</p>
	);
}
