/** Artists page and grid. */
import { t } from "../../../shared/i18n/i18n";
import type { TopArtist } from "../../../shared/providers/types";
import { Loaded } from "../components/basics";
import { ArtistCard } from "../components/cards";
import { Icon } from "../components/icons";
import { itemKey, tonesFor, useStat } from "../data";
import { ArtistOrbit } from "../fx/artist-orbit";
import { useFlip } from "../fx/motion";
import { EmptyPeriod, moveOf, Page, RankSwitch, shelfCount, useGridColumns, usePreviousRanks } from "./shared";

export function ArtistGrid({ limit, genre, shelf }: { limit: number; genre?: string; shelf?: boolean }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopArtist[]>("topArtists", { limit: genre ? 50 : limit });
	const prev = usePreviousRanks("topArtists", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded
			q={q}
			empty={(d) => (genre ? !d.some((a) => a.genres?.includes(genre)) : d.length === 0)}
			emptyText={genre ? t("None of your top artists in this period are tagged {genre}.", { genre }) : <EmptyPeriod />}
			skeleton={<div className="grid skeleton-row" />}
		>
			{(d) => {
				const all = genre ? d.filter((a) => a.genres?.includes(genre)).map((a, i) => ({ ...a, rank: i + 1 })) : d;
				const list = shelf ? all.slice(0, shelfCount(cols)) : all;
				// Neighbours never share a colour (brand book), so tones are assigned per list.
				const tones = tonesFor(list.map((a) => a.name));
				return (
					<div ref={flip}>
						<ol className="grid" ref={shelf ? gridRef : undefined}>
							{list.map((a, i) => (
								<ArtistCard
									key={itemKey(a)}
									a={a}
									tone={tones[i]}
									move={genre ? undefined : moveOf(prev, itemKey(a), a.rank)}
								/>
							))}
						</ol>
					</div>
				);
			}}
		</Loaded>
	);
}

/** The Artists page's one showpiece: the top ten in orbit. Uses the list the grid already loaded. */
function OrbitPanel() {
	const q = useStat<TopArtist[]>("topArtists", { limit: 50 });
	const list = q.data?.slice(0, 10) ?? [];
	if (list.length < 3) return null;
	return <ArtistOrbit artists={list} tones={tonesFor(list.map((a) => a.name))} />;
}

export function ArtistsView({ genre }: { genre?: string }) {
	if (genre)
		return (
			<Page title={genre} kicker={t("Artists tagged")} titleIsName>
				<a className="back-link" href="#/artists">
					<Icon name="back" size={16} />
					{t("All artists")}
				</a>
				<ArtistGrid limit={50} genre={genre} />
			</Page>
		);
	return <AllArtists />;
}

function AllArtists() {
	// The same request as the grid's: with nothing in it there is nothing to rank.
	const none = useStat<TopArtist[]>("topArtists", { limit: 50 }).data?.length === 0;
	return (
		<Page title={t("Artists")} aside={!none && <RankSwitch />}>
			<OrbitPanel />
			<ArtistGrid limit={50} />
		</Page>
	);
}
