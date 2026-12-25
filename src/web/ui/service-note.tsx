/**
 * Above 10,000 plays in a period ListenBrainz's own statistics are shown. They are hours to days old,
 * split days in UTC, and learn of imports and deletions up to two weeks late. Wherever numbers from them
 * are, these words are as well: in full above a page, once for all numbers on it, and in short on what
 * leaves it.
 */
import { useApp } from "../../app/state";
import { longDate } from "../../shared/i18n/dates";
import { t, tn } from "../../shared/i18n/i18n";
import type { Summary } from "../../shared/providers/types";
import { num } from "./components/format";
import { type Query, useStat } from "./data";
import type { Page } from "./shell/routes";
import { useYearWindow } from "./year-window";

type Service = Summary["service"];

/** In a few words, for a picture and the text beside it; undefined while nothing is known to be wrong. */
export function serviceGap(service: Service, source: string): string | undefined {
	if (service?.missing) return t("{source} hasn't counted all plays yet", { source });
	if (service?.removed) return t("{source} still counts deleted plays", { source });
	return undefined;
}

/** In full. `lists`: only the lists are from the service, the plays are live (all time). */
export function serviceText(service: Service, source: string, lists = false): string | undefined {
	if (!service) return undefined;
	const says = { source, date: longDate(service.countedAt) };
	const { missing, removed } = service;
	return [
		lists
			? t("You have so many plays that {source} counts artists, tracks and albums itself, last on {date}.", says)
			: t(
					"You have so many plays here that {source} counts them itself, last on {date}. Its days begin at midnight UTC.",
					says,
				),
		missing &&
			tn(
				missing,
				"At least {n} of your plays isn't in there yet.",
				"At least {n} of your plays aren't in there yet.",
				num(missing),
			),
		removed &&
			tn(
				removed,
				"At least {n} deleted play is still in there.",
				"At least {n} deleted plays are still in there.",
				num(removed),
			),
		// Always: an import and a deletion at the same time cancel out, and then nothing is known.
		t("Imports and deletions from the last two weeks may not be counted yet."),
	]
		.filter(Boolean)
		.join(" ");
}

/**
 * Which numbers of the service a page shows: those of the period in the bar, those of this year, or none.
 * Every page is named, so a new one can't go without an answer.
 */
export const SHOWS: Record<Page, "period" | "year" | null> = {
	"": "period",
	year: "year",
	tracks: "period",
	track: "period",
	artists: "period",
	artist: "period",
	albums: "period",
	album: "period",
	compare: "period",
	times: "period",
	share: "period",
	// The service has no genres, and the plays themselves are always live.
	genres: null,
	genre: null,
	history: null,
	datatrail: null,
	// All time, whatever the period: the page says it beside its own list.
	charts: null,
	// No numbers from it.
	sources: null,
	settings: null,
};

/** The summary the note of a page goes by. */
function useCounted(page: Page): Query<Summary> {
	const { providerId } = useApp();
	const year = useYearWindow(new Date().getFullYear());
	const shows = SHOWS[page];
	return useStat<Summary>("summary", {
		window: shows === "year" ? year : undefined,
		off: providerId !== "listenbrainz" || !shows,
	});
}

export function ServiceNote({ page }: { page: Page }) {
	const { provider, periodId } = useApp();
	const q = useCounted(page);
	const lists = periodId === "all-time" && SHOWS[page] === "period";
	const text = q.old ? undefined : serviceText(q.data?.service, provider.name, lists);
	if (!text) return null;
	return (
		<p className="status-line">
			<span className="sl-text">{text}</span>
		</p>
	);
}

/** For numbers of other periods than the one in the bar; nothing while the note of the page says it already. */
export function OtherServiceNote({ page, sides }: { page: Page; sides: { service?: Service; lists: boolean }[] }) {
	const { provider } = useApp();
	const q = useCounted(page);
	const side = sides.find((s) => s.service);
	if (!side || (!q.old && q.data?.service)) return null;
	return <p className="note">{serviceText(side.service, provider.name, side.lists)}</p>;
}
