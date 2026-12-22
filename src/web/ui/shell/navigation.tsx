/** Navigation: the sidebar with its source list, and the phone tab bar with the "More" sheet. */
import { useEffect, useRef } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { BRAND } from "../../brand";
import { Lockup, SrOnly } from "../components/basics";
import { Icon } from "../components/icons";
import { type Route, shareLink } from "../route";
import { available, SOURCE_IDS, sourceDetail, sourceName } from "./active-source";
import { navPage, PAGES, type Page } from "./routes";

/**
 * Choosing the active source is a single choice among options, not
 * navigation: radio buttons with a dot (Apple HIG lists: options get a
 * selection mark, navigation gets a highlight).
 */
function SourceList({ count }: { count: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<div className="library">
			<div className="library-head">
				<h2 id="sources-title">{t("Sources")}</h2>
				{/* Leads to the Sources page, so it's a "go to" chevron, not a "create here" plus. */}
				<a className="text-link" href="#/sources">
					{t("Manage")}
					<SrOnly>{t(" sources")}</SrOnly>
					<Icon name="chevron" size={16} />
				</a>
			</div>
			{ids.length === 0 ? (
				<p className="note">{t("No source yet.")}</p>
			) : (
				<fieldset className="radio-list">
					<legend className="sr-only">{t("Show stats from")}</legend>
					{ids.map((id) => (
						<label key={id} className="radio-row">
							<input type="radio" name="active-source" checked={providerId === id} onChange={() => setProvider(id)} />
							<span className="radio-text">
								<span className="radio-name">{sourceName(id)}</span>
								<span className="radio-sub">{sourceDetail(id, count)}</span>
							</span>
						</label>
					))}
				</fieldset>
			)}
		</div>
	);
}

const NAV: Page[] = [
	"",
	"year",
	"tracks",
	"artists",
	"albums",
	"genres",
	"times",
	"history",
	"compare",
	"datatrail",
	"settings",
];

/**
 * All pages stay in the navigation for every source (Apple: don't hide tabs
 * when content is unavailable); a page the source can't fill explains why.
 */
export function Sidebar({ route, count }: { route: Route; count: number | null }) {
	return (
		<aside className="sidebar">
			<nav className="panel nav" aria-label={t("Pages")}>
				<a className="brand" href="#/">
					<Lockup />
					<SrOnly>{t("{brand} home", { brand: BRAND.name })}</SrOnly>
				</a>
				{NAV.map((p) => {
					const current = navPage(route.page) === p;
					return (
						<a
							key={p}
							className="nav-item"
							aria-current={current ? (route.page === p ? "page" : "true") : undefined}
							href={`#/${p}`}
						>
							<Icon name={PAGES[p].icon} filled={current} />
							<span>{PAGES[p].label}</span>
						</a>
					);
				})}
			</nav>
			<div className="panel grow">
				<SourceList count={count} />
			</div>
		</aside>
	);
}

/**
 * Four destinations in a thumb-width bar (Material 3: three to five); the
 * rest sit behind "More". "More" opens a modal sheet from the bottom edge it
 * belongs to: a native <dialog>, so Escape closes it, focus stays inside
 * and returns to "More" afterwards. The label stays "More"; the filled icon
 * on a Mint pill says one of its pages is open.
 */
export function BottomNav({ route }: { route: Route }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const main: Page[] = ["", "tracks", "artists"];
	const rest: Page[] = [
		"year",
		"compare",
		"albums",
		"genres",
		"times",
		"history",
		"datatrail",
		"share",
		"sources",
		"settings",
	];
	const inRest = rest.includes(route.page);
	// biome-ignore lint/correctness/useExhaustiveDependencies: close the sheet after navigating
	useEffect(() => dialog.current?.close(), [route.page]);
	return (
		<>
			<dialog
				ref={dialog}
				className="sheet"
				aria-labelledby="more-title"
				// A click on the backdrop lands on the dialog element itself.
				onClick={(e) => e.target === dialog.current && dialog.current?.close()}
			>
				<div className="sheet-head">
					<h2 id="more-title">{t("More pages")}</h2>
					<button type="button" className="icon-btn" aria-label={t("Close")} onClick={() => dialog.current?.close()}>
						<Icon name="close" size={20} />
					</button>
				</div>
				<nav aria-label={t("More pages")}>
					{rest.map((p) => {
						const current = navPage(route.page) === p;
						return (
							<a
								key={p}
								className="sheet-item"
								aria-current={current ? (route.page === p ? "page" : "true") : undefined}
								href={p === "share" ? shareLink(route.page) : `#/${p}`}
								// The open page (or one whose link only differs in ?period=) doesn't change
								// route.page, so the effect below wouldn't close the sheet.
								onClick={() => dialog.current?.close()}
							>
								<Icon name={PAGES[p].icon} filled={current} />
								{PAGES[p].label}
							</a>
						);
					})}
				</nav>
			</dialog>
			<nav className="bottom-nav" aria-label={t("Pages")}>
				{main.map((p) => {
					const current = navPage(route.page) === p;
					return (
						<a key={p} aria-current={current ? (route.page === p ? "page" : "true") : undefined} href={`#/${p}`}>
							<span className="nav-pill">
								<Icon name={PAGES[p].icon} filled={current} />
							</span>
							<span>{PAGES[p].label}</span>
						</a>
					);
				})}
				<button
					type="button"
					aria-haspopup="dialog"
					data-active={inRest || undefined}
					onClick={() => dialog.current?.showModal()}
				>
					<span className="nav-pill">
						<Icon name="more" filled={inRest} />
					</span>
					<span>{t("More")}</span>
					{inRest && <SrOnly>{t(", {page} is open", { page: PAGES[route.page].label })}</SrOnly>}
				</button>
			</nav>
		</>
	);
}
