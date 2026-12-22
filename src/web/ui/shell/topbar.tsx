/** Top bar: period chips, the Share button and the source menu. */
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import type { PeriodId } from "../../../shared/providers/periods";
import { Choice } from "../components/basics";
import { Icon } from "../components/icons";
import { available, SOURCE_IDS, sourceDetail, sourceName } from "./active-source";

/** Short chip labels; the page heading carries the full name ("Last 4 weeks"). */
const CHIP: Record<PeriodId, string> = {
	today: t("Today"),
	"this-week": t("This week"),
	"this-month": t("This month"),
	"last-month": t("Last month"),
	"last-4-weeks": t("4 weeks"),
	"last-6-months": t("6 months"),
	"this-year": t("This year"),
	"all-time": t("All time"),
};

/**
 * Source switcher: a menu button (APG). The chevron points down because the
 * menu opens below; the menu aligns to the button's right edge so it opens
 * into the page. Keyboard: Enter/Space/↓ open and focus the checked item,
 * ↑↓ Home End move, Enter/Space choose, Escape and Tab close and return focus.
 * On phones the same menu sits at the bottom edge, where the thumb is.
 */
function SourceSwitch({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const [open, setOpen] = useState(false);
	const wrap = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const ids = SOURCE_IDS.filter((id) => available(id, count));

	const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])];
	const close = (refocus: boolean) => {
		setOpen(false);
		if (refocus) button.current?.focus();
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: items() reads the menu that just rendered
	useEffect(() => {
		if (!open) return;
		const all = items();
		(all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
		const outside = (e: Event) => {
			if (!wrap.current?.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [open]);

	const onMenuKey = (e: KeyboardEvent) => {
		const all = items();
		const i = all.indexOf(document.activeElement as HTMLElement);
		const go = (n: number) => {
			e.preventDefault();
			all[(n + all.length) % all.length]?.focus();
		};
		if (e.key === "ArrowDown") go(i + 1);
		else if (e.key === "ArrowUp") go(i - 1);
		else if (e.key === "Home") go(0);
		else if (e.key === "End") go(all.length - 1);
		else if (e.key === "Escape") {
			e.preventDefault();
			close(true);
		} else if (e.key === "Tab") setOpen(false);
	};

	return (
		<div className="switch-wrap" ref={wrap}>
			<button
				ref={button}
				type="button"
				className="source-btn"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown" || e.key === "ArrowUp") {
						e.preventDefault();
						setOpen(true);
					}
				}}
			>
				<span className="source-btn-label">{t("Source")}</span>
				{sourceName(providerId)}
				<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
					<path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				</svg>
			</button>
			{open && (
				<div className="menu" role="menu" aria-label={t("Show stats from")} ref={menu} onKeyDown={onMenuKey}>
					{ids.map((id) => (
						<button
							key={id}
							type="button"
							role="menuitemradio"
							aria-checked={providerId === id}
							tabIndex={-1}
							className="menu-item"
							onClick={() => {
								setProvider(id);
								close(true);
							}}
						>
							{/* Leading check, as in Apple and web menus; empty slot keeps names aligned. */}
							<span className="menu-check" aria-hidden="true">
								{providerId === id && <Icon name="check" size={16} />}
							</span>
							<span className="menu-text">
								<span className="menu-name">{sourceName(id)}</span>
								<span className="menu-sub">{sourceDetail(id, count)}</span>
							</span>
						</button>
					))}
					<hr className="menu-sep" />
					<button
						type="button"
						role="menuitem"
						tabIndex={-1}
						className="menu-item is-link"
						onClick={() => {
							close(false);
							location.hash = "#/sources";
						}}
					>
						<span className="menu-check" aria-hidden="true" />
						<span className="menu-text">{t("Manage sources")}</span>
						<Icon name="chevron" size={16} />
					</button>
				</div>
			)}
		</div>
	);
}

/**
 * Period: one choice out of eight, filtering the same page. Material 3 calls
 * this a single-select filter chip row (segmented buttons stop at five
 * options); underneath it is a radio group: one tab stop, arrow keys choose.
 */
export function TopBar({ count }: { count: number | null }) {
	const { provider, periodId, setPeriod } = useApp();
	const bar = useRef<HTMLDivElement>(null);
	// On a phone the row scrolls; keep the chosen period in view.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the period changes
	useLayoutEffect(() => {
		bar.current
			?.querySelector<HTMLElement>("input:checked")
			?.closest("label")
			?.scrollIntoView({ inline: "center", block: "nearest" });
	}, [periodId]);
	// When the row is wider than the bar, a solid arrow at each cut edge says
	// there is more, and moves the row along by a few chips.
	const [edges, setEdges] = useState({ left: false, right: false });
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new source can bring other periods, a new period another chosen chip
	useEffect(() => {
		const row = bar.current?.querySelector<HTMLElement>(".chips .choice-options");
		if (!row) return;
		const measure = () => {
			const left = row.scrollLeft > 2;
			const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 2;
			setEdges((was) => (was.left === left && was.right === right ? was : { left, right }));
			// Only whole chips are shown: one cut by an edge or sitting under an
			// arrow is hidden until the row moves, so no half word is ever visible.
			const box = row.getBoundingClientRect();
			const from = box.left + (left ? 36 : 0) - 1;
			const to = box.right - (right ? 36 : 0) + 1;
			for (const chip of row.querySelectorAll<HTMLElement>(".choice-opt")) {
				const r = chip.getBoundingClientRect();
				// The chosen period always stays, even where the row is narrower than it.
				const chosen = chip.querySelector("input:checked") !== null;
				chip.classList.toggle("is-clipped", !chosen && (r.left < from || r.right > to));
			}
		};
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(row);
		row.addEventListener("scroll", measure, { passive: true });
		return () => {
			ro.disconnect();
			row.removeEventListener("scroll", measure);
		};
	}, [provider.id, periodId]);
	const nudge = (dir: 1 | -1) => {
		const row = bar.current?.querySelector<HTMLElement>(".chips .choice-options");
		row?.scrollBy({ left: dir * row.clientWidth * 0.6, behavior: "smooth" });
	};
	return (
		<div className={`topbar${edges.left ? " is-cut-left" : ""}${edges.right ? " is-cut-right" : ""}`} ref={bar}>
			<div className="chips-wrap">
				{/* Pointer helpers only: keyboard users move through the chips with the arrow keys. */}
				<button type="button" className="chips-edge is-left" tabIndex={-1} aria-hidden="true" onClick={() => nudge(-1)}>
					<Icon name="back" size={16} />
				</button>
				<button type="button" className="chips-edge is-right" tabIndex={-1} aria-hidden="true" onClick={() => nudge(1)}>
					<Icon name="chevron" size={16} />
				</button>
				<Choice
					variant="chips"
					legend={t("Period")}
					hideLegend
					className="chips"
					value={periodId}
					onChange={(p) => {
						setPeriod(p);
					}}
					options={provider.periods.map((p) => ({ value: p, label: CHIP[p] }))}
				/>
			</div>
			{/* Share sits with the period it will show, left of the source. */}
			<a className="btn-outline is-small topbar-share" href="#/share">
				<Icon name="share" size={16} />
				{t("Share")}
			</a>
			<SourceSwitch count={count} />
		</div>
	);
}
