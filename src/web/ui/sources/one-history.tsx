/** The switch that makes one history of the Spotify export and ListenBrainz. */

import { useQuery } from "../../../app/query/useQuery";
import { useApp } from "../../../app/state";
import { longDate } from "../../../shared/i18n/dates";
import { t, tn } from "../../../shared/i18n/i18n";
import { isJoined } from "../../../shared/providers/local/listens";
import { type Joined, joined } from "../../../shared/providers/local/one-history";
import { isConnected } from "../../../shared/providers/registry";
import { Busy } from "../components/basics";
import { num } from "../components/format";
import { errorText } from "../data";
import { endJoining, startJoining, stopJoining, useJoin } from "./join";
import { Card } from "./parts";
import { SwitchRow } from "./switch-row";

const DAY = 86_400_000;

function resultText({ added, both, firstListen, exportEnd }: Joined): string {
	const gap = firstListen !== undefined && exportEnd !== undefined && firstListen - exportEnd > DAY;
	return [
		tn(
			added.length,
			"{n} play comes from ListenBrainz alone.",
			"{n} plays come from ListenBrainz alone.",
			num(added.length),
		),
		both > 0 &&
			tn(
				both,
				"{n} is in your export as well and counts once.",
				"{n} are in your export as well and count once.",
				num(both),
			),
		gap &&
			t("Between {from} and {to} neither has any plays.", {
				from: longDate(exportEnd),
				to: longDate(firstListen),
			}),
	]
		.filter(Boolean)
		.join(" ");
}

export function OneHistoryCard({ count }: { count: number | null }) {
	const { providerId, setProvider, source } = useApp();
	const { loading, error } = useJoin();
	const on = isJoined();
	const result = useQuery<Joined | null>(on ? `web:${source}:joined` : null, async () => (await joined()) ?? null, {
		persist: false,
	});
	const [hasExport, hasAccount] = [(count ?? 0) > 0, isConnected("listenbrainz")];
	// With neither there is nothing to say yet.
	if (count === null || (!hasExport && !hasAccount)) return null;
	const missing = !hasExport
		? t("Import your Spotify export first.")
		: !hasAccount
			? t("Connect ListenBrainz first.")
			: undefined;
	const text =
		error ??
		(on && result.error ? errorText(result.error) : undefined) ??
		(on && result.data ? resultText(result.data) : "");
	return (
		<Card
			title={t("One history from both")}
			description={t(
				"The Spotify export holds your past, ListenBrainz every play since. Together they are one history in which each play counts once.",
			)}
			sent={t(
				"ListenBrainz gets your username and is asked for all your plays there. They are copied into this browser.",
			)}
		>
			<SwitchRow
				label={t("Add plays from ListenBrainz to the Spotify export")}
				hint={
					missing ??
					t(
						"ListenBrainz doesn't say how long you listened, so the joined history only counts plays. Switched off, your listening time is back.",
					)
				}
				checked={on || loading !== null}
				disabled={!!missing && !on}
				onChange={(v) => {
					if (!v) return void (loading === null ? endJoining() : stopJoining());
					void startJoining().then((ok) => ok && providerId !== "local" && setProvider("local"));
				}}
			/>
			{loading !== null && (
				<p className="note">
					<Busy text={t("Loading your plays")} />{" "}
					{loading > 0 && tn(loading, "{n} play so far", "{n} plays so far", num(loading))}
				</p>
			)}
			<p className={text ? `note${error ? " is-error" : ""}` : "sr-only"} role="status">
				{text}
			</p>
		</Card>
	);
}
