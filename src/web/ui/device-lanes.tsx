/**
 * Devices as lanes on one time axis, filled in the months with plays: a new
 * phone shows as one lane ending and the next beginning, and a device that lay
 * in a drawer for years shows the gap. Months in a row are one piece, because
 * twelve years on a phone leave two pixels for a month. Both ends of a piece
 * are values, so both are rounded. How many plays a month has is read, not
 * drawn: a lane says when, the number behind it how much.
 *
 * Mint marks #1, the device with the most plays, as in every other chart and
 * list, and none when two share the lead; the lanes are in that order. The
 * years stand on top, where the first lane needs them.
 */
import { type CSSProperties, useMemo, useState } from "react";
import { monthRange, monthYear } from "../../shared/i18n/dates";
import { t, tn } from "../../shared/i18n/i18n";
import { type DataTrail, namesModel, type TrailDevice } from "../../shared/io/data-trail";
import { ChartFigure } from "./components/charts";
import { num } from "./components/format";
import { Icon } from "./components/icons";
import { cutsOf, useReadout } from "./components/readout";
import { slotAt } from "./components/readout-core";
import { deviceCode, deviceDetail, deviceName, plays, useWidth } from "./datatrail-parts";
import {
	axisOf,
	cutTo,
	markAt,
	marksOf,
	monthStart,
	namedDevices,
	piecesOf,
	spanOf,
	stepMark,
	yearTicks,
} from "./device-lanes-core";
import { Enter } from "./fx/motion";
import { soleWinner } from "./winner";

/** Lanes shown before "Show all". */
const SHORT_LANES = 8;

const about = (d: TrailDevice) => [deviceName(d), deviceCode(d), deviceDetail(d)].filter(Boolean).join(", ");
const monthName = (month: number) => monthYear(monthStart(month));
const rootFont = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

export function DeviceLanes({ trail }: { trail: DataTrail }) {
	const [all, setAll] = useState(false);
	const [years, width] = useWidth<HTMLSpanElement>();
	const list = trail.devices;
	const shown = all ? list : list.slice(0, SHORT_LANES);
	const axis = useMemo(() => axisOf(trail), [trail]);
	const marks = useMemo(() => marksOf(all ? list : list.slice(0, SHORT_LANES)), [list, all]);
	const lanes = useMemo(() => list.map(piecesOf), [list]);
	const top = soleWinner(list.map((d) => d.plays));
	const most = Math.max(1, ...marks.map((m) => m.plays));
	/** The busiest month of the first device: the reading starts there. */
	const first = marks.filter((m) => m.lane === 0);
	const rest = Math.max(
		0,
		first.findIndex((m) => m.plays === Math.max(...first.map((x) => x.plays))),
	);
	const middle = (month: number) => (month - axis.from + 0.5) / axis.count;
	const tip = (i: number) => {
		const m = marks[i];
		const d = m && list[m.lane];
		if (!d) return "";
		return `${deviceName(d)}, ${d.months ? monthName(m.month) : monthRange(...spanOf(d))}: ${plays(m.plays)}`;
	};
	const read = useReadout({
		label: t("Devices"),
		count: marks.length,
		rest,
		top: top === 0 ? rest : -1,
		tip,
		height: (i) => marks[i].plays / most,
		at: (el, x, y, now) => {
			const lane = slotAt(
				y,
				cutsOf(el.querySelectorAll(".dt-lane"), "y"),
				now === null ? null : (marks[now]?.lane ?? null),
			);
			const box = el.querySelectorAll(".dt-lane-track")[lane].getBoundingClientRect();
			return markAt(marks, lane, x - box.left, box.width, axis, now);
		},
		anchor: (el, i) => {
			const r = el.querySelectorAll(".dt-lane-track")[marks[i].lane]?.getBoundingClientRect();
			return r ? { x: r.left + r.width * middle(marks[i].month), y: r.top - 8 } : null;
		},
		string: (el, i) => {
			const { lane, month } = marks[i];
			const piece = lanes[lane].findIndex(([from, to]) => month >= from && month <= to);
			return el.querySelectorAll(".dt-lane-track")[lane]?.querySelectorAll(".dt-span")[piece];
		},
		across: "y",
		step: (key, i) => stepMark(marks, key, Math.min(i, marks.length - 1)),
	});
	if (list.length === 0) return null;
	const reading = read.index === null ? null : marks[read.index];
	const named = list.filter(namesModel);
	const models = named
		.slice(0, 2)
		.map((d) => [deviceName(d), d.systems[d.systems.length - 1]].filter(Boolean).join(", "))
		.join("; ");
	const cut = cutTo(trail);
	const counted = list.every((d) => d.months);
	const { first: showsFirst, ticks } = yearTicks(axis, width, rootFont());
	return (
		<ChartFigure
			level={2}
			title={t("Devices")}
			summary={t("{n} since {date}", { n: num(trail.deviceCount), date: monthName(axis.from) })}
			head={[t("Device"), t("Plays")]}
			rows={list.map((d) => [
				about(d),
				[
					num(d.plays),
					monthRange(...spanOf(d)),
					d.months && tn(d.months.length, "1 month with plays", "{n} months with plays", num(d.months.length)),
				]
					.filter(Boolean)
					.join(" · "),
			])}
		>
			<div className="dt-lane is-axis" aria-hidden="true">
				<span />
				<span ref={years} className="dt-lane-ticks">
					{showsFirst && <span className="is-first">{Math.floor(axis.from / 12)}</span>}
					{ticks.map(([y, x]) => (
						<span key={y} style={{ left: `${x}px` }}>
							{y}
						</span>
					))}
				</span>
				<span />
			</div>
			<div className="readout" ref={read.ref} {...read.bind}>
				<Enter className="dt-lanes" aria-hidden="true" hold={1500}>
					{shown.map((d, lane) => (
						<div
							key={`${d.family}${d.model ?? ""}`}
							className={`dt-lane${lane === reading?.lane ? " is-read" : ""}`}
							data-tip={`${about(d)}: ${plays(d.plays)}, ${monthRange(...spanOf(d))}`}
						>
							<span className="dt-lane-name">
								<span>{deviceName(d)}</span>
								{deviceDetail(d) && <small>{deviceDetail(d)}</small>}
							</span>
							<span className="dt-lane-track">
								<span className="dt-pieces" style={{ "--i": Math.min(lane, 18) } as CSSProperties}>
									{lanes[lane].map(([from, to]) => (
										<span
											key={from}
											className={`dt-span${lane === top ? " is-peak" : ""}`}
											style={
												{
													"--from": `${((from - axis.from) / axis.count) * 100}%`,
													width: `${((to - from + 1) / axis.count) * 100}%`,
												} as CSSProperties
											}
										/>
									))}
								</span>
								{lane === reading?.lane && (
									<span className="read-ring" style={{ "--at": middle(reading.month) } as CSSProperties} />
								)}
							</span>
							<span className="dt-lane-value">{num(d.plays)}</span>
						</div>
					))}
				</Enter>
				{read.value}
			</div>
			{list.length > SHORT_LANES && (
				<button
					type="button"
					className="text-link chart-toggle dt-more"
					aria-expanded={all}
					onClick={() => setAll(!all)}
				>
					<Icon name="chevronDown" size={16} />
					{all
						? t("Show fewer")
						: cut === null
							? t("Show all {n}", { n: num(list.length) })
							: t("Show the {n} most used", { n: num(cut) })}
				</button>
			)}
			{cut !== null && (
				<p className="note dt-lanes-note">
					{t("Only the {n} most used of {total} devices are listed here and in the table.", {
						n: num(cut),
						total: num(trail.deviceCount),
					})}
				</p>
			)}
			<p className="note dt-lanes-note">
				{counted ? (
					t("A lane is filled in every month with plays, however few. Gaps are months without.")
				) : (
					<>
						{t(
							"These bars run from the first play to the last, gaps included. Import your Spotify export once more to see the months you used each device.",
						)}
						{/* A trail this old has the same link at the top of the page. */}
						{trail.rules && (
							<>
								{" "}
								<a href="#/sources?add=import">{t("Import again")}</a>
							</>
						)}
					</>
				)}
			</p>
			<p className="note">
				{named.length === 0
					? t("Your entries only name the system, not the model.")
					: list.some((d) => !d.model && d.family !== "unknown")
						? t("Some entries name the exact model: {model}. Others only say the system.", { model: models })
						: namedDevices(trail) === trail.deviceCount && list.every((d) => d.family !== "unknown")
							? t("Your entries name the exact model: {model}.", { model: models })
							: t("Some entries name the exact model: {model}.", { model: models })}
			</p>
		</ChartFigure>
	);
}
