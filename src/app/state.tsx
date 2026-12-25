/**
 * What the dashboard is looking at: provider, period, rank mode, view.
 * Provider and rank live in settings (shared with v2); the period is
 * remembered per provider.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { EVENTS, listen } from "../shared/constants/events";
import { addBreadcrumb } from "../shared/errors/log";
import { isDemoOn, setDemo } from "../shared/providers/demo/demo-provider";
import { readLastFmConfig } from "../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../shared/providers/listenbrainz/client";
import { listensNote } from "../shared/providers/local/listens";
import { newestPlayAt } from "../shared/providers/local/newest-play";
import {
	canShow,
	fromV2PeriodId,
	PERIOD_IDS,
	type PeriodId,
	type PeriodWindow,
	periodWindow,
	type WeekStart,
} from "../shared/providers/periods";
import { activeProviderId, isConnected, PROVIDERS } from "../shared/providers/registry";
import { readStatsFmConfig } from "../shared/providers/statsfm/client";
import type { Provider } from "../shared/providers/types";
import type { ProviderId, RankMode } from "../shared/settings/registry";
import { useSetting } from "./hooks/useSetting";

export type View = "dashboard" | "world";

interface AppState {
	provider: Provider;
	providerId: ProviderId;
	setProvider(id: ProviderId): void;
	periodId: PeriodId;
	window: PeriodWindow;
	/** The end of this minute: what every period that still runs reaches up to. */
	now: number;
	setPeriod(id: PeriodId): void;
	/** Shows a period without choosing it, while the time ruler is dragged; null goes back to the chosen one. */
	tryPeriod(id: PeriodId | null): void;
	/** `periodId` is only being tried: nothing should remember it yet. */
	trying: boolean;
	rank: RankMode;
	setRank(r: RankMode): void;
	view: View;
	setView(v: View): void;
	/** Settings is a modal over whichever view is showing. */
	settingsOpen: boolean;
	setSettingsOpen(open: boolean): void;
	/** Changes whenever a different set of data should be shown; part of query keys. */
	scope: string;
	/** Provider plus connected account ("statsfm@name"); prefix of every query key. */
	source: string;
}

const Ctx = createContext<AppState | null>(null);

/** How often the clock is looked at. Timers stand still while a device sleeps, so not just once a minute. */
const TICK_MS = 5000;
const thisMinute = () => Math.floor(Date.now() / 60_000);

function sourceKey(id: ProviderId): string {
	const account =
		id === "statsfm"
			? readStatsFmConfig()?.username
			: id === "lastfm"
				? readLastFmConfig()?.username
				: id === "listenbrainz"
					? readListenBrainzConfig()?.username
					: // With the plays from ListenBrainz it is another history.
						id === "local"
						? listensNote()?.user
						: "";
	return account ? `${id}@${account.toLowerCase()}` : id;
}

/**
 * The period a history opens with until one is chosen: the shortest from four
 * weeks up that has plays. Spotify takes up to 30 days to send an export, so
 * four weeks can be empty right after an import.
 */
export function firstPeriod(newestAt: number | null, now: number, weekStart: WeekStart): PeriodId {
	const windows = (["last-6-months", "this-year"] as const)
		.map((id) => periodWindow(id, now, weekStart))
		// Before July "this year" is the shorter one.
		.sort((a, b) => b.start - a.start);
	const fits = [periodWindow("last-4-weeks", now, weekStart), ...windows].find((w) => (newestAt ?? now) >= w.start);
	return fits?.id ?? "all-time";
}

/** Start of the newest imported play, kept up to date while the Spotify export is the source. */
function useNewestPlay(on: boolean): number | null {
	const [at, setAt] = useState<number | null>(null);
	useEffect(() => {
		if (!on) return;
		let last = 0;
		const read = () => {
			const mine = ++last;
			// Without an answer the period simply stays at four weeks.
			newestPlayAt().then(
				(v) => mine === last && setAt(v),
				() => {},
			);
		};
		read();
		const stop = listen(EVENTS.PLAY_RECORDED, read);
		return () => {
			last = -1;
			stop();
		};
	}, [on]);
	return at;
}

function resolvePeriod(saved: string | undefined, provider: Provider, first: PeriodId): PeriodId {
	const id = (PERIOD_IDS as readonly string[]).includes(saved ?? "")
		? (saved as PeriodId)
		: fromV2PeriodId(saved ?? "");
	if (saved && canShow(provider, saved)) return saved as PeriodId;
	return id && provider.periods.includes(id) ? id : first;
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
	const [_chosen, setChosen] = useSetting("activeProvider");
	const [periods, setPeriods] = useSetting("periodByProvider");
	const [rankSetting, setRankSetting] = useSetting("rankMode");
	const [weekStart] = useSetting("weekStart");
	const [view, setViewState] = useState<View>("dashboard");
	const [settingsOpen, setSettingsOpenState] = useState(false);
	const setSettingsOpen = useCallback((open: boolean) => {
		if (open) addBreadcrumb("settings:open");
		setSettingsOpenState(open);
	}, []);
	// Re-check connection when provider settings change (connect/disconnect).
	const [providerId, setProviderId] = useState<ProviderId>(activeProviderId);
	// Switching accounts must not show the previous account's cached results,
	// so the account name is part of every query key.
	const [source, setSource] = useState(() => sourceKey(providerId));
	const shown = useRef(providerId);
	useEffect(
		() =>
			listen(EVENTS.SETTINGS_CHANGED, ({ name, value }: { name: string; value: unknown }) => {
				// The saved choice is shared with the other tabs, what is looked at is not: another setting is no
				// reason to take over theirs. Neither is an account, unless it is the one shown here that has gone.
				if (name !== "activeProvider" && name !== "connections") return;
				if (name === "activeProvider" || value === shown.current || !isConnected(shown.current))
					shown.current = activeProviderId();
				setProviderId(shown.current);
				setSource(sourceKey(shown.current));
			}),
		[],
	);

	const provider = PROVIDERS[providerId];
	const newestAt = useNewestPlay(providerId === "local");
	// First visit: four weeks, which nearly always has enough plays to show something.
	const first = providerId === "local" ? firstPeriod(newestAt, Date.now(), weekStart) : "last-4-weeks";
	const [tried, tryPeriod] = useState<PeriodId | null>(null);
	const periodId = tried ?? resolvePeriod(periods[providerId], provider, first);
	const rank: RankMode = provider.rankByMinutes() ? rankSetting : "streams";

	// The window is recomputed once a minute so "today" rolls over at midnight
	// without a reload, but stays stable between renders.
	const [minute, setMinute] = useState(thisMinute);
	useEffect(() => {
		const look = () => setMinute(thisMinute());
		const t = setInterval(look, TICK_MS);
		// Back in a tab that was asleep, the time comes first and then the numbers (useLiveRefresh).
		const wakes = ["focus", "pageshow", "online"] as const;
		for (const w of wakes) window.addEventListener(w, look);
		document.addEventListener("visibilitychange", look);
		return () => {
			clearInterval(t);
			for (const w of wakes) window.removeEventListener(w, look);
			document.removeEventListener("visibilitychange", look);
		};
	}, []);
	const now = minute * 60_000 + 59_999;
	const win = useMemo(() => periodWindow(periodId, now, weekStart), [periodId, now, weekStart]);

	const setProvider = useCallback(
		(id: ProviderId) => {
			addBreadcrumb(`provider:${id}`);
			// The demo isn't a saved choice: it's on for this tab until another source is picked.
			if (id === "demo") return setDemo(true);
			if (isDemoOn()) setDemo(false);
			setChosen(id);
		},
		[setChosen],
	);
	const setPeriod = useCallback(
		(id: PeriodId) => {
			addBreadcrumb(`period:${id}`);
			setPeriods({ ...periods, [providerId]: id });
			tryPeriod(null);
		},
		[periods, providerId, setPeriods],
	);
	const setRank = useCallback(
		(r: RankMode) => {
			addBreadcrumb(`rank:${r}`);
			setRankSetting(r);
		},
		[setRankSetting],
	);
	const setView = useCallback((v: View) => {
		addBreadcrumb(`view:${v}`);
		setViewState(v);
	}, []);

	const value = useMemo<AppState>(
		() => ({
			provider,
			providerId,
			setProvider,
			periodId,
			window: win,
			now,
			setPeriod,
			tryPeriod,
			trying: tried !== null,
			rank,
			setRank,
			view,
			setView,
			settingsOpen,
			setSettingsOpen,
			scope: `${source}:${periodId}:${win.start}`,
			source,
		}),
		[
			provider,
			providerId,
			setProvider,
			periodId,
			win,
			now,
			setPeriod,
			tried,
			rank,
			setRank,
			view,
			setView,
			source,
			settingsOpen,
			setSettingsOpen,
		],
	);
	const chosen = useRef(value);
	if (tried === null) chosen.current = value;
	return (
		<Chosen.Provider value={chosen.current}>
			<Ctx.Provider value={value}>{children}</Ctx.Provider>
		</Chosen.Provider>
	);
}

/** The state without a period that is only being tried. */
const Chosen = createContext<AppState | null>(null);

/** Keeps its children on the chosen period while another one is tried; with `on` false they follow it. */
export function StayOnChosen({ on = true, children }: { on?: boolean; children: React.ReactNode }) {
	const now = useContext(Ctx);
	const chosen = useContext(Chosen);
	return <Ctx.Provider value={on ? chosen : now}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
	const v = useContext(Ctx);
	if (!v) throw new Error("useApp outside AppStateProvider");
	return v;
}
