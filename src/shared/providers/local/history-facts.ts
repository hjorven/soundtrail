/** What Settings has to know about the imported history, from one pass over its fast copy. */
import { isPlay } from "./aggregate";
import { joined } from "./one-history";
import { storedHistory } from "./stored-history";

export interface HistoryFacts {
	/** Plays from private sessions, whether they count or not. */
	privatePlays: number;
	/** Some rows came with the address of a cover (a backup or CSV file can hold them). */
	pictures: boolean;
}

export async function historyFacts(): Promise<HistoryFacts> {
	const facts: HistoryFacts = { privatePlays: 0, pictures: false };
	await storedHistory.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const e of rows) {
			if (e.incognito && isPlay(e)) facts.privatePlays++;
			if (e.albumArt) facts.pictures = true;
		}
	});
	// Pictures of the plays from ListenBrainz come with them.
	facts.pictures ||= !!(await joined())?.added.some((e) => e.albumArt);
	return facts;
}
