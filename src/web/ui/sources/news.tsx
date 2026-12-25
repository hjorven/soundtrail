/** Settings, "What's new": the last few things worth knowing, newest first. The whole list is CHANGELOG.md. */
import { useEffect } from "react";
import { longDate } from "../../../shared/i18n/dates";
import { t } from "../../../shared/i18n/i18n";
import { BRAND } from "../../brand";
import { SrOnly } from "../components/basics";
import { markNewsSeen } from "../news-seen";
import { Card } from "./parts";

interface News {
	/** The day it came, "2026-12-26". A new first entry also needs NEWEST in news-seen.ts. */
	day: string;
	title: string;
	text: string;
	/** Where to try it. */
	href?: string;
}

export const NEWS: News[] = [
	{
		day: "2026-12-26",
		title: t("One history from both"),
		text: t("Join your Spotify export and ListenBrainz. Every play counts once."),
		href: "#/sources",
	},
	{
		day: "2026-12-26",
		title: t("World charts"),
		text: t("What people on stats.fm play most, and how much of it you know."),
		href: "#/charts",
	},
	{
		day: "2026-12-26",
		title: t("Copy list"),
		text: t("Take your top songs, artists, albums or genres along as text."),
		href: "#/tracks",
	},
	{
		day: "2026-12-26",
		title: t("Details for a bug report"),
		text: t("At the bottom of every page: one click copies what helps to find the fault."),
	},
	{
		day: "2026-12-25",
		title: t("Eight languages"),
		text: t("Spanish, French, Italian, Dutch, Polish and Portuguese joined English and German. Choose under Options."),
	},
	{
		day: "2026-12-23",
		title: t("A page for every genre"),
		text: t("With its share, its songs and its artists."),
		href: "#/genres",
	},
];

export function NewsCard({ focus }: { focus: boolean }) {
	useEffect(() => markNewsSeen(), []);
	return (
		<Card title={t("What's new")} focus={focus}>
			<ul className="news">
				{NEWS.map(({ day, title, text, href }) => (
					<li key={title}>
						<strong>{href ? <a href={href}>{title}</a> : title}</strong>
						<span className="muted small">{longDate(new Date(`${day}T12:00`))}</span>
						<span>{text}</span>
					</li>
				))}
			</ul>
			<p className="note">
				<a
					className="link"
					href={`https://github.com/${BRAND.repo}/blob/main/CHANGELOG.md`}
					target="_blank"
					rel="noreferrer noopener"
				>
					{t("All changes on GitHub")}
					<SrOnly>{t(" (opens in a new tab)")}</SrOnly>
				</a>
			</p>
		</Card>
	);
}
