/** Artists in order, each with a bar: the Artists page and the page of a genre. */
import { distinctDemoArt } from "../../../shared/providers/demo/demo-art";
import type { TopArtist } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { ArtistCard, type Move } from "../components/cards";
import { rowKeys } from "../components/row-keys";
import { tonesFor } from "../data";
import { Enter } from "../fx/motion";

/** Sample portraits next to each other differ in colour, as `tonesFor` does it for missing pictures. */
export function apart(list: TopArtist[]): TopArtist[] {
	const images = distinctDemoArt(list.map((a) => a.image));
	return list.map((a, i) => (images[i] === a.image ? a : { ...a, image: images[i] }));
}

/** The whole list with a bar under each artist: how close they come to the first. */
export function RankedCards({
	list,
	rank,
	moves,
	most,
}: {
	list: TopArtist[];
	/** The order the list is in. */
	rank: RankMode;
	moves?: Move[];
	/** Place in the list of the one mark in Mint. */
	most?: number;
}) {
	// Neighbours never share a colour (brand book), so tones are assigned per list.
	const tones = tonesFor(list.map((a) => a.name));
	const keys = rowKeys(list);
	const measure = (a: TopArtist) => (rank === "minutes" ? a.durationMs : a.count) ?? 0;
	const top = Math.max(...list.map(measure));
	return (
		<Enter as="ol" className="grid is-artists" hold={1100}>
			{apart(list).map((a, i) => (
				<ArtistCard
					key={keys[i]}
					a={a}
					tone={tones[i]}
					rank={rank}
					move={moves?.[i]}
					most={i === most}
					// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
					share={top > 0 ? measure(a) / top : 1 - i / list.length}
				/>
			))}
		</Enter>
	);
}
