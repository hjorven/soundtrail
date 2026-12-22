/**
 * The play history as one compact record, so a visit doesn't have to read every row again.
 *
 * Reading 200,000 rows from the database takes seconds, and nothing in them changes between two
 * imports. This copy holds what the rows have in common (song, artist, album) once and keeps
 * three numbers per play. It is made at the first read after the history changed, and stays valid
 * until the next write: import, delete, or the marks for private sessions.
 *
 * The rows stay the truth. Whatever writes, exports or backs up plays reads them, never this.
 */
import { EVENTS, listen } from "../constants/events";
import { pacer } from "../io/pause";
import type { PlayEvent } from "../types/play-event";
import { countPlayEvents, recentPlayEvents as newestRows, forEachPlayEventChunk as readRows } from "./play-events";
import { v3Delete, v3Get, v3Put } from "./v3-db";

const KEY = "fast-history";
/** Raise it when the shape below changes: copies of another version are made again. */
const VERSION = 1;

/** What repeats from play to play of the same song. */
type Shared = Omit<PlayEvent, "id" | "startedAt" | "endedAt" | "playedMs">;

interface Copy {
	version: number;
	/** The state of the history it was made from. */
	stamp: string;
	shared: Shared[];
	/** One entry per row, in order of their start: which of `shared`, and its own numbers. */
	of: Uint32Array;
	start: Float64Array;
	end: Float64Array;
	played: Float64Array;
}

/** Shows every write to the history, also those of other tabs; "" when this browser can't say. */
type Stamp = () => string;

let memory: { stamp: string; copy: Promise<Copy> } | null = null;
// The stamp may not have been saved (storage full); writes of this page say so themselves.
listen(EVENTS.PLAY_RECORDED, () => {
	memory = null;
});

async function make(stamp: string): Promise<Copy> {
	const shared: Shared[] = [];
	const known = new Map<string, number>();
	const of: number[] = [];
	const start: number[] = [];
	const end: number[] = [];
	const played: number[] = [];
	await readRows(0, Number.MAX_SAFE_INTEGER, (rows) => {
		for (const { id: _id, startedAt, endedAt, playedMs, ...rest } of rows) {
			const key = JSON.stringify(rest);
			let at = known.get(key);
			if (at === undefined) {
				at = shared.push(rest) - 1;
				known.set(key, at);
			}
			of.push(at);
			start.push(startedAt);
			end.push(endedAt);
			played.push(playedMs);
		}
	});
	return {
		version: VERSION,
		stamp,
		shared,
		of: Uint32Array.from(of),
		start: Float64Array.from(start),
		end: Float64Array.from(end),
		played: Float64Array.from(played),
	};
}

/**
 * Whether a saved copy can be read row by row. One that was cut short or has another shape than this
 * version writes would break every page at every visit, and nothing but a new import would end that.
 */
function isWhole(c: Copy, rows: number): boolean {
	const lists = [c.start, c.end, c.played];
	if (!lists.every((l) => l instanceof Float64Array && l.length === rows)) return false;
	if (!(c.of instanceof Uint32Array) || c.of.length !== rows || !Array.isArray(c.shared)) return false;
	const named = (s: Shared) =>
		[s?.trackUri, s?.trackName, s?.artistUri, s?.artistName].every((text) => typeof text === "string");
	if (!c.shared.every(named)) return false;
	return c.of.every((at) => at < c.shared.length) && c.start.every((t, i) => i === 0 || t >= c.start[i - 1]);
}

async function save(copy: Copy, stampNow: Stamp): Promise<void> {
	if (stampNow() !== copy.stamp) return;
	await v3Put("meta", copy, KEY);
	// Deleted or changed in another tab while it was being written: nothing of it may stay.
	if (stampNow() !== copy.stamp) await forgetFastHistory();
}

/** Deletes the copy. Part of deleting the imported history. */
export async function forgetFastHistory(): Promise<void> {
	memory = null;
	await v3Delete("meta", KEY);
}

async function load(stamp: string, stampNow: Stamp): Promise<Copy> {
	// A blocked database or a copy that can't be read costs time, never the page.
	const [saved, rows] = await Promise.all([v3Get<Copy>("meta", KEY).catch(() => undefined), countPlayEvents()]);
	if (saved?.version === VERSION && saved.stamp === stamp && isWhole(saved, rows)) return saved;
	const copy = await make(stamp);
	// Without rows there is nothing to copy, and after deleting the import nothing should be left.
	if (copy.start.length) void save(copy, stampNow).catch(() => {});
	return copy;
}

/** Reads the history through its copy. `stampNow` names the state of the stored rows. */
export function fastHistory(stampNow: Stamp) {
	/** Null when nothing tells whether the copy still fits: then the rows are read. */
	function current(): Promise<Copy> | null {
		const stamp = stampNow();
		if (!stamp) return null;
		if (memory?.stamp !== stamp) {
			const mine = { stamp, copy: load(stamp, stampNow) };
			memory = mine;
			mine.copy.catch(() => {
				if (memory === mine) memory = null;
			});
		}
		return memory.copy;
	}

	return {
		/** Same rows in the same order as the function of this name in play-events.ts, without their ids. */
		async forEachPlayEventChunk(
			from: number,
			to: number,
			onChunk: (rows: PlayEvent[]) => void | Promise<void>,
		): Promise<void> {
			const copy = await current();
			if (!copy) return readRows(from, to, onChunk);
			let i = firstFrom(copy.start, from);
			const stop = firstFrom(copy.start, to);
			const pacing = pacer();
			while (i < stop) {
				const rows: PlayEvent[] = [];
				for (const until = Math.min(stop, i + CHUNK); i < until; i++) rows.push(rowAt(copy, i));
				await onChunk(rows);
				if (pacing.due()) await pacing.now();
			}
		},

		/** The newest rows, newest first. */
		async recentPlayEvents(limit: number): Promise<PlayEvent[]> {
			const copy = await current();
			if (!copy) return newestRows(limit);
			const n = copy.start.length;
			return Array.from({ length: Math.min(limit, n) }, (_, i) => rowAt(copy, n - 1 - i));
		},

		/** When the newest row started; undefined when there is none or the copy isn't in use. */
		async newestStart(): Promise<number | undefined> {
			return (await current())?.start.at(-1);
		},
	};
}

/** Rows handed over at once; between two of these the page can answer a click. */
const CHUNK = 1000;

const rowAt = (c: Copy, i: number): PlayEvent => ({
	...c.shared[c.of[i]],
	startedAt: c.start[i],
	endedAt: c.end[i],
	playedMs: c.played[i],
});

/** Index of the first row that starts at `t` or later. */
function firstFrom(start: Float64Array, t: number): number {
	let lo = 0;
	let hi = start.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (start[mid] < t) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}
