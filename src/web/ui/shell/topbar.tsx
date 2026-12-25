/** Top bar, one line on every page: the period, the Share button and the source. */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { type FixedPeriod, freeDays, type PeriodId, periodLabel } from "../../../shared/providers/periods";
import { announce } from "../a11y";
import { Choice, SrOnly } from "../components/basics";
import { upTo } from "../components/format";
import { Icon } from "../components/icons";
import { useAnyBusy } from "../data";
import { leaveLink, navigate, shareLink, shareYear, useRoute } from "../route";
import { PickMenu } from "../sheet";
import { available, SOURCE_IDS, shortSourceName, sourceDetail, sourceName } from "./active-source";
import { NO_PERIOD, type Page } from "./routes";

/** Short labels; the page heading carries the full name ("Last 4 weeks"). */
const CHIP: Record<FixedPeriod, string> = {
	today: t("Today"),
	"this-week": t("This week"),
	"this-month": t("This month"),
	"last-month": t("Last month"),
	"last-4-weeks": t("4 weeks"),
	"last-6-months": t("6 months"),
	"this-year": t("This year"),
	"all-time": t("All time"),
};

const chipText = (p: PeriodId) => CHIP[p as FixedPeriod] ?? periodLabel(p);

/** No card to share: Share itself, and the pages without stats of a period or a year. */
const NO_SHARE = new Set<Page>(["share", "sources", "settings", "datatrail", "charts"]);

function SourceSwitch({ count, dataEnd }: { count: number | null; dataEnd: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<PickMenu
			title={t("Show stats from")}
			className="source-btn"
			value={providerId}
			options={ids.map((id) => ({
				value: id,
				label: sourceName(id),
				subs: [sourceDetail(id, count), id === "local" && dataEnd !== null ? upTo(dataEnd) : undefined],
			}))}
			onPick={setProvider}
			link={{ label: t("Manage sources"), onOpen: () => navigate("#/sources") }}
		>
			<span className="source-btn-label">{t("Source")}</span>
			{/* On the narrowest phones an icon stands in for the name, so the period fits beside it. */}
			<span className="source-btn-icon" aria-hidden="true">
				<Icon name="sources" size={18} />
			</span>
			<span className="source-btn-name">{shortSourceName(providerId)}</span>
		</PickMenu>
	);
}

/** Below this width the periods are always one button (style: topbar.css). */
const PHONE = 560;

/**
 * Whether all periods fit side by side. They are measured, because their width depends on the
 * language, the source and the browser's font size. `key` changes with the set of periods.
 */
function useFits(room: RefObject<HTMLElement>, key: string): boolean {
	const [fits, setFits] = useState(true);
	const need = useRef({ key: "", rem: 0 });
	useLayoutEffect(() => {
		const el = room.current;
		if (!el) return;
		const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		if (need.current.key !== key) {
			need.current = { key, rem: 0 };
			// Shown once to be measured; this effect runs again before anything is painted.
			if (!fits) return setFits(true);
		}
		const measure = () => {
			const row = el.querySelector<HTMLElement>(".chips .choice-options");
			if (row) need.current.rem = row.offsetWidth / rem();
			setFits(innerWidth >= PHONE && need.current.rem * rem() <= el.clientWidth + 1);
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		const row = el.querySelector(".chips .choice-options");
		// The web font can arrive after the first measure and is wider or narrower.
		if (row) ro.observe(row);
		return () => ro.disconnect();
	}, [room, key, fits]);
	return fits;
}

/**
 * Period: one choice out of eight, filtering the same page. Where they all fit in one line they
 * are chips (Material 3: a single-select filter chip row), underneath a radio group with one tab
 * stop. Where they don't, one button opens them as a menu.
 */
function PeriodPicker({ dataEnd }: { dataEnd: number | null }) {
	const { provider, providerId, periodId, setPeriod } = useApp();
	const route = useRoute();
	const room = useRef<HTMLDivElement>(null);
	const fits = useFits(room, provider.periods.join());
	// Cards for a whole year: no period is chosen, and every one of them leads out.
	const year = shareYear(route, provider.id);
	const pick = (p: PeriodId) => {
		leaveLink();
		setPeriod(p);
	};
	// The numbers below change without a word; say so once the new ones are there.
	const busy = useAnyBusy();
	const said = useRef(periodId);
	useEffect(() => {
		if (said.current === periodId || busy) return;
		const settled = setTimeout(() => {
			said.current = periodId;
			announce(t("Now showing: {period}", { period: periodLabel(periodId) }));
		}, 400);
		return () => clearTimeout(settled);
	}, [periodId, busy]);
	// Days picked on the time ruler stand first, so the menu shows what is chosen.
	const inMenu: PeriodId[] = freeDays(periodId) && year === null ? [periodId, ...provider.periods] : provider.periods;
	const end = providerId === "local" && dataEnd !== null ? upTo(dataEnd) : undefined;
	return (
		<div className="period" ref={room}>
			{fits ? (
				<Choice
					variant="chips"
					legend={t("Period")}
					hideLegend
					className="chips"
					value={year === null ? periodId : ("" as PeriodId)}
					onChange={pick}
					options={provider.periods.map((p) => ({ value: p, label: chipText(p) }))}
				/>
			) : (
				<>
					<PickMenu
						title={t("Period")}
						note={end}
						className="source-btn period-btn"
						value={year === null ? periodId : null}
						options={inMenu.map((p) => ({ value: p, label: periodLabel(p) }))}
						onPick={pick}
					>
						<SrOnly>{t("Period")}: </SrOnly>
						<span className="period-btn-name">{year ?? chipText(periodId)}</span>
					</PickMenu>
					{end && <span className="data-end">{end}</span>}
				</>
			)}
		</div>
	);
}

export function TopBar({ count, dataEnd }: { count: number | null; dataEnd: number | null }) {
	const { providerId } = useApp();
	const { page, params } = useRoute();
	return (
		<div className={`topbar${page === "year" ? " is-still" : ""}`}>
			{NO_PERIOD.has(page) ? (
				<div className="period">
					{providerId === "local" && dataEnd !== null && <span className="data-end">{upTo(dataEnd)}</span>}
				</div>
			) : (
				<PeriodPicker dataEnd={dataEnd} />
			)}
			{/* Share sits with the period it will show, left of the source. */}
			{!NO_SHARE.has(page) && (
				<a className="btn-outline is-small topbar-share" href={shareLink(page, params)}>
					<Icon name="share" size={16} />
					<span className="topbar-share-name">{t("Share")}</span>
				</a>
			)}
			<SourceSwitch count={count} dataEnd={dataEnd} />
		</div>
	);
}
