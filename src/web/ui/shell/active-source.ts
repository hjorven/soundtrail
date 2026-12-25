/** The sources you can switch between: names, details, and which are connected. */
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { readLastFmConfig } from "../../../shared/providers/lastfm/client";
import { readListenBrainzConfig } from "../../../shared/providers/listenbrainz/client";
import { isJoined } from "../../../shared/providers/local/listens";
import { isConnected, PROVIDERS } from "../../../shared/providers/registry";
import { readStatsFmConfig } from "../../../shared/providers/statsfm/client";
import type { ProviderId } from "../../../shared/settings/registry";

export const SOURCE_IDS: ProviderId[] = ["listenbrainz", "statsfm", "lastfm", "local", "demo"];

export function sourceName(id: ProviderId): string {
	return PROVIDERS[id].name;
}

/** For the button on top, where a phone has little room beside the period. */
export const shortSourceName = (id: ProviderId): string =>
	id === "local" && isJoined() ? t("Both sources") : sourceName(id);

export function sourceDetail(id: ProviderId, count: number | null): string {
	if (id === "statsfm") return `@${readStatsFmConfig()?.username ?? ""}`;
	if (id === "lastfm") return `@${readLastFmConfig()?.username ?? ""}`;
	if (id === "listenbrainz") return `@${readListenBrainzConfig()?.username ?? ""}`;
	if (id === "demo") return t("Made-up listening");
	return tn(count ?? 0, "{n} play imported", "{n} plays imported", (count ?? 0).toLocaleString(LOCALE));
}

export function available(id: ProviderId, count: number | null): boolean {
	return id === "local" ? (count ?? 0) > 0 : isConnected(id);
}

export function hasAnySource(count: number | null): boolean {
	return SOURCE_IDS.some((id) => available(id, count));
}
