/** What the time ruler asks for: the plays per day, and answers quick enough to follow a drag. */
import type { PlayEvent } from "../../types/play-event";
import type { PlayTimeline } from "../types";
import type { HistoryStore } from "./local-provider";

interface Index {
	firstPlayAt: number | undefined;
	daily: ReadonlyMap<string, { count: number }>;
}

export function timelineOf({ firstPlayAt, daily }: Index): PlayTimeline {
	return { firstPlayAt, days: [...daily].map(([date, d]) => ({ date, count: d.count })) };
}

/** Longer histories are read from the disk for every step, as always: their rows would take too much memory. */
const MOST_ROWS = 60_000;
/** The rows are let go when nothing was dragged for so long. */
const KEEP_MS = 30_000;

/**
 * Reading a period from the disk takes a third of a second for 20,000 plays, most of it the
 * reading. While the ruler is in use, the rows stay in memory and only the counting is left.
 */
export function rowsInHand(store: Pick<HistoryStore, "forEachPlayEventChunk">) {
	let rows: PlayEvent[] | null = null;
	let taking: Promise<void> | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** A new history makes what is being read worthless. */
	let round = 0;

	function drop(): void {
		round++;
		clearTimeout(timer);
		rows = null;
		taking = null;
	}

	async function read(): Promise<void> {
		const mine = round;
		const all: PlayEvent[] = [];
		await store.forEachPlayEventChunk(0, Number.MAX_SAFE_INTEGER, (chunk) => {
			if (all.length <= MOST_ROWS) for (const e of chunk) all.push(e);
		});
		if (mine === round && all.length <= MOST_ROWS) rows = all;
	}

	/** First row at or after `t`; the store gives them in order of time. */
	function at(all: PlayEvent[], t: number): number {
		let lo = 0;
		let hi = all.length;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			if (all[mid].startedAt < t) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}

	return {
		drop,
		take(): Promise<void> {
			clearTimeout(timer);
			timer = setTimeout(drop, KEEP_MS);
			(timer as { unref?: () => void }).unref?.();
			taking ??= read().catch(drop);
			return taking;
		},
		async each(start: number, end: number, onChunk: (rows: PlayEvent[]) => void): Promise<void> {
			if (rows) onChunk(rows.slice(at(rows, start), at(rows, end)));
			else await store.forEachPlayEventChunk(start, end, onChunk);
		},
	};
}
