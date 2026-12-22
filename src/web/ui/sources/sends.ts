/** What the two lookups send, said the same way wherever someone agrees to them. */
import { statsFmGenresAllowed } from "../../../shared/enrichment/artists";
import { t } from "../../../shared/i18n/i18n";

export const genresSend = () => t("Sends artist names, never your account, to stats.fm's public search.");

export function coversSend(viaStatsFm = statsFmGenresAllowed()): string {
	const names = t(
		"For sources without pictures. Sends song, album and artist names to MusicBrainz and song ids to Spotify, never your account.",
	);
	return viaStatsFm
		? `${names} ${t("Artist names go to stats.fm first, because genres may be looked up there.")}`
		: names;
}

/** For the switch: what goes on when it is off. */
export const coversStay = () => t("Switched off, pictures already found still load from their servers.");
