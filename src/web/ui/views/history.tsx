/** History: the latest plays. */
import { t } from "../../../shared/i18n/i18n";
import type { RecentPlay } from "../../../shared/providers/types";
import { Loaded, SrOnly } from "../components/basics";
import { Art, ArtistName, trackHref } from "../components/cards";
import { ago } from "../components/format";
import { useRecent } from "../data";
import { isEmpty, Page } from "./shared";

export function RecentList({ limit }: { limit: number }) {
	const q = useRecent<RecentPlay[]>(limit);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={t("Nothing played yet.")} skeleton={<div className="skeleton tall" />}>
			{(d) => (
				<ol className="rows">
					{d.map((p) => (
						<li key={`${p.uri}${p.playedAt}`} className="row is-recent">
							<Art src={p.image} name={p.name} />
							<span className="row-main">
								<a className="row-title row-link" href={trackHref(p)} data-fly="">
									{p.name}
								</a>
								<ArtistName of={p.artistName} />
							</span>
							<span className="row-cell">
								<SrOnly>{t("played ")}</SrOnly>
								{ago(p.playedAt)}
							</span>
						</li>
					))}
				</ol>
			)}
		</Loaded>
	);
}

export const HistoryView = () => (
	<Page title={t("History")} kicker={t("Latest first")}>
		<RecentList limit={50} />
	</Page>
);
