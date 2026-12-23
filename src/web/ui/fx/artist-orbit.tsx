/** The Artists page's showpiece. Rules for everything that moves: motion.tsx. */
import { useLayoutEffect, useRef, useState } from "react";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import type { TopArtist } from "../../../shared/providers/types";
import type { RankMode } from "../../../shared/settings/registry";
import type { Tone } from "../../brand";
import { announce } from "../a11y";
import { artistHref } from "../components/cards";
import { duration } from "../components/format";
import { initial } from "../components/initial";
import { itemKey } from "../data";
import { currentRoute, keepOnLeave, openFrom } from "../route";
import { isLite, useMotion } from "./motion";
import { coast, orbitPlaces, type Place, shortWay, swing } from "./orbit-math";

const NS = "http://www.w3.org/2000/svg";
/** Artists move to their new orbit, or the picked one to the top, in this time (ms). */
const GLIDE_MS = 600;
/** A press that moves less than this (px) is a pick, not a drag. */
const SLOP = 5;
/** Where a picked artist comes to rest when picked by key. */
const TOP = -Math.PI / 2;

function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
	const e = document.createElementNS(NS, tag);
	set(e, attrs);
	parent?.appendChild(e);
	return e;
}
function set(e: Element, attrs: Record<string, string | number>): void {
	for (const k in attrs) e.setAttribute(k, String(attrs[k]));
}

interface OrbitItem {
	key: string;
	name: string;
	/** What a screen reader says: rank, name and plays. */
	label: string;
	href: string;
	image?: string;
	tone: Tone;
	weight: number;
}

/** How far an artist still is from its place. All zero: it has arrived. */
interface Offset {
	angle: number;
	radius: number;
	size: number;
	opacity: number;
}
const ARRIVED: Offset = { angle: 0, radius: 0, size: 0, opacity: 0 };

interface Node {
	item: OrbitItem;
	place: Place;
	opacity: number;
	/** Where the current move started, as the distance to `place` and `opacity`. */
	off: Offset;
	orb: SVGCircleElement;
	/** What is seen. A layer of its own, so the picked artist can be drawn on top. */
	art: SVGGElement;
	disc: SVGCircleElement;
	ring: SVGCircleElement;
	letter: SVGTextElement;
	photo?: SVGImageElement;
	photoUrl?: string;
	/** What is focused and read out, always in rank order. */
	link: SVGGElement;
	target: SVGCircleElement;
}

/** How the orbit was left: who was picked and how far it was turned. */
interface Left {
	picked?: string;
	spin: number;
	turn: number;
}

/** Draws the orbit into `svg` and answers pointer and keys, until `stop`. It starts as it was `left`. */
function createOrbit(
	stage: HTMLElement,
	svg: SVGSVGElement,
	calm: () => boolean,
	onPick: (key?: string) => void,
	was?: Left,
) {
	const ac = new AbortController();
	const on = { signal: ac.signal };
	const orbits = sv("g", {}, svg);
	const centre = sv("g", {}, svg);
	sv("circle", { class: "orbit-you", r: 15 }, centre);
	sv("circle", { class: "orbit-hole", r: 5.4 }, centre);
	sv(
		"text",
		{ class: "orbit-label", y: 31, "text-anchor": "middle", "font-size": 12, "font-weight": 700 },
		centre,
	).textContent = t("you");
	const arts = sv("g", { "aria-hidden": "true" }, svg);
	const links = sv("g", {}, svg);

	let W = 0;
	let H = 0;
	let nodes: Node[] = [];
	let leaving: Node[] = [];
	let picked = was?.picked;
	// Two turns: `spin` is the play (inner artists go faster), `turn` moves all of them as one.
	let spin = was?.spin ?? 0;
	let v = 0;
	let turn = was?.turn ?? 0;
	let turning: { from: number; by: number; at: number } | null = null;
	let movingSince: number | null = null;
	let raf = 0;
	let last = 0;
	let drag: {
		id: number;
		x: number;
		y: number;
		angle: number;
		started: boolean;
		side: number;
		moves: { at: number; by: number }[];
	} | null = null;

	/** What is left of a move that began at `at`: 1 at its start, 0 at its end. */
	const left = (at: number, now: number) => (1 - Math.min(1, Math.max(0, (now - at) / GLIDE_MS))) ** 3;
	const shown = (n: Node, now: number) => {
		const k = movingSince === null ? 0 : left(movingSince, now);
		return {
			angle: n.place.angle + spin * n.place.speed + turn + n.off.angle * k,
			radius: n.place.radius + n.off.radius * k,
			size: n.place.size + n.off.size * k,
			opacity: n.opacity + n.off.opacity * k,
		};
	};
	const spot = (n: Node, now: number) => {
		const s = shown(n, now);
		return { ...s, x: W / 2 + Math.cos(s.angle) * s.radius, y: H / 2 + Math.sin(s.angle) * s.radius };
	};
	const paint = (now: number) => {
		for (const n of [...nodes, ...leaving]) {
			const s = spot(n, now);
			const at = `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})`;
			set(n.art, { transform: `${at} scale(${(s.size / n.place.size).toFixed(3)})`, opacity: s.opacity.toFixed(3) });
			set(n.orb, { r: s.radius.toFixed(1), opacity: s.opacity.toFixed(3) });
			n.link.setAttribute("transform", at);
		}
	};
	const settle = () => {
		movingSince = null;
		for (const n of nodes) n.off = ARRIVED;
		for (const n of leaving) {
			n.art.remove();
			n.orb.remove();
		}
		leaving = [];
	};
	const frame = (now: number) => {
		raf = 0;
		if (calm()) {
			v = 0;
			if (turning) turn = turning.from + turning.by;
			turning = null;
			settle();
		}
		if (v) {
			const step = coast(v, Math.max(0, now - last));
			spin += step.turned;
			v = step.v;
		}
		last = now;
		if (turning) {
			const k = left(turning.at, now);
			turn = turning.from + turning.by * (1 - k);
			if (k === 0) turning = null;
		}
		if (movingSince !== null && left(movingSince, now) === 0) settle();
		paint(now);
		if (v || turning || movingSince !== null) raf = requestAnimationFrame(frame);
	};
	const run = () => {
		if (raf) return;
		last = performance.now();
		raf = requestAnimationFrame(frame);
	};
	/** Everything stays where it is right now. */
	const hold = () => {
		v = 0;
		turning = null;
	};

	const mark = () => {
		for (const n of nodes) {
			const is = n.item.key === picked;
			for (const e of [n.orb, n.ring]) e.classList.toggle("is-picked", is);
			if (is) arts.append(n.art);
		}
		// One tab stop: the picked artist, or the first one.
		const stop = nodes.find((n) => n.item.key === picked) ?? nodes[0];
		for (const n of nodes) n.link.setAttribute("tabindex", n === stop ? "0" : "-1");
	};
	const pick = (key?: string) => {
		if (key === picked) return;
		picked = key;
		mark();
		onPick(key);
	};
	const toTop = (n: Node) => {
		v = 0;
		const by = shortWay(TOP - (n.place.angle + spin * n.place.speed + turn));
		if (calm()) {
			turning = null;
			turn += by;
			paint(performance.now());
		} else {
			turning = { from: turn, by, at: performance.now() };
			run();
		}
	};
	const onKey = (e: KeyboardEvent) => {
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const i = nodes.findIndex((n) => n.link === e.currentTarget);
		if (i < 0) return;
		if (e.key === "Enter") {
			e.preventDefault();
			openFrom(nodes[i].link);
			return;
		}
		const to: Record<string, number> = {
			ArrowRight: (i + 1) % nodes.length,
			ArrowDown: (i + 1) % nodes.length,
			ArrowLeft: (i - 1 + nodes.length) % nodes.length,
			ArrowUp: (i - 1 + nodes.length) % nodes.length,
			Home: 0,
			End: nodes.length - 1,
		};
		if (!(e.key in to)) return;
		e.preventDefault();
		const next = nodes[to[e.key]];
		next.link.focus({ preventScroll: true });
		toTop(next);
	};

	const setPhoto = (n: Node) => {
		if (n.photoUrl === n.item.image) return;
		n.photoUrl = n.item.image;
		n.photo?.remove();
		n.photo = undefined;
		if (!n.item.image) return;
		const photo = sv("image", { href: n.item.image, preserveAspectRatio: "xMidYMid slice" });
		photo.style.clipPath = "circle(50%)";
		// A broken picture leaves the initial.
		photo.addEventListener("error", () => photo.remove(), on);
		n.letter.after(photo);
		n.photo = photo;
	};
	const dress = (n: Node) => {
		const { item } = n;
		const { size } = n.place;
		setPhoto(n);
		set(n.disc, { r: size, fill: item.tone.bg });
		set(n.ring, { r: size + 4 });
		set(n.letter, { fill: item.tone.ink, "font-size": Math.round(size * 0.8) });
		n.letter.textContent = initial(item.name);
		if (n.photo) set(n.photo, { x: -size, y: -size, width: size * 2, height: size * 2 });
		// At least 44 px to touch; the visible circle stays its true size.
		n.target.setAttribute("r", String(Math.max(22, size + 4)));
		set(n.link, { "aria-label": item.label, "data-href": item.href });
	};
	const create = (item: OrbitItem, place: Place): Node => {
		const orb = sv(
			"circle",
			{ class: "orbit-path", "stroke-width": 3, "stroke-linecap": "round", "stroke-dasharray": "0.01 10" },
			orbits,
		);
		const art = sv("g", {}, arts);
		const ring = sv("circle", { class: "orbit-ring", "stroke-width": 2 }, art);
		const disc = sv("circle", { class: "orbit-disc" }, art);
		const letter = sv("text", { "text-anchor": "middle", "dominant-baseline": "central", "font-weight": 900 }, art);
		const link = sv("g", { class: "orbit-node", role: "link", tabindex: -1 });
		const target = sv("circle", { fill: "none", "pointer-events": "all" }, link);
		const n: Node = { item, place, opacity: 1, off: ARRIVED, orb, art, disc, ring, letter, link, target };
		link.addEventListener("focus", () => pick(n.item.key), on);
		link.addEventListener("keydown", onKey, on);
		// Screen readers click without a pointer; a real press is a pick (below).
		link.addEventListener(
			"click",
			(e) => {
				if (e.detail === 0) openFrom(link);
			},
			on,
		);
		return n;
	};
	const layOut = () => {
		set(svg, { viewBox: `0 0 ${W} ${H}` });
		for (const g of [orbits, centre]) g.setAttribute("transform", `translate(${W / 2} ${H / 2})`);
	};

	/** Shows these artists. Whoever was here before glides to the new place, others come in from outside. */
	const show = (items: OrbitItem[]) => {
		if (!W || !H) {
			W = stage.clientWidth;
			H = stage.clientHeight;
			layOut();
		}
		const now = performance.now();
		const places = orbitPlaces(
			items.map((i) => i.weight),
			W,
			H,
		);
		const outside = Math.min(W, H) / 2 + 10;
		const before = new Map([...leaving, ...nodes].map((n) => [n.item.key, { n, was: shown(n, now) }]));
		const first = nodes.length === 0;
		const focused = nodes.find((n) => n.link === document.activeElement);
		const old = [...nodes, ...leaving];
		nodes = items.map((item, i) => {
			const place = places[i];
			const known = before.get(item.key);
			before.delete(item.key);
			const n = known?.n ?? create(item, place);
			const was = known?.was ?? {
				angle: place.angle + spin * place.speed + turn,
				radius: outside,
				size: place.size,
				opacity: 0,
			};
			n.item = item;
			n.place = place;
			n.opacity = 1;
			n.off = {
				angle: shortWay(was.angle - (place.angle + spin * place.speed + turn)),
				radius: was.radius - place.radius,
				size: was.size - place.size,
				opacity: was.opacity - 1,
			};
			dress(n);
			return n;
		});
		leaving = old.filter((n) => !nodes.includes(n));
		for (const n of leaving) {
			const was = shown(n, now);
			n.link.remove();
			n.place = { ...n.place, radius: outside };
			n.opacity = 0;
			n.off = { angle: 0, radius: was.radius - outside, size: 0, opacity: was.opacity };
		}
		// In rank order again. The focused one stays where it is and the others move around it: taking it
		// out of the page would drop the focus.
		if (nodes.some((n, i) => links.children[i] !== n.link)) {
			const still = nodes.find((n) => n === focused);
			let before = still?.link ?? null;
			for (const n of nodes) {
				if (n === still) before = null;
				else links.insertBefore(n.link, before);
			}
		}
		if (picked !== undefined && !nodes.some((n) => n.item.key === picked)) pick(undefined);
		mark();
		// Only when the focused artist is gone.
		if (focused && !links.contains(document.activeElement)) nodes[0].link.focus({ preventScroll: true });
		const moves = [...nodes, ...leaving].some(
			(n) =>
				Math.abs(n.off.angle) > 0.001 || Math.abs(n.off.radius) > 0.1 || Math.abs(n.off.size) > 0.1 || n.off.opacity,
		);
		if (first || calm() || !moves) settle();
		else {
			movingSince = now;
			run();
		}
		paint(now);
	};

	const angleOf = (e: PointerEvent) => {
		const r = svg.getBoundingClientRect();
		return Math.atan2(e.clientY - r.top - H / 2, e.clientX - r.left - W / 2);
	};
	svg.addEventListener(
		"pointerdown",
		(e) => {
			if (!e.isPrimary || e.button !== 0) return;
			hold();
			const upper = e.clientY < svg.getBoundingClientRect().top + H / 2;
			drag = {
				id: e.pointerId,
				x: e.clientX,
				y: e.clientY,
				angle: angleOf(e),
				started: false,
				side: upper ? 1 : -1,
				moves: [],
			};
			svg.setPointerCapture(e.pointerId);
			svg.classList.add("is-grabbing");
		},
		on,
	);
	// A press alone doesn't move the focus: whether it is a pick shows when it ends.
	svg.addEventListener("mousedown", (e) => e.preventDefault(), on);
	svg.addEventListener(
		"pointermove",
		(e) => {
			if (!drag || e.pointerId !== drag.id) return;
			const angle = angleOf(e);
			const dx = e.clientX - drag.x;
			if (!drag.started) {
				if (Math.hypot(dx, e.clientY - drag.y) < SLOP) return;
				drag.started = true;
				drag.angle = angle;
				drag.x = e.clientX;
				return;
			}
			// A finger moves the page up and down, so sideways alone has to turn the orbit, wherever it starts.
			const by =
				e.pointerType === "touch" ? (drag.side * dx) / (Math.min(W, H) / 2 - 34) : shortWay(angle - drag.angle);
			drag.angle = angle;
			drag.x = e.clientX;
			drag.moves = [...drag.moves.slice(-30), { at: e.timeStamp, by }];
			spin += by;
			paint(performance.now());
		},
		on,
	);
	svg.addEventListener(
		"pointerup",
		(e) => {
			if (!drag || e.pointerId !== drag.id) return;
			const { started, moves } = drag;
			drag = null;
			svg.classList.remove("is-grabbing");
			if (started) {
				v = calm() ? 0 : swing(moves, e.timeStamp);
				if (v) run();
				return;
			}
			const r = svg.getBoundingClientRect();
			const now = performance.now();
			// The nearest one, because the touch targets of two artists can overlap.
			let hit: Node | undefined;
			let nearest = Number.POSITIVE_INFINITY;
			for (const n of nodes) {
				const s = spot(n, now);
				const d = Math.hypot(e.clientX - r.left - s.x, e.clientY - r.top - s.y);
				if (d < nearest && d <= Math.max(22, s.size + 4)) {
					nearest = d;
					hit = n;
				}
			}
			if (hit) {
				hit.link.focus({ preventScroll: true });
				pick(hit.item.key);
				announce(hit.item.label);
			} else {
				if (links.contains(document.activeElement)) (document.activeElement as SVGElement).blur();
				pick(undefined);
			}
		},
		on,
	);
	// The browser took the gesture over to scroll the page: neither a pick nor a throw.
	svg.addEventListener(
		"pointercancel",
		(e) => {
			if (e.pointerId !== drag?.id) return;
			drag = null;
			svg.classList.remove("is-grabbing");
		},
		on,
	);
	const ro = new ResizeObserver(() => {
		const { clientWidth: w, clientHeight: h } = stage;
		if (w < 10 || h < 10 || (w === W && h === H)) return;
		W = w;
		H = h;
		layOut();
		settle();
		const places = orbitPlaces(
			nodes.map((n) => n.item.weight),
			W,
			H,
		);
		nodes.forEach((n, i) => {
			n.place = places[i];
			dress(n);
		});
		paint(performance.now());
	});
	ro.observe(stage);

	return {
		show,
		/** As it stands now, or where a turn under way will end. */
		left: (): Left => ({ picked, spin, turn: turning ? turning.from + turning.by : turn }),
		stop() {
			ac.abort();
			ro.disconnect();
			cancelAnimationFrame(raf);
			svg.replaceChildren();
		},
	};
}

/**
 * The top artists circling "you": the more plays, the closer and bigger.
 * Drag to spin, pick an artist to see who it is; with the keyboard the arrow
 * keys go from artist to artist and Enter opens the artist's page. The ring in
 * the middle is the logo's "you are here". Back from an artist it is as it was left.
 */
export function ArtistOrbit({
	artists,
	tones,
	rank,
}: {
	artists: TopArtist[];
	tones: Tone[];
	/** The order `artists` are in, which can be the one before while the chosen one loads. */
	rank: RankMode;
}) {
	const motion = useMotion();
	const motionRef = useRef(motion);
	motionRef.current = motion;
	const stageRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const orbit = useRef<ReturnType<typeof createOrbit>>();
	const [was] = useState(() => currentRoute().place?.kept as Left | undefined);
	const [sel, setSel] = useState(was?.picked);
	const byTime = rank === "minutes" && artists.some((a) => a.durationMs !== undefined);

	// Drawn before the page puts the focus back on what was opened (Main), so it can be found.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `was` never changes
	useLayoutEffect(() => {
		if (!stageRef.current || !svgRef.current) return;
		const calm = () => !motionRef.current || isLite();
		const made = createOrbit(stageRef.current, svgRef.current, calm, setSel, was);
		orbit.current = made;
		const forget = keepOnLeave(made.left);
		return () => {
			forget();
			made.stop();
		};
	}, []);

	const playsOf = (a: TopArtist) =>
		a.count !== undefined ? tn(a.count, "{n} play", "{n} plays", a.count.toLocaleString(LOCALE)) : undefined;
	const timeOf = (a: TopArtist) => (byTime && a.durationMs !== undefined ? duration(a.durationMs) : undefined);
	const items = artists.map((a, i) => ({
		key: itemKey(a),
		name: a.name,
		label: [t("Number {n}: {name}", { n: i + 1, name: a.name }), timeOf(a), playsOf(a)].filter(Boolean).join(", "),
		href: hrefOf(a),
		image: a.image,
		tone: tones[i],
		// Without play counts (stats.fm Free) the rank is the weight.
		weight: byTime ? (a.durationMs ?? 0) : (a.count ?? artists.length - i),
	}));
	const content = JSON.stringify(items);
	// biome-ignore lint/correctness/useExhaustiveDependencies: content stands for the items
	useLayoutEffect(() => orbit.current?.show(items), [content]);

	const at = artists.findIndex((a) => itemKey(a) === sel);
	const picked = artists[at];
	return (
		<figure className="panel play-stage orbit-panel">
			<div className="panel-head">
				<h2>{t("Your orbit")}</h2>
				<span className="panel-aside">
					{picked ? (
						<>
							{[`#${at + 1} ${picked.name}`, timeOf(picked) ?? playsOf(picked)].filter(Boolean).join(" · ")} ·{" "}
							<a className="credit" href={hrefOf(picked)}>
								{t("Open artist page")}
							</a>
						</>
					) : (
						orbitHint(byTime)
					)}
				</span>
			</div>
			<div className="orbit-stage" ref={stageRef}>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset can't hold a drawing */}
				<svg
					ref={svgRef}
					role="group"
					aria-label={t(
						"Your top artists in orbit. Arrow keys go from artist to artist, Enter opens the artist's page.",
					)}
				/>
			</div>
		</figure>
	);
}

export const orbitHint = (byTime: boolean) =>
	byTime
		? t("Closer means more listening time. Drag to spin, pick an artist.")
		: t("Closer means more plays. Drag to spin, pick an artist.");

const hrefOf = (a: TopArtist) => artistHref(a.name, a.id);
