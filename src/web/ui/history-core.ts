/** The history as a trail, the part without a page: which plays belong together, and on which day they were. */
import { dateKey } from "../../shared/providers/periods";
import type { RecentPlay } from "../../shared/providers/types";

/** A shorter silence is none worth naming. From one start to the next it is longer than nearly every song. */
export const PAUSE_MS = 30 * 60_000;

export interface TrailPlay {
	play: RecentPlay;
	/** Place in the whole list, 0 = newest. */
	index: number;
	/** The silence before this play, when that is a pause. Without a known end of the plays, the time between the two starts. */
	pause?: number;
	/** How the line goes on to the newer and to the older play. */
	up?: "line" | "dots";
	down?: "line" | "dots";
}

export interface TrailDay {
	/** Local date, YYYY-MM-DD */
	date: string;
	plays: TrailPlay[];
}

/** Newest first, as the sources give it, split into local days. */
export function trailDays(plays: readonly RecentPlay[]): TrailDay[] {
	const days: TrailDay[] = [];
	let up: TrailPlay["up"];
	plays.forEach((play, index) => {
		const older = plays[index + 1];
		const between = older ? (play.silence ?? play.playedAt - older.playedAt) : 0;
		const pause = between >= PAUSE_MS ? between : undefined;
		const down = older && (pause ? "dots" : "line");
		const date = dateKey(play.playedAt);
		if (days[days.length - 1]?.date !== date) days.push({ date, plays: [] });
		days[days.length - 1].plays.push({ play, index, pause, up, down });
		up = down;
	});
	return days;
}
