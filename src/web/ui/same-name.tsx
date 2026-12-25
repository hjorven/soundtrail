/** Artists and albums that share a name: which one a link means, and the way to the others. */
import { t } from "../../shared/i18n/i18n";
import { isUnknownArtist } from "../../shared/util/unknown-artist";
import { sameArtist } from "./artist-core";
import { useMeasure } from "./components/cards";

/** The same artist by name. Songs without one can carry the stand-in name of either language. */
export const sameCredit = (a: string, b: string) => sameArtist(a, b) || (isUnknownArtist(a) && isUnknownArtist(b));

/** The source an id is from: "statsfm-12". */
const sourceOf = (id: string) => id.slice(0, id.indexOf("-"));

/** Whether two ids say that these are two things. An id that is missing or another source's says nothing. */
const otherId = (a: string | undefined, b: string | undefined): boolean =>
	!!a && !!b && a !== b && sourceOf(a) === sourceOf(b);

/**
 * The entry of a list a link means. `fits` compares the names; the id decides. Without one it is an entry
 * credited exactly as in the link (`credited`) before one with guests, and one that has no id either before
 * those that have one: a link from the list would name it. Links from before there were ids, or from another
 * source, mean the first one that can be meant. `namesakes` are all other entries of that name; `unsure`:
 * the link could have meant one of them.
 */
export function pickNamed<T extends { id?: string }>(
	list: readonly T[] | undefined,
	id: string | undefined,
	fits: (x: T) => boolean,
	credited: (x: T) => boolean = () => true,
): { top?: T; namesakes: T[]; unsure: boolean } {
	const named = list?.filter(fits) ?? [];
	const exact = id ? list?.find((x) => x.id === id) : undefined;
	const possible = named.filter((x) => !otherId(x.id, id));
	const close = possible.some(credited) ? possible.filter(credited) : possible;
	const top = exact ?? (id ? undefined : close.find((x) => !x.id)) ?? close[0];
	const namesakes = named.filter((x) => x !== top);
	return { top, namesakes, unsure: !exact && namesakes.length > 0 };
}

/**
 * Whether the source says that a song belongs to one of the namesakes. A song without an id belongs to the
 * entry without one, unless the entry shown has none itself.
 */
export const isNamesakes = (songOf: string | undefined, namesakes: { id?: string }[], top?: { id?: string }): boolean =>
	namesakes.some((o) => o.id === songOf && !!(o.id || top?.id));

interface Entry {
	id?: string;
	rank: number;
	name: string;
	count?: number;
	durationMs?: number;
}

/** Says when a link could mean several entries of the top 50, or only another one than the link's. */
export function SameName<T extends Entry>({
	kind,
	top,
	others,
	href,
}: {
	kind: "artist" | "album";
	/** The one whose numbers the page shows, if any. */
	top?: T;
	others: T[];
	href: (x: T) => string;
}) {
	const measure = useMeasure();
	if (!others.length) return null;
	const album = kind === "album";
	const why = top
		? album
			? t("Several albums in your top 50 have this name. This is #{rank}. Also there:", { rank: top.rank })
			: t("Several artists in your top 50 have this name. This is #{rank}. Also there:", { rank: top.rank })
		: album
			? t("In your top 50 there is an album with the same name, maybe another edition:")
			: t("In your top 50 there is another artist with the same name:");
	return (
		<p className="note">
			{why}{" "}
			{others.map((x, i) => {
				const text = [`#${x.rank} ${x.name}`, measure(x)].filter(Boolean).join(" · ");
				return (
					<span key={x.id ?? x.rank}>
						{i > 0 && ", "}
						{x.id || !top || href(x) !== href(top) ? (
							<a className="credit" href={href(x)}>
								{text}
							</a>
						) : (
							text
						)}
					</span>
				);
			})}
		</p>
	);
}
