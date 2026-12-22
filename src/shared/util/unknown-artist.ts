/**
 * Some files hold songs without an artist (your own files, mostly). They get a name on import, so
 * no list shows an empty row. The name is nobody's: nothing is looked up for it.
 */
import { t } from "../i18n/i18n";

export const unknownArtist = (): string => t("Unknown artist");

/** In both languages, because the name was written in the one the app had back then. */
const NAMES = new Set(["Unknown artist", "Unbekannter Künstler"]);
export const isUnknownArtist = (name: string): boolean => NAMES.has(name.trim());
