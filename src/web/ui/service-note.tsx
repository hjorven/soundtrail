/**
 * Above 10,000 plays in a period ListenBrainz's own statistics are shown. They are hours to days old
 * and split days in UTC, so the page says both, once, above all the numbers they are in.
 */
import { useApp } from "../../app/state";
import { longDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import type { Summary } from "../../shared/providers/types";
import { useStat } from "./data";
import { useYearWindow } from "./year-window";

const PAGES = new Set(["", "year", "artists", "tracks", "albums", "times", "share", "compare"]);

export function ServiceNote({ page }: { page: string }) {
	const { provider, providerId, periodId } = useApp();
	const year = useYearWindow(new Date().getFullYear());
	const ofYear = page === "year";
	const q = useStat<Summary>("summary", {
		window: ofYear ? year : undefined,
		off: providerId !== "listenbrainz" || !PAGES.has(page),
	});
	const at = q.old ? undefined : q.data?.service?.countedAt;
	if (at === undefined) return null;
	const says = { source: provider.name, date: longDate(at) };
	return (
		<p className="status-line">
			<span className="sl-text">
				{periodId === "all-time" && !ofYear
					? t("You have so many plays that {source} counts artists, tracks and albums itself, last on {date}.", says)
					: t(
							"You have so many plays here that {source} counts them itself, last on {date}. Its days begin at midnight UTC.",
							says,
						)}
			</span>
		</p>
	);
}
