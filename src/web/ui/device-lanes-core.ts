/** The device lanes, the part without a page: which months belong together, and which one is meant. */
import { type DataTrail, monthOf, namesModel, type TrailDevice } from "../../shared/io/data-trail";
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

/** When a month starts, in local time. */
export const monthStart = (month: number): number => new Date(Math.floor(month / 12), month % 12, 1).getTime();

/**
 * From when to when a device was used, for its months in words. Its months say it where they are there:
 * they were counted at the import, maybe in another time zone, and the lane shows those.
 */
export function spanOf(d: TrailDevice): [first: number, last: number] {
	if (!d.months?.length) return [d.first, d.last];
	return [monthStart(d.months[0][0]), monthStart(d.months[d.months.length - 1][0])];
}

/** How many devices the list has when it leaves some out, else null. Entries without a platform are no device. */
export function cutTo(trail: Pick<DataTrail, "devices" | "deviceCount">): number | null {
	const n = trail.devices.filter((d) => d.family !== "unknown").length;
	return n < trail.deviceCount ? n : null;
}

/** Devices named by model, of all; null when only a cut list is left to count in. */
export function namedDevices(trail: Pick<DataTrail, "devices" | "deviceCount" | "namedCount">): number | null {
	if (trail.namedCount !== undefined) return trail.namedCount;
	return cutTo(trail) === null ? trail.devices.filter(namesModel).length : null;
}

/** Room for a year over the axis, with a gap to the next, and half of what its digits take; in pixels at a 16 px font. */
const YEAR_PX = 44;
const HALF_YEAR_PX = 14;

/**
 * The years over an axis `width` pixels wide: whether the first one stands at its left edge, and the others
 * where they begin, as many as fit side by side, counted back from the newest. Where the first would leave
 * no room for the only other one it goes, because most of the lane lies in the other. `font` is the page's
 * font size in pixels: the labels grow with it.
 */
export function yearTicks(axis: MonthAxis, width: number, font = 16): { first: boolean; ticks: [number, number][] } {
	const room = (YEAR_PX * font) / 16;
	const half = (HALF_YEAR_PX * font) / 16;
	const month = width / axis.count;
	if (month <= 0) return { first: true, ticks: [] };
	const firstYear = Math.floor(axis.from / 12);
	const every = Math.max(1, Math.ceil(room / (12 * month)));
	const all: [number, number][] = [];
	for (let y = Math.floor((axis.from + axis.count - 1) / 12); y > firstYear; y -= every) {
		const x = (y * 12 - axis.from) * month;
		if (x >= half && x < width - half) all.unshift([y, x]);
	}
	const beside = all.filter(([, x]) => x > room * 1.5);
	return beside.length > 0 || all.length === 0 ? { first: true, ticks: beside } : { first: false, ticks: all };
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
