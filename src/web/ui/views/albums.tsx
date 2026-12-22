/** Albums page and grid. */
import { t } from "../../../shared/i18n/i18n";
import type { TopAlbum } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { AlbumCard } from "../components/cards";
import { tonesFor, useStat, useSupports } from "../data";
import { EmptyPeriod, isEmpty, Page, RankSwitch, shelfCount, Unavailable, useGridColumns } from "./shared";

export function AlbumGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopAlbum[]>("topAlbums", { limit });
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<div className="grid skeleton-row" />}>
			{(d) => {
				const list = shelf ? d.slice(0, shelfCount(cols)) : d;
				const tones = tonesFor(list.map((a) => a.name));
				return (
					<ol className="grid is-albums" ref={shelf ? gridRef : undefined}>
						{list.map((a, i) => (
							<AlbumCard key={a.uri + a.rank} a={a} tone={tones[i]} />
						))}
					</ol>
				);
			}}
		</Loaded>
	);
}

export function AlbumsView() {
	const ok = useSupports("topAlbums");
	return (
		<Page title={t("Albums")} aside={ok && <RankSwitch />}>
			{ok ? <AlbumGrid limit={50} /> : <Unavailable what={t("albums")} />}
		</Page>
	);
}
