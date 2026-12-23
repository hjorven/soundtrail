/** Notices at the top of Home: your year, last month. */
import { type ReactNode, useMemo, useState } from "react";
import { useApp } from "../../../app/state";
import { monthName } from "../../../shared/i18n/dates";
import { t } from "../../../shared/i18n/i18n";
import { ANY_WINDOW_SOURCES, periodWindow } from "../../../shared/providers/periods";
import type { Summary } from "../../../shared/providers/types";
import { focusHeading } from "../a11y";
import { Icon } from "../components/icons";
import { useStat } from "../data";
import { useYearWindow } from "../year-window";

const RECAP_KEY = "soundtrail:recap-dismissed";

const YEAR_KEY = "soundtrail:year-dismissed";

/** December and early January: the year is (nearly) done, so offer it as a story. */
export function YearNotice({ fallback = null }: { fallback?: ReactNode }) {
	const { provider, providerId } = useApp();
	const now = new Date();
	const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
	// In January "Your year" opens on the year just finished, where the source can show it.
	const season = now.getMonth() === 11 || (now.getMonth() === 0 && ANY_WINDOW_SOURCES.includes(providerId));
	const [dismissed, setDismissed] = useState(() => {
		try {
			return localStorage.getItem(YEAR_KEY);
		} catch {
			return null;
		}
	});
	const off = !season || dismissed === String(year) || !provider.periods.includes("this-year");
	const win = useYearWindow(year);
	// Only when there is a year to show: not while the source fails or has no plays for it. The status line
	// leaves such a failure out (`isNotice`), because the numbers of the page are there.
	const summary = useStat<Summary>("summary", { window: win, off });
	if (off) return fallback;
	// Still asking: the notice keeps its place unread, so the page below doesn't jump when it comes.
	const waiting = summary.data === undefined && summary.status !== "error";
	if (!waiting && !summary.data?.plays) return fallback;
	const close = () => {
		try {
			localStorage.setItem(YEAR_KEY, String(year));
		} catch {}
		setDismissed(String(year));
		// The notice takes its button with it.
		requestAnimationFrame(() => focusHeading());
	};
	return (
		<section className={`notice is-year${waiting ? " is-waiting" : ""}`} aria-labelledby="year-title">
			<span>
				<strong id="year-title">{t("Your {year} is ready.", { year })}</strong>{" "}
				{t("Walk your year as a trail, one slide at a time.")}
			</span>
			<span className="notice-actions">
				<a className="btn-outline" href="#/year">
					{t("Show my year")}
				</a>
				<button type="button" className="icon-btn" aria-label={t("Dismiss")} onClick={close}>
					<Icon name="close" size={18} />
				</button>
			</span>
		</section>
	);
}

/** First week of a month: offer last month as a finished whole. */
export function MonthNotice() {
	const { provider, periodId, setPeriod } = useApp();
	const [dismissed, setDismissed] = useState(() => {
		try {
			return localStorage.getItem(RECAP_KEY);
		} catch {
			return null;
		}
	});
	const now = new Date();
	const key = `${now.getFullYear()}-${now.getMonth()}`;
	const off =
		now.getDate() > 7 || dismissed === key || periodId === "last-month" || !provider.periods.includes("last-month");
	// biome-ignore lint/correctness/useExhaustiveDependencies: another month is another window
	const win = useMemo(() => periodWindow("last-month"), [key]);
	// An older export can end before that month: then there is nothing to show.
	const summary = useStat<Summary>("summary", { window: win, off });
	const waiting = summary.data === undefined && summary.status !== "error";
	if (off || (!waiting && !summary.data?.plays)) return null;
	const month = monthName(new Date(now.getFullYear(), now.getMonth() - 1, 1), "long");
	const close = () => {
		try {
			localStorage.setItem(RECAP_KEY, key);
		} catch {}
		setDismissed(key);
		// The notice takes its button with it.
		requestAnimationFrame(() => focusHeading());
	};
	return (
		<section className={`notice${waiting ? " is-waiting" : ""}`} aria-labelledby="recap-title">
			<span>
				<strong id="recap-title">{t("{month} is done.", { month })}</strong> {t("See what you played most.")}
			</span>
			<span className="notice-actions">
				<button
					type="button"
					className="btn"
					onClick={() => {
						setPeriod("last-month");
						close();
					}}
				>
					{t("Show {month}", { month })}
				</button>
				<button type="button" className="icon-btn" aria-label={t("Dismiss")} onClick={close}>
					<Icon name="close" size={18} />
				</button>
			</span>
		</section>
	);
}
