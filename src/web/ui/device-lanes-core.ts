/** The device lanes, the part without a page: which months belong together, and which one is meant. */
import { type DataTrail, monthOf, type TrailDevice } from "../../shared/io/data-trail";
import { cutsBetween, slotAt } from "./components/readout-core";

/** The time axis in calendar months: the first one, and how many. Every month is equally wide. */
export interface MonthAxis {
	from: number;
	count: number;
}

/** From the first entry's month to the last one's, and wide enough for months counted in another time zone. */
export function axisOf(trail: Pick<DataTrail, "first" | "last" | "devices">): MonthAxis {
	let from = monthOf(trail.first);
	let to = monthOf(trail.last);
	for (const { months } of trail.devices) {
		if (!months?.length) continue;
		from = Math.min(from, months[0][0]);
		to = Math.max(to, months[months.length - 1][0]);
	}
	return { from, count: to - from + 1 };
}

/**
 * The pieces of a lane as [first month, last month]: months with plays that follow each other are one
 * piece, a month without plays ends it. Without months it is one piece from the first play to the last.
 */
export function piecesOf(d: TrailDevice): [number, number][] {
	if (!d.months) return [[monthOf(d.first), monthOf(d.last)]];
	const out: [number, number][] = [];
	for (const [month] of d.months) {
		const piece = out[out.length - 1];
		if (piece && piece[1] === month - 1) piece[1] = month;
		else out.push([month, month]);
	}
	return out;
}

/** What can be read: a month with plays on one device. */
export interface LaneMark {
	lane: number;
	month: number;
	plays: number;
}

/** Lane by lane, oldest month first. A device without months has one mark, at its last play. */
export function marksOf(devices: readonly TrailDevice[]): LaneMark[] {
	return devices.flatMap((d, lane) =>
		(d.months ?? [[monthOf(d.last), d.plays]]).map(([month, plays]) => ({ lane, month, plays })),
	);
}

/** Where a lane's marks start and end in the list, the end not included. */
function laneRange(marks: readonly LaneMark[], lane: number): [number, number] {
	const from = marks.findIndex((m) => m.lane === lane);
	let to = from;
	while (to >= 0 && marks[to]?.lane === lane) to++;
	return [from, to];
}

/** The mark of a lane nearest to `x` pixels from the axis' start; a gap belongs to the nearer end. */
export function markAt(
	marks: readonly LaneMark[],
	lane: number,
	x: number,
	width: number,
	axis: MonthAxis,
	now: number | null,
): number {
	const [from, to] = laneRange(marks, lane);
	const month = width / axis.count;
	const cuts = cutsBetween(
		marks.slice(from, to).map((m) => [(m.month - axis.from) * month, (m.month - axis.from + 1) * month] as const),
	);
	return from + slotAt(x, cuts, now !== null && now >= from && now < to ? now - from : null);
}

/**
 * Where a key leads: left and right to the device's month before or after, over any gap; up and down to
 * the nearest month of the next device; Home and End to the device's first and last month.
 */
export function stepMark(marks: readonly LaneMark[], key: string, i: number): number | null {
	const { lane, month } = marks[i];
	const [from, to] = laneRange(marks, lane);
	if (key === "Home") return from;
	if (key === "End") return to - 1;
	if (key === "ArrowLeft") return Math.max(from, i - 1);
	if (key === "ArrowRight") return Math.min(to - 1, i + 1);
	if (key !== "ArrowUp" && key !== "ArrowDown") return null;
	const [first, end] = laneRange(marks, lane + (key === "ArrowUp" ? -1 : 1));
	if (first < 0) return i;
	let best = first;
	for (let n = first; n < end; n++)
		if (Math.abs(marks[n].month - month) < Math.abs(marks[best].month - month)) best = n;
	return best;
}
