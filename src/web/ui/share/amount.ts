/** What a card says next to an entry: the measure the list is ranked by, so the order reads right. */
import { t } from "../../../shared/i18n/i18n";
import type { TopTrack } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { duration, num, plays, shortDuration } from "../components/format";
import type { Receipt } from "./card-receipt";

/** "465 plays", or "2 days 20 hr" when ranked by time. Without either where the source has no numbers. */
export function amount(x: { count?: number; durationMs?: number }, rank: RankMode): string | undefined {
	if (rank === "minutes" && x.durationMs !== undefined) return duration(x.durationMs);
	return x.count === undefined ? undefined : plays(x.count);
}

/** The receipt's line items and what its right column counts. One measure for the whole column. */
export function receiptItems(tracks: TopTrack[], rank: RankMode): Pick<Receipt, "items" | "column"> {
	const byTime = rank === "minutes" && tracks.every((x) => x.durationMs !== undefined);
	const value = (x: TopTrack) => {
		if (byTime) return shortDuration(x.durationMs ?? 0);
		return x.count === undefined ? undefined : num(x.count);
	};
	return {
		column: byTime ? t("Time") : t("Plays"),
		items: tracks.map((x) => ({ name: x.name, sub: x.artistName, value: value(x) })),
	};
}
