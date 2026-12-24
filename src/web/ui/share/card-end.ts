/** Whether a card can say up to which day its numbers reach. */
import type { PeriodId } from "../../../shared/providers/periods";
import type { Summary, TopArtist } from "../../../shared/providers/types";
import { dataBeside, type Query } from "../data";

/** Their data can end days before today: an older export, or statistics that are counted now and then. */
const CAN_END_EARLY = new Set(["local", "listenbrainz"]);

type Counted = Pick<TopArtist, "countedAt">;

const DAY = 86_400_000;
/** Which UTC day it was; nothing for numbers counted from the plays, which are from now. */
const dayOf = (at: number | undefined) => (at === undefined ? undefined : Math.floor(at / DAY));

/**
 * ListenBrainz counts its statistics one after the other. For an hour or two of every night some reach a day
 * further than others, and only the plays per day say where they end. `lists`: what is on the card beside them.
 */
export function countedApart(s: Summary, lists: (Counted[] | undefined)[], uniques: boolean): boolean {
	const playsDay = dayOf(s.service?.playsAt);
	return (uniques && !!s.service?.mixed) || lists.some((l) => !!l?.length && dayOf(l[0].countedAt) !== playsDay);
}

/**
 * True when nobody knows the last day of the card: only the summary says where the data ends, and the one
 * there is, is from another time than the card's main numbers, or was counted on another day than what else is
 * on it. All time names no last day.
 */
export const endUnknown = (
	providerId: string,
	period: PeriodId,
	summary: Query<Summary>,
	main: Query<object>,
	lists: (Counted[] | undefined)[] = [],
	uniques = false,
): boolean =>
	CAN_END_EARLY.has(providerId) &&
	period !== "all-time" &&
	summary.data !== undefined &&
	(dataBeside(summary, main) === undefined ||
		(providerId === "listenbrainz" && countedApart(summary.data, lists, uniques)));
