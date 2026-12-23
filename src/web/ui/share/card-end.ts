/** Whether a card can say up to which day its numbers reach. */
import type { PeriodId } from "../../../shared/providers/periods";
import type { Summary } from "../../../shared/providers/types";
import { dataBeside, type Query } from "../data";

/** Their data can end days before today: an older export, or statistics that are counted now and then. */
const CAN_END_EARLY = new Set(["local", "listenbrainz"]);

/**
 * True when nobody knows the last day of the card: only the summary says where the data ends, and the one
 * there is, is from another time than the card's main numbers. All time names no last day.
 */
export const endUnknown = (
	providerId: string,
	period: PeriodId,
	summary: Query<Summary>,
	main: Query<object>,
): boolean =>
	CAN_END_EARLY.has(providerId) &&
	period !== "all-time" &&
	summary.data !== undefined &&
	dataBeside(summary, main) === undefined;
