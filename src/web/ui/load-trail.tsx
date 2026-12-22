/**
 * Counting from single plays takes several requests. While they run, each
 * loaded page lights one dot; if the source has more than we load, the charts
 * say how far back they reach.
 */
import { LOCALE, t } from "../../shared/i18n/i18n";
import type { Buckets } from "../../shared/providers/types";
import { num } from "./components/format";
import { useLoadProgress } from "./data";

const day = (ms: number) => new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });

/** Takes the place of the line above the charts, so nothing moves when it goes. */
export function LoadTrail({ children }: { children: React.ReactNode }) {
	const p = useLoadProgress();
	if (!p) return children;
	return (
		<p className="note load-trail">
			<span className="lt-dots" aria-hidden="true">
				{Array.from({ length: p.pages }, (_, i) => (
					<i key={i} />
				))}
			</span>
			{t("Loading your plays, back to {date} so far", { date: day(p.since) })}
		</p>
	);
}

export function CoverageNote({ of }: { of: Buckets }) {
	if (!of.partial) return null;
	const c = of.coverage;
	if (!c) return <p className="note">{t("Based on your most recent plays only.")}</p>;
	const date = day(c.since);
	return (
		<p className="note">
			{c.total === undefined
				? t("Only your newest {n} plays, back to {date}.", { n: num(c.plays), date })
				: t("Only your newest {n} of {total} plays, back to {date}.", { n: num(c.plays), total: num(c.total), date })}
		</p>
	);
}
