/** The numbers on an album's or a song's page. */
import { useApp } from "../../app/state";
import { t } from "../../shared/i18n/i18n";
import { PERIOD_LABELS, type PeriodId } from "../../shared/providers/periods";
import type { ArtistDetail } from "../../shared/providers/types";
import { dayName } from "./artist-trail";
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
			<Tile label={t("Listening time, all time")} value={duration(d.durationMs)} />
			{now && (
				<Tile
					label={PERIOD_LABELS[periodId]}
					value={byTime && now.count ? duration(now.durationMs) : plays(now.count)}
					sub={now.count ? (byTime ? plays(now.count) : duration(now.durationMs)) : undefined}
				/>
			)}
			{d.firstPlayAt !== undefined && (
				<Tile
					label={d.startsWithData ? t("In your data since") : t("First heard")}
					value={<span>{dayName(d.firstPlayAt)}</span>}
					sub={now && last && d.plays > 1 ? t("Last played: {when}", { when: last }) : undefined}
				/>
			)}
			{!now && <Tile label={t("Last played")} value={<span>{last}</span>} />}
		</div>
	);
}

/** From all other sources: what the top list of the period says. */
export function ListTiles({ x, period }: { x: { count?: number; durationMs?: number }; period?: string }) {
	const { periodId } = useApp();
	const of = PERIOD_LABELS[(period as PeriodId | undefined) ?? periodId];
	if (x.count === undefined && !x.durationMs) return null;
	return (
		<div className="stats">
			{x.count !== undefined && <Tile label={t("Plays")} value={num(x.count)} sub={of} />}
			{!!x.durationMs && <Tile label={t("Listening time")} value={duration(x.durationMs)} sub={of} />}
		</div>
	);
}
