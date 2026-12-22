/** Artists page and grid, and the artists of one genre. */
import { useRef } from "react";
import { genreTitle } from "../../../app/format";
import { useApp } from "../../../app/state";
import { t, tn } from "../../../shared/i18n/i18n";
import { distinctDemoArt } from "../../../shared/providers/demo/demo-art";
import { periodLabel } from "../../../shared/providers/periods";
import type { TopArtist } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import { Loaded, Shelf } from "../components/basics";
import { Art, ArtistCard, artistHref, type Move } from "../components/cards";
import { num } from "../components/format";
import { hasGenre, useGenreArtists } from "../components/genre-artists";
import { Icon } from "../components/icons";
import { GONE_FROM, gone, type Movement, movement } from "../components/moves";
import { rowKeys } from "../components/row-keys";
import { CardShapes, StageShapes } from "../components/shapes";
import { itemKey, tonesFor, useStat } from "../data";
import { ArtistOrbit, orbitHint } from "../fx/artist-orbit";
import { Enter, useFlip, useMotion } from "../fx/motion";
import {
	EmptyPeriod,
	isEmpty,
	moveOf,
	Page,
	RankSwitch,
	shelfCount,
	useGridColumns,
	usePreviousRanks,
	useShownKey,
} from "./shared";

const LIMIT = 50;

/** Sample portraits next to each other differ in colour, as `tonesFor` does it for missing pictures. */
function apart(list: TopArtist[]): TopArtist[] {
	const images = distinctDemoArt(list.map((a) => a.image));
	return list.map((a, i) => (images[i] === a.image ? a : { ...a, image: images[i] }));
}

/** The whole list with a bar under each artist: how close they come to the first. */
function RankedCards({
	list,
	rank,
	moves,
	most,
}: {
	list: TopArtist[];
	/** The order the list is in. */
	rank: RankMode;
	moves?: Move[];
	/** Place in the list of the one mark in Mint. */
	most?: number;
}) {
	// Neighbours never share a colour (brand book), so tones are assigned per list.
	const tones = tonesFor(list.map((a) => a.name));
	const keys = rowKeys(list);
	const measure = (a: TopArtist) => (rank === "minutes" ? a.durationMs : a.count) ?? 0;
	const top = Math.max(...list.map(measure));
	return (
		<Enter as="ol" className="grid is-artists" hold={1100}>
			{apart(list).map((a, i) => (
				<ArtistCard
					key={keys[i]}
					a={a}
					tone={tones[i]}
					rank={rank}
					move={moves?.[i]}
					most={i === most}
					// Without counts (stats.fm Free) the rank is all we know: bars step down by position.
					share={top > 0 ? measure(a) / top : 1 - i / list.length}
				/>
			))}
		</Enter>
	);
}

/** What the marks add up to. The name leads to the card with the one Mint mark. */
function MovesLine({
	moved,
	list,
	onShow,
	waiting,
}: {
	moved: Movement;
	list: TopArtist[];
	onShow: (key: string) => void;
	/** The next sentence is on its way: this one only keeps its place, so the list doesn't jump. */
	waiting?: boolean;
}) {
	const { most, fresh } = moved;
	const climber = most && list[most.at];
	return (
		<p className={waiting ? "moves-line is-waiting" : "moves-line"}>
			{most && climber && (
				<>
					{t("Biggest climb:")}{" "}
					<button type="button" className="link" onClick={() => onShow(itemKey(climber))}>
						{climber.name}
					</button>{" "}
					{/* In brackets: a comma after the button could start the next line. */}
					<span className="moves-part">{tn(most.by, "({n} place up).", "({n} places up).", num(most.by))}</span>{" "}
					{most.others > 0 && `${tn(most.others, "{n} other climbed as far.", "{n} others climbed as far.")} `}
				</>
			)}
			{fresh > 0 && <span className="moves-part">{tn(fresh, "{n} is new.", "{n} are new.")}</span>}
		</p>
	);
}

/** Who was near the top in the period before and is missing now. */
function Gone({ list }: { list: TopArtist[] }) {
	const tones = tonesFor(list.map((a) => a.name));
	const keys = rowKeys(list);
	return (
		<Shelf title={t("Not in the list anymore")}>
			<p className="note gone-note">
				{t("In the top {n} the period before, not in the top {m} now.", { n: GONE_FROM, m: LIMIT })}
			</p>
			<ul className="gone">
				{apart(list).map((a, i) => (
					<li key={keys[i]}>
						<a className="gone-link" href={artistHref(a.name)}>
							<Art src={a.image} name={a.name} round tone={tones[i]} />
							<span>
								<span className="gone-name">{a.name}</span>
								<span className="gone-rank">{t("was number {n}", { n: a.rank })}</span>
							</span>
						</a>
					</li>
				))}
			</ul>
		</Shelf>
	);
}

export function ArtistGrid({ limit, shelf }: { limit: number; shelf?: boolean }) {
	return shelf ? <ArtistShelf limit={limit} /> : <ArtistList limit={limit} />;
}

/** The first artists in one or two full rows, for Home. */
function ArtistShelf({ limit }: { limit: number }) {
	const [cols, gridRef] = useGridColumns();
	const q = useStat<TopArtist[]>("topArtists", { limit });
	const rank = useShownKey(q, useApp().rank) as RankMode;
	const prev = usePreviousRanks("topArtists", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<CardShapes n={shelfCount(cols)} round />}>
			{(d) => {
				const list = d.slice(0, shelfCount(cols));
				const tones = tonesFor(list.map((a) => a.name));
				const keys = rowKeys(list);
				return (
					<div ref={flip}>
						<ol className="grid is-artists" ref={gridRef}>
							{apart(list).map((a, i) => (
								<ArtistCard key={keys[i]} a={a} tone={tones[i]} rank={rank} move={moveOf(prev, itemKey(a), a.rank)} />
							))}
						</ol>
					</div>
				);
			}}
		</Loaded>
	);
}

/** The list to come, with the line above it where there will be one. */
function ListShapes({ n, moves }: { n: number; moves: boolean }) {
	return (
		<>
			{moves && <p className="moves-line is-waiting">{"\u00a0"}</p>}
			<CardShapes n={n} round bar />
		</>
	);
}

function ArtistList({ limit }: { limit: number }) {
	const q = useStat<TopArtist[]>("topArtists", { limit });
	const rank = useShownKey(q, useApp().rank) as RankMode;
	const prev = usePreviousRanks("topArtists", limit);
	const flip = useFlip<HTMLDivElement>(q.data);
	const motion = useMotion();
	const said = useRef<{ moved: Movement; list: TopArtist[] }>();
	const show = (key: string) => {
		const card = [...(flip.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])].find(
			(el) => el.dataset.key === key,
		);
		card?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
		card?.scrollIntoView({ block: "center", behavior: motion ? "smooth" : "instant" });
	};
	return (
		<Loaded q={q} empty={isEmpty} emptyText={<EmptyPeriod />} skeleton={<ListShapes n={limit} moves={prev !== null} />}>
			{(d) => {
				const moves = d.map((a) => moveOf(prev, itemKey(a), a.rank));
				const moved = movement(moves);
				if (prev !== undefined) said.current = moved ? { moved, list: d } : undefined;
				const missing = gone((prev?.before ?? []) as TopArtist[], d, (x) => d.some((a) => itemKey(a) === itemKey(x)));
				return (
					<>
						{said.current ? (
							<MovesLine {...said.current} onShow={show} waiting={prev === undefined} />
						) : (
							prev === undefined && <p className="moves-line is-waiting">{"\u00a0"}</p>
						)}
						<div ref={flip}>
							<RankedCards list={d} rank={rank} moves={moves} most={moved?.most?.at} />
						</div>
						{missing.length > 0 && <Gone list={missing} />}
					</>
				);
			}}
		</Loaded>
	);
}

/** Where the discs of the placeholder lie: one in the middle, the others around it. */
const ORBIT: [number, number, number][] = [
	[50, 50, 24],
	[66, 34, 15],
	[34, 62, 14],
	[60, 80, 12],
	[38, 22, 11],
	[80, 60, 10],
	[20, 38, 10],
];

/** The Artists page's one showpiece: the top ten in orbit. Uses the list the grid already loaded. */
function OrbitPanel() {
	const q = useStat<TopArtist[]>("topArtists", { limit: LIMIT });
	// Until the new order is there, the list and its numbers both stay the ones before.
	const rank = useShownKey(q, useApp().rank) as RankMode;
	const list = q.data?.slice(0, 10) ?? [];
	if (q.data === undefined && q.status === "loading")
		return (
			<StageShapes
				title={t("Your orbit")}
				aside={orbitHint(rank === "minutes")}
				className="orbit-panel"
				stage="orbit-stage"
				discs={ORBIT}
			/>
		);
	if (list.length < 3) return null;
	return <ArtistOrbit artists={apart(list)} tones={tonesFor(list.map((a) => a.name))} rank={rank} />;
}

export function ArtistsView({ genre }: { genre?: string }) {
	return genre ? <GenreArtists key={genre} genre={genre} /> : <AllArtists />;
}

function AllArtists() {
	// The same request as the grid's: with nothing in it there is nothing to rank.
	const none = useStat<TopArtist[]>("topArtists", { limit: LIMIT }).data?.length === 0;
	return (
		<Page title={t("Artists")} aside={!none && <RankSwitch />}>
			<OrbitPanel />
			<ArtistGrid limit={LIMIT} />
		</Page>
	);
}

/** Every artist with this genre, ranked among themselves. */
function GenreArtists({ genre }: { genre: string }) {
	const { periodId, rank: selected } = useApp();
	const { q, whole } = useGenreArtists();
	const rank = useShownKey(q, selected) as RankMode;
	const flip = useFlip<HTMLDivElement>(q.data);
	const tagged = hasGenre(genre);
	const title = genreTitle(genre);
	const none = !!q.data && !q.data.some(tagged);
	return (
		<Page
			title={title}
			kicker={`${t("Artists tagged")} · ${periodLabel(periodId)}`}
			titleIsName
			aside={!none && <RankSwitch />}
		>
			<a className="back-link" href="#/genres">
				<Icon name="back" size={16} />
				{t("All genres")}
			</a>
			<Loaded
				q={q}
				empty={(d) => !d.some(tagged)}
				emptyText={
					q.data?.length === 0 ? (
						<EmptyPeriod />
					) : whole ? (
						t("None of your artists in this period are tagged {genre}.", { genre: title })
					) : (
						t("None of your top artists in this period are tagged {genre}.", { genre: title })
					)
				}
				skeleton={<CardShapes n={LIMIT} round bar />}
			>
				{(d) => {
					const all = d.filter(tagged);
					const list = all.slice(0, LIMIT).map((a, i) => ({ ...a, rank: i + 1 }));
					return (
						<>
							{!whole && <p className="note gone-note">{t("From your top {n} artists.", { n: num(d.length) })}</p>}
							{whole && all.length > LIMIT && (
								<p className="note gone-note">
									{t("The first {n} of {total} artists.", { n: LIMIT, total: num(all.length) })}
								</p>
							)}
							<div ref={flip}>
								<RankedCards list={list} rank={rank} />
							</div>
						</>
					);
				}}
			</Loaded>
		</Page>
	);
}
