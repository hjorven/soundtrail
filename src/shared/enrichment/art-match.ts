/**
 * Names for the cover lookup (enrichment/art): the key a picture is kept
 * under, and whether a search result is the item that was asked for.
 *
 * Keys are strict, so two different albums never share a picture ("÷" and
 * "×", "Fearless" and "Fearless (Taylor's Version)"). Matching is lenient
 * where stores and MusicBrainz write the same thing differently ("2011
 * Remaster", "&" and "and", "feat.").
 */
export type ArtKind = "artist" | "album" | "track";

export interface ArtWant {
	kind: ArtKind;
	name: string;
	/** Artist of an album or song. */
	artist?: string;
	/** Album of a song. */
	album?: string;
	/** A Spotify track uri on this song or album, when known. */
	trackUri?: string;
	/** Position on screen; lower is looked up first. */
	rank?: number;
	/** Albums heard by this artist, to tell two artists of the same name apart. */
	albumsHeard?: () => Promise<string[]>;
}

/**
 * Lowercase, no accents, letters and digits only: "Beyoncé" and "BEYONCE" match. Signs that make
 * another word stay: the vowels of Hindi or Thai, and the voicing marks of Japanese (U+3099, U+309A).
 */
export function norm(s: string): string {
	return s
		.normalize("NFKD")
		.replace(/(?![\u3099\u309a])\p{Script=Inherited}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
		.trim();
}

/** Only case and spacing are ignored: "÷", "×" and "!!!" stay themselves. */
const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

export const spotifyTrackId = (uri: string | undefined): string | undefined =>
	/^spotify:track:([A-Za-z0-9]{22})$/.exec(uri ?? "")?.[1];

export function artKey(w: Pick<ArtWant, "kind" | "name" | "artist" | "album" | "trackUri">): string {
	if (w.kind === "artist") return `artist:${norm(w.name) || plain(w.name)}`;
	if (w.kind === "album") return `album:${plain(w.artist ?? "")}|${plain(w.name)}`;
	const id = spotifyTrackId(w.trackUri);
	return id ? `track:${id}` : `track:${plain(w.artist ?? "")}|${plain(w.album ?? "")}|${plain(w.name)}`;
}

/** One form for every way a name is written; names made of symbols stay themselves. */
export const looseName = (s: string): string => norm(s.replace(/&|\s\+\s/g, " and ")) || plain(s);

/** The same name, however it is written. */
export const sameName = (a: string, b: string): boolean => looseName(a) === looseName(b);

/** "Daft Punk feat. Pharrell Williams" without the guest. */
export const mainArtist = (s: string): string =>
	s.replace(/\s+[([]?(?:feat|ft|featuring)\b\.?\s.*$/i, "").trim() || s.trim();

/** Recordings with a cover of their own, so the note is part of the title. */
const OWN_COVER = /\b(?:taylor[’']s version|remix(?:es)?|acoustic|demos?|instrumental|karaoke)\b/i;
const EDITION = [
	/\b(?:remaster(?:ed)?|deluxe|expanded|explicit|edition|bonus (?:track|disc)s?|\d+\w* anniversary)\b/i,
	/\b(?:single|album|radio|original|mono|stereo) (?:version|edit|mix)\b/i,
	/^(?:(?:19|20)\d\d )?(?:mono|stereo)$/i,
	/^(?:19|20)\d\d (?:version|mix)$/i,
	/^(?:feat|ft|featuring|with)\b/i,
];
const LIVE = /^(?:recorded )?live(?:$|[,/]| (?:at|in|from|on|version|sessions?|\d))|^(?:19|20)\d\d live\b/i;

/** The title without its notes in brackets or after a dash, and whether one said "live". */
export function titleParts(title: string): { core: string; live: boolean } {
	let live = false;
	const isNote = (note: string) => {
		const n = note.trim();
		if (LIVE.test(n)) {
			live = true;
			return true;
		}
		return !OWN_COVER.test(n) && EDITION.some((e) => e.test(n));
	};
	let core = title.replace(/\s+[([]([^()[\]]*)[)\]]/g, (all, note: string) => (isNote(note) ? "" : all)).trim();
	for (;;) {
		const dash = /^(.*\S)\s+[-–—]\s+(\S.*)$/.exec(core);
		if (!dash || !isNote(dash[2])) break;
		core = dash[1];
	}
	return { core: core || title.trim(), live };
}

export interface MbCredit {
	name?: string;
	joinphrase?: string;
	artist?: { id?: string; name?: string; aliases?: { name?: string }[] | null };
}

/** The credit names this artist: as printed on the release, by their main name, or by an alias. */
export function creditMatches(credits: MbCredit[] | undefined, artist: string): boolean {
	if (!artist) return true;
	if (!credits?.length) return false;
	const names = credits.flatMap((c) => [c.name, c.artist?.name, ...(c.artist?.aliases ?? []).map((a) => a.name)]);
	names.push(credits.map((c) => (c.name ?? c.artist?.name ?? "") + (c.joinphrase ?? "")).join(""));
	return names.some((n) => !!n && (sameName(n, artist) || sameName(n, mainArtist(artist))));
}

export interface MbReleaseGroup {
	id?: string;
	title?: string;
	score?: number;
	"primary-type"?: string;
	"secondary-types"?: string[] | null;
	"artist-credit"?: MbCredit[];
}

export const isLiveGroup = (g: MbReleaseGroup): boolean =>
	!!g["secondary-types"]?.includes("Live") || titleParts(g.title ?? "").live;

/** Albums first, then EPs and singles; compilations, live albums and the like last. */
export function groupOrder(g: MbReleaseGroup, live = false): number {
	const byType = ["Album", "EP", "Single"].indexOf(g["primary-type"] ?? "");
	const other = (g["secondary-types"] ?? []).some((s) => !(live && s === "Live"));
	return (byType < 0 ? 3 : byType) + (other ? 10 : 0);
}

/** 0 = the same title, 1 = the same apart from an edition note, undefined = another album. */
export function albumMatch(want: string, g: MbReleaseGroup): 0 | 1 | undefined {
	if (sameName(want, g.title ?? "")) return 0;
	const w = titleParts(want);
	const same = sameName(w.core, titleParts(g.title ?? "").core) && w.live === isLiveGroup(g);
	return same ? 1 : undefined;
}
