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
 * The entry of a list a link means. `fits` compares the names; the id decides. Links from before
 * there were ids, or from another source, mean the first one that can be meant. `namesakes` are all
 * other entries of that name; `unsure`: the link could have meant one of them.
 */
export function pickNamed<T extends { id?: string }>(
	list: readonly T[] | undefined,
	id: string | undefined,
	fits: (x: T) => boolean,
): { top?: T; namesakes: T[]; unsure: boolean } {
	const named = list?.filter(fits) ?? [];
	const exact = id ? list?.find((x) => x.id === id) : undefined;
	const top = exact ?? named.find((x) => !otherId(x.id, id));
	const namesakes = named.filter((x) => x !== top);
	return { top, namesakes, unsure: !exact && namesakes.length > 0 };
}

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
	shown,
	others,
	href,
}: {
	kind: "artist" | "album";
	/** The page shows the numbers of one of them. */
	shown: boolean;
	others: T[];
	href: (x: T) => string;
}) {
	const measure = useMeasure();
	if (!others.length) return null;
	const album = kind === "album";
	const why = shown
		? album
			? t("Several albums in your top 50 have this name. This is the one that ranks highest. Also there:")
			: t("Several artists in your top 50 have this name. This is the one that ranks highest. Also there:")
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
						{x.id ? (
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
