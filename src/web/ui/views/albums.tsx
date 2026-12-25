/** Albums page and grid. */
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { distinctDemoArt } from "../../../shared/providers/demo/demo-art";
import type { TopAlbum } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { Loaded } from "../components/basics";
import { AlbumCard } from "../components/cards";
import { rowKeys } from "../components/row-keys";
import { CardShapes } from "../components/shapes";
import { itemKey, tonesFor, useStat, useSupports } from "../data";
import { useFlip } from "../fx/motion";
import { ListTools } from "./copy-list";
import {
	EmptyPeriod,
	isEmpty,
	moveOf,
	Page,
	shelfCount,
	Unavailable,
	useGridColumns,
	usePreviousRanks,
	useShownKey,
} from "./shared";

const LIMIT = 50;

export function AlbumGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const { rank } = useApp();
	const q = useStat<TopAlbum[]>("topAlbums", { limit });
	const shownRank = useShownKey(q, rank) as RankMode;
	const prev = usePreviousRanks("topAlbums", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded
			q={q}
			empty={isEmpty}
			emptyText={<EmptyPeriod />}
			skeleton={<CardShapes n={shelf ? shelfCount(cols) : limit} />}
		>
			{(d) => {
				const list = shelf ? d.slice(0, shelfCount(cols)) : d;
				const tones = tonesFor(list.map((a) => a.name));
				const keys = rowKeys(list);
				const images = distinctDemoArt(list.map((a) => a.image));
				return (
					<div ref={flip}>
						<ol className={`grid is-albums${shelf ? "" : " is-whole"}`} ref={shelf ? gridRef : undefined}>
							{list.map((a, i) => (
								<AlbumCard
									key={keys[i]}
									a={{ ...a, image: images[i] }}
									tone={tones[i]}
									move={moveOf(prev, itemKey(a), a.rank)}
									rank={shownRank}
									whole={!shelf}
								/>
							))}
						</ol>
					</div>
				);
			}}
		</Loaded>
	);
}

export function AlbumsView() {
	const ok = useSupports("topAlbums");
	// The same request as the grid's: with nothing in the list there is nothing to rank.
	const q = useStat<TopAlbum[]>("topAlbums", { limit: LIMIT });
	return (
		<Page
			title={t("Albums")}
			aside={ok && q.data?.length !== 0 && <ListTools q={q} list={q.data} title={t("Albums")} />}
		>
			{ok ? <AlbumGrid limit={LIMIT} /> : <Unavailable what={t("albums")} />}
		</Page>
	);
}
