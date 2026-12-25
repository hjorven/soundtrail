/**
 * Some files hold songs without an artist (your own files, mostly). They get a name on import, so
 * no list shows an empty row. The name is nobody's: nothing is looked up for it.
 */
import { t } from "../i18n/i18n";

export const unknownArtist = (): string => t("Unknown artist");

/** In every language, because the name was written in the one the app had back then. */
const NAMES = new Set([
	"Unknown artist",
	"Unbekannter Künstler",
	"Artista desconocido",
	"Artiste inconnu",
	"Artista sconosciuto",
	"Onbekende artiest",
	"Nieznany wykonawca",
	"Artista desconhecido",
]);
export const isUnknownArtist = (name: string): boolean => NAMES.has(name.trim());

export const SPOTIFY_ARTIST = /^spotify:artist:[A-Za-z0-9]{22}$/;

/** Whether genres are ever looked up for an artist. Imported Spotify histories have no artist ids, only stand-ins (matched by name on stats.fm). */
export const canLookUp = (uri: string, name: string): boolean =>
	(SPOTIFY_ARTIST.test(uri) || uri.startsWith("listening-stats:artist:")) && !!name.trim() && !isUnknownArtist(name);
