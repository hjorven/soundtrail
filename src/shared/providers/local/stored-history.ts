/** The imported history as the pages read it: through the fast copy, which follows every change of the rows. */
import { fastHistory } from "../../storage/fast-history";
import { lastWriteAt } from "../../storage/play-events";
import { markedStamp } from "./private-plays";

export const storedHistory = fastHistory(() => {
	const written = lastWriteAt();
	return written ? `${written}|${markedStamp()}` : "";
});
