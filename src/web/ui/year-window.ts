/**
 * Periods that still run. They reach up to this minute and move on with it, so the refresh every few
 * minutes finds new plays on a page that stays open. A window worked out once, when the page opened,
 * stands still, and what it finds is wrong after a while: windows up to now only come from here.
 */
import { useMemo } from "react";
import { useApp } from "../../app/state";
import { type PeriodId, type PeriodWindow, periodWindow, yearWindow } from "../../shared/providers/periods";
import { getSetting } from "../../shared/settings/registry";

/** The end of this minute. Moves on every minute, and at once when the device wakes up. */
export const useNow = (): number => useApp().now;

/** A period up to now, whatever is chosen in the bar. */
export function useRunningWindow(id: PeriodId): PeriodWindow {
	const now = useNow();
	const weekStart = getSetting("weekStart");
	return useMemo(() => periodWindow(id, now, weekStart), [id, now, weekStart]);
}

/** The window of a year: all of one that is over, the running one up to now. */
export function useYearWindow(year: number): PeriodWindow;
export function useYearWindow(year: number | undefined): PeriodWindow | undefined;
export function useYearWindow(year: number | undefined): PeriodWindow | undefined {
	const now = useNow();
	return useMemo(() => (year === undefined ? undefined : yearWindow(year, now)), [year, now]);
}
