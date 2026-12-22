/**
 * Navigation. From 1200 px the sidebar with its source list; from 601 px the same pages as a rail
 * of signs; on phones a tab bar with the "More" sheet, at the left edge when held sideways.
 */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { t } from "../../../shared/i18n/i18n";
import { BRAND } from "../../brand";
import { Lockup, SrOnly } from "../components/basics";
import { upTo } from "../components/format";
import { Icon } from "../components/icons";
import { type Route, shareLink } from "../route";
import { Sheet } from "../sheet";
import { available, SOURCE_IDS, sourceDetail, sourceName } from "./active-source";
import { navPage, PAGES, type Page } from "./routes";
import { useTurnPlace } from "./turn-place";

/**
 * Choosing the active source is a single choice among options, not
 * navigation: radio buttons with a dot (Apple HIG lists: options get a
 * selection mark, navigation gets a highlight).
 */
function SourceList({ route, count, dataEnd }: { route: Route; count: number | null; dataEnd: number | null }) {
	const { providerId, setProvider } = useApp();
	const ids = SOURCE_IDS.filter((id) => available(id, count));
	return (
		<div className="library">
			<div className="library-head">
				<h2 id="sources-title">{t("Sources")}</h2>
				{/* Leads to the Sources page, so it's a "go to" chevron, not a "create here" plus. */}
				<a className="text-link" href="#/sources" aria-current={route.page === "sources" ? "page" : undefined}>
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
								{id === "local" && dataEnd !== null && <span className="radio-sub">{upTo(dataEnd)}</span>}
							</span>
						</label>
					))}
				</fieldset>
			)}
		</div>
	);
}

/**
 * All pages in their groups, in the one order the sidebar and "More" share. They stay for every
 * source (Apple: don't hide tabs when content is unavailable); a page the source can't fill
 * explains why.
 */
const GROUPS: { title?: string; pages: Page[] }[] = [
	{ pages: ["", "year"] },
	{ title: t("Your music"), pages: ["tracks", "artists", "albums", "genres"] },
	{ title: t("When and where"), pages: ["times", "history", "datatrail"] },
	{ title: t("With others"), pages: ["compare", "share"] },
	{ pages: ["sources", "settings"] },
];

/** The pages with a place of their own in the tab bar; the rest is behind "More". */
const TABS: Page[] = ["", "tracks", "artists"];

function PageLink({ page, route, className }: { page: Page; route: Route; className: string }) {
	const current = navPage(route.page, route.params) === page;
	return (
		<a
			className={className}
			data-page={page}
			aria-current={current ? (route.page === page ? "page" : "true") : undefined}
			href={page === "share" ? shareLink(route.page, route.params) : `#/${page}`}
		>
			<Icon name={PAGES[page].icon} filled={current} />
			<span>{PAGES[page].label}</span>
		</a>
	);
}

function PageGroups({ route, className, without = [] }: { route: Route; className: string; without?: Page[] }) {
	return (
		<>
			{GROUPS.map(({ title, pages }) => (
				// biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, these are links
				<div key={pages[0]} className="nav-group" role="group" aria-label={title}>
					{/* Hidden where there is no height for it; the group keeps its name. */}
					{title && (
						<p className="nav-title" aria-hidden="true">
							{title}
						</p>
					)}
					{pages
						.filter((p) => !without.includes(p))
						.map((p) => (
							<PageLink key={p} page={p} route={route} className={className} />
						))}
				</div>
			))}
		</>
	);
}

export function Sidebar({ route, count, dataEnd }: { route: Route; count: number | null; dataEnd: number | null }) {
	// Turning the device swaps the navigation, and with it what scrolls: the window or the page panel.
	useTurnPlace();
	const nav = useRef<HTMLElement>(null);
	// In a low window the pages scroll: the open one comes into view. The last group always is (navigation.css).
	// biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
	useEffect(() => {
		const list = nav.current;
		const open = list?.querySelector(".nav-group:not(:last-child) [aria-current]");
		const last = list?.lastElementChild;
		if (!list || !open || !last || list.scrollHeight <= list.clientHeight) return;
		// Not scrollIntoView: in Chromium the next Tab would start from there and pass by "Skip to content".
		const { top, bottom } = open.getBoundingClientRect();
		const over = bottom - last.getBoundingClientRect().top;
		const under = list.getBoundingClientRect().top - top;
		if (over > 0) list.scrollTop += over;
		else if (under > 0) list.scrollTop -= under;
	}, [route.visit]);
	return (
		<aside className="sidebar">
			<nav ref={nav} className="panel nav" aria-label={t("Pages")}>
				<a className="brand" href="#/">
					<Lockup />
					<SrOnly>{t("{brand} home", { brand: BRAND.name })}</SrOnly>
				</a>
				<PageGroups route={route} className="nav-item" />
			</nav>
			<div className="panel grow">
				<SourceList route={route} count={count} dataEnd={dataEnd} />
			</div>
		</aside>
	);
}

/**
 * Four destinations in a thumb-width bar (Material 3: three to five); the
 * rest sit behind "More". The label stays "More"; the filled icon on a Mint
 * pill says one of its pages is open.
 */
export function BottomNav({ route }: { route: Route }) {
	const [open, setOpen] = useState(false);
	const more = useRef<HTMLButtonElement>(null);
	const inMore = !TABS.includes(navPage(route.page, route.params));
	return (
		<>
			{open && (
				<Sheet title={t("More pages")} button={more} onClose={() => setOpen(false)}>
					{/* A link closes the sheet on its way to the page (route.ts). */}
					<nav className="sheet-pages" aria-label={t("More pages")}>
						<PageGroups route={route} className="sheet-item" without={TABS} />
					</nav>
				</Sheet>
			)}
			<nav className="bottom-nav" aria-label={t("Pages")}>
				{TABS.map((p) => {
					const current = navPage(route.page, route.params) === p;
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
					ref={more}
					type="button"
					aria-haspopup="dialog"
					aria-expanded={open}
					data-active={inMore || undefined}
					onClick={() => setOpen(true)}
				>
					<span className="nav-pill">
						<Icon name="more" filled={inMore} />
					</span>
					<span>{t("More")}</span>
					{inMore && <SrOnly>{t(", {page} is open", { page: PAGES[navPage(route.page, route.params)].label })}</SrOnly>}
				</button>
			</nav>
		</>
	);
}
