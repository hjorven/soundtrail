import { useMemo } from "react";
import { type PeriodWindow, yearWindow } from "../../shared/providers/periods";

/**
 * The window of a year. The one that still runs reaches up to this minute, so the refresh every few
 * minutes finds new plays on a page that stays open. The app draws again every minute (state.tsx).
 */
export function useYearWindow(year: number): PeriodWindow;
export function useYearWindow(year: number | undefined): PeriodWindow | undefined;
export function useYearWindow(year: number | undefined): PeriodWindow | undefined {
	const now = Math.floor(Date.now() / 60_000) * 60_000 + 59_999;
	return useMemo(() => (year === undefined ? undefined : yearWindow(year, now)), [year, now]);
}
