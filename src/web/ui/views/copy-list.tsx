/** "Copy list": what a page ranks as plain text, for a message or a note. */
import { useEffect, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { PERIOD_IDS, periodLabel } from "../../../shared/providers/periods";
import type { Summary } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { useMeasure } from "../components/cards";
import { type CopyLine, listText } from "../copy-core";
import { fitOf, type Query, useShownDays, useStat } from "../data";
import { serviceGap } from "../service-note";
import { RankSwitch } from "./shared";

/** How long the button says that it worked. */
const SAID_MS = 2500;

/** The button alone. `text` is null while the list on screen is not the one asked for. */
export function CopyButton({ text }: { text: string | null }) {
	const [said, setSaid] = useState<{ ok: boolean }>();
	useEffect(() => {
		if (!said?.ok) return;
		const timer = setTimeout(() => setSaid(undefined), SAID_MS);
		return () => clearTimeout(timer);
	}, [said]);
	const copy = async () => {
		if (text === null) return;
		try {
			await navigator.clipboard.writeText(text);
			setSaid({ ok: true });
		} catch {
			setSaid({ ok: false });
		}
	};
	return (
		<span className="copy-list">
			<button type="button" className="btn-outline is-small" aria-disabled={text === null} onClick={() => void copy()}>
				{said?.ok ? t("Copied") : t("Copy list")}
			</button>
			<span className={said?.ok === false ? "note is-error" : "sr-only"} role="status">
				{said && (said.ok ? t("List copied.") : t("This browser doesn't allow copying here."))}
			</span>
		</span>
	);
}

interface Item {
	rank: number;
	name: string;
	artistName?: string;
	count?: number;
	durationMs?: number;
}

/**
 * Beside the title of a list: the button and the order it is in. `list` is what is on screen of `q`;
 * undefined while that isn't settled.
 */
export function ListTools<T extends Item>({
	q,
	list,
	title,
	filter,
	value,
}: {
	q: Query<T[]>;
	list: T[] | undefined;
	title: string;
	/** What the list was narrowed to. */
	filter?: string;
	/** Instead of plays or time. */
	value?: (x: T) => string | null;
}) {
	const { provider, providerId, periodId, rank } = useApp();
	const measure = useMeasure(rank as RankMode);
	// Dates that name themselves need no second mention; "All time" has none.
	const named = (PERIOD_IDS as readonly string[]).includes(periodId);
	const days = useShownDays(named);
	const summary = useStat<Summary>("summary", { off: providerId !== "listenbrainz" });
	const ready = !!list?.length && fitOf([q, summary]) !== "waiting";
	const lines = (): CopyLine[] =>
		(list ?? []).map((x) => ({ rank: x.rank, name: x.name, artist: x.artistName, value: (value ?? measure)(x) }));
	const text = ready
		? listText([title, filter, `${periodLabel(periodId)}${days}`], lines(), [
				t("Source: {source}", { source: provider.name }),
				serviceGap(summary.data?.service, provider.name),
			])
		: null;
	return (
		<div className="list-tools">
			<CopyButton text={text} />
			<RankSwitch />
		</div>
	);
}
