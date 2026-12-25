/** The numbers on an album's or a song's page. */
import { useApp } from "../../app/state";
import { shortDate } from "../../shared/i18n/dates";
import { t } from "../../shared/i18n/i18n";
import { type PeriodId, periodLabel } from "../../shared/providers/periods";
import type { ArtistDetail } from "../../shared/providers/types";
import { ago, duration, num, plays } from "./components/format";
import { useInPeriod } from "./detail";
import { Tile } from "./views/shared";

type Numbers = Pick<
	ArtistDetail,
	"plays" | "durationMs" | "days" | "dataUntil" | "firstPlayAt" | "lastPlayAt" | "startsWithData"
>;

/** From sources that keep the plays: everything, and the chosen period in it. */
export function DetailTiles({ d, songs }: { d: Numbers; songs?: string }) {
	const { periodId, rank } = useApp();
	const now = useInPeriod(d);
	const byTime = rank === "minutes";
	const last = d.lastPlayAt === undefined ? undefined : ago(d.lastPlayAt);
	return (
		<div className="stats">
			<Tile label={t("Plays, all time")} value={num(d.plays)} sub={songs} />
			{d.durationMs > 0 && <Tile label={t("Listening time, all time")} value={duration(d.durationMs)} />}
			{now && (
				<Tile
					label={periodLabel(periodId)}
					value={byTime && now.count ? duration(now.durationMs) : plays(now.count)}
					sub={now.count && now.durationMs ? (byTime ? plays(now.count) : duration(now.durationMs)) : undefined}
				/>
			)}
			{d.firstPlayAt !== undefined && (
				<Tile
					label={d.startsWithData ? t("In your data since") : t("First heard")}
					value={<span>{shortDate(d.firstPlayAt)}</span>}
					sub={now && last && d.plays > 1 ? t("Last played: {when}", { when: last }) : undefined}
				/>
			)}
			{!now && <Tile label={t("Last played")} value={<span>{last}</span>} />}
		</div>
	);
}

/** From all other sources: what the top list of the period says, or why it says nothing. */
export function ListTiles({ x, period }: { x?: { count?: number; durationMs?: number }; period?: string }) {
	const { periodId, provider, providerId } = useApp();
	const of = periodLabel((period as PeriodId | undefined) ?? periodId);
	if (providerId === "statsfm" && !provider.perItemCounts())
		return (
			<p className="note">{t("stats.fm only gives play counts and listening time per song and album with Plus.")}</p>
		);
	if (!x)
		return (
			<p className="note">
				{t("{source} only gives numbers for your top 50 of each period. Try another period.", {
					source: provider.name,
				})}
			</p>
		);
	if (x.count === undefined && !x.durationMs) return null;
	return (
		<div className="stats">
			{x.count !== undefined && <Tile label={t("Plays")} value={num(x.count)} sub={of} />}
			{!!x.durationMs && <Tile label={t("Listening time")} value={duration(x.durationMs)} sub={of} />}
		</div>
	);
}
