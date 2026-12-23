/** The longest skip and the shortest play of the whole imported history, private sessions included. */
import { EVENTS, listen } from "../../constants/events";
import { noLimits, type PlayLimits, widen } from "../../io/play-limits";
import { storedHistory } from "./stored-history";

let known: PlayLimits | null = null;
let writes = 0;
listen(EVENTS.PLAY_RECORDED, () => {
	known = null;
	writes++;
});

/** At once when they were read since the last write, else null. */
export const knownLimits = (): PlayLimits | null => known;

export async function storedLimits(): Promise<PlayLimits> {
	if (known) return known;
	const before = writes;
	const limits = noLimits();
	await storedHistory.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) widen(limits, e);
	});
	if (writes === before) known = limits;
	return limits;
}
