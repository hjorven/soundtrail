/**
 * Sources page: connect, import, options, your data.
 * Form rules (GOV.UK, NN/g): visible labels above fields, hints on their own
 * line under the label, no placeholders, buttons never disabled just
 * because a field is empty; errors are checked on submit and shown on the
 * field (label, hint, error, input), and focus moves to that field.
 * Destructive actions sit apart from safe ones and ask in place.
 */
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { SrOnly } from "../components/basics";
import { LastFmCard, ListenBrainzCard, StatsFmCard } from "./accounts";
import { ImportCard } from "./import";
import { OneHistoryCard } from "./one-history";
import { usePlayCount } from "./play-count";

export function SourcesView({ focus }: { focus?: string }) {
	const [count, , skips] = usePlayCount();
	return (
		<>
			<header className="page-head">
				<h1 className="page-title">
					<span className="kicker">
						{t("Where your stats come from")}
						<SrOnly>: </SrOnly>
					</span>
					{t("Sources")}
				</h1>
			</header>
			<div className="content sources">
				<ListenBrainzCard focus={focus === "listenbrainz"} />
				<StatsFmCard focus={focus === "statsfm"} />
				<LastFmCard focus={focus === "lastfm"} />
				<ImportCard count={count} skips={skips} focus={focus === "import"} />
				<OneHistoryCard count={count} />
				<SampleData />
			</div>
		</>
	);
}

/** The sample data stays one click away after a real source is in; the banner it shows leads back. */
function SampleData() {
	const { providerId, setProvider } = useApp();
	if (providerId === "demo") return null;
	return (
		<p className="muted small sources-sample">
			{t("Want to look around with made-up listening again?")}{" "}
			<button type="button" className="link" onClick={() => setProvider("demo")}>
				{t("Show sample data")}
			</button>
		</p>
	);
}
