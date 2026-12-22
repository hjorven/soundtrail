/** The Artists page's showpiece. Rules for everything that moves: motion.tsx. */
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../../app/state";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import type { TopArtist } from "../../../shared/providers/types";
import type { Tone } from "../../brand";
import { duration } from "../components/format";
import { clamp, isLite, useMotion } from "./motion";

const NS = "http://www.w3.org/2000/svg";
function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
	const e = document.createElementNS(NS, tag);
	for (const k in attrs) e.setAttribute(k, String(attrs[k]));
	parent?.appendChild(e);
	return e;
}

/**
 * The top artists circling "you": the more plays, the closer and bigger.
 * Drag (or arrow keys) to spin; pick an artist to see who it is. The ring in
 * the middle is the logo's "you are here".
 */
export function ArtistOrbit({
	artists,
	tones,
	href,
}: {
	artists: TopArtist[];
	tones: Tone[];
	href: (a: TopArtist) => string;
}) {
	const motion = useMotion();
	const motionRef = useRef(motion);
	motionRef.current = motion;
	const stageRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const [sel, setSel] = useState(-1);
	const { rank } = useApp();
	const byTime = rank === "minutes" && artists.some((a) => a.durationMs !== undefined);
	const list = artists.slice(0, 10);
	const sig = `${byTime}|${list.map((a) => `${a.uri || a.name}:${a.count ?? ""}:${a.durationMs ?? ""}`).join("|")}`;

	// biome-ignore lint/correctness/useExhaustiveDependencies: sig stands for the list's content
	useEffect(() => {
		const stage = stageRef.current;
		const svg = svgRef.current;
		if (!stage || !svg || list.length < 3) return;
		const ac = new AbortController();
		const on = { signal: ac.signal };
		const calm = () => !motionRef.current || isLite();
		// Without play counts (stats.fm Free) the rank is the weight.
		const weight = list.map((a, i) => (byTime ? (a.durationMs ?? 0) : (a.count ?? list.length - i)));
		const max = Math.max(...weight);
		const min = Math.min(...weight);
		const base = list.map((_, i) => i * 2.39996 + 0.6);
		let W = 0;
		let H = 0;
		let cx = 0;
		let cy = 0;
		let theta = 0;
		let av = 0;
		let raf = 0;
		let moved = 0;
		let drag: { a: number } | null = null;
		let current = -1;
		let nodes: { g: SVGGElement; orb: SVGCircleElement; ring: SVGCircleElement; rr: number; speed: number }[] = [];

		const pos = (i: number) => {
			const a = base[i] + theta * nodes[i].speed;
			return [cx + Math.cos(a) * nodes[i].rr, cy + Math.sin(a) * nodes[i].rr];
		};
		const place = () => {
			nodes.forEach((n, i) => {
				const [x, y] = pos(i);
				n.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
			});
		};
		const select = (i: number) => {
			if (nodes[current]) {
				nodes[current].orb.setAttribute("stroke", "#2b312d");
				nodes[current].ring.setAttribute("stroke", "none");
			}
			current = i;
			if (nodes[i]) {
				nodes[i].orb.setAttribute("stroke", "#2ce5a0");
				nodes[i].ring.setAttribute("stroke", "#2ce5a0");
			}
			setSel(i);
		};
		function build() {
			if (!stage || !svg) return;
			const r = stage.getBoundingClientRect();
			W = r.width;
			H = r.height;
			if (W < 10 || H < 10) return;
			cx = W / 2;
			cy = H / 2;
			svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
			svg.innerHTML = "";
			nodes = [];
			const R = Math.min(W, H) / 2 - 34;
			const minR = Math.max(64, R * 0.38);
			const k = clamp(Math.min(W, H) / 400, 0.7, 1);
			const orbits = sv("g", {}, svg);
			sv("circle", { cx, cy, r: 15, fill: "#2ce5a0" }, svg);
			sv("circle", { cx, cy, r: 5.4, fill: "#1f2421" }, svg);
			const centre = sv(
				"text",
				{ x: cx, y: cy + 31, "text-anchor": "middle", fill: "#a7b0ab", "font-size": 12, "font-weight": 700 },
				svg,
			);
			centre.textContent = t("you");
			const arts = sv("g", {}, svg);
			list.forEach((a, i) => {
				const far = max === min ? i / Math.max(1, list.length - 1) : (max - weight[i]) / (max - min);
				const rr = minR + (R - minR) * far ** 0.9;
				const size = (13 + 17 * Math.sqrt(weight[i] / max)) * k;
				const orb = sv(
					"circle",
					{
						cx,
						cy,
						r: rr,
						fill: "none",
						stroke: "#2b312d",
						"stroke-width": 3,
						"stroke-linecap": "round",
						"stroke-dasharray": "0.01 10",
					},
					orbits,
				);
				const g = sv("g", { class: "orbit-node", tabindex: 0, role: "button" }, arts);
				g.setAttribute(
					"aria-label",
					t("Number {n}: {name}", { n: i + 1, name: a.name }) +
						(a.count !== undefined ? `, ${tn(a.count, "{n} play", "{n} plays", a.count.toLocaleString(LOCALE))}` : ""),
				);
				// Invisible 44 px touch target; the visible circle stays its true size.
				sv("circle", { r: Math.max(22, size + 4), fill: "none", "pointer-events": "all" }, g);
				const ring = sv("circle", { r: size + 4, fill: "none", stroke: "none", "stroke-width": 2 }, g);
				sv("circle", { r: size, fill: tones[i].bg }, g);
				const letter = sv(
					"text",
					{
						"text-anchor": "middle",
						"dominant-baseline": "central",
						fill: tones[i].ink,
						"font-size": Math.round(size * 0.8),
						"font-weight": 900,
					},
					g,
				);
				letter.textContent = a.name.trim().charAt(0).toUpperCase();
				if (a.image) {
					const im = sv(
						"image",
						{
							href: a.image,
							x: -size,
							y: -size,
							width: size * 2,
							height: size * 2,
							preserveAspectRatio: "xMidYMid slice",
						},
						g,
					);
					im.style.clipPath = "circle(50%)";
					im.addEventListener("error", () => im.remove(), on);
				}
				g.addEventListener("focus", () => select(i), on);
				g.addEventListener(
					"keydown",
					(e) => {
						const d =
							e.key === "ArrowLeft" || e.key === "ArrowUp"
								? -1
								: e.key === "ArrowRight" || e.key === "ArrowDown"
									? 1
									: 0;
						if (!d) return;
						e.preventDefault();
						if (calm()) {
							theta += d * 0.12;
							place();
						} else {
							av += d * 0.022;
							loop();
						}
					},
					on,
				);
				nodes.push({ g, orb, ring, rr, speed: 1.5 - 0.8 * far });
			});
			place();
			if (current >= 0) select(current);
		}
		const frame = () => {
			raf = 0;
			if (drag) return;
			theta += av;
			av *= 0.94;
			place();
			if (Math.abs(av) > 0.0004) loop();
			else av = 0;
		};
		const loop = () => {
			if (!raf) raf = requestAnimationFrame(frame);
		};
		const angle = (e: PointerEvent) => {
			const r = svg.getBoundingClientRect();
			return Math.atan2(e.clientY - r.top - cy, e.clientX - r.left - cx);
		};
		svg.addEventListener(
			"pointerdown",
			(e) => {
				drag = { a: angle(e) };
				moved = 0;
				av = 0;
				svg.setPointerCapture(e.pointerId);
				svg.classList.add("is-grabbing");
			},
			on,
		);
		svg.addEventListener(
			"pointermove",
			(e) => {
				if (!drag) return;
				const a = angle(e);
				let d = a - drag.a;
				if (d > Math.PI) d -= 2 * Math.PI;
				if (d < -Math.PI) d += 2 * Math.PI;
				drag.a = a;
				theta += d;
				moved += Math.abs(d);
				av = d * 0.8;
				place();
			},
			on,
		);
		const up = (e: PointerEvent) => {
			if (!drag) return;
			drag = null;
			svg.classList.remove("is-grabbing");
			// A press without a drag is a pick.
			if (moved < 0.03) {
				const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".orbit-node");
				const i = nodes.findIndex((n) => n.g === el);
				// Focus has already picked a pressed artist; a press on empty space clears the pick.
				select(i);
			}
			if (calm()) av = 0;
			else loop();
		};
		svg.addEventListener("pointerup", up, on);
		svg.addEventListener("pointercancel", up, on);
		const ro = new ResizeObserver(build);
		ro.observe(stage);
		return () => {
			ac.abort();
			ro.disconnect();
			cancelAnimationFrame(raf);
			svg.innerHTML = "";
		};
	}, [sig]);

	if (list.length < 3) return null;
	const picked = list[sel];
	return (
		<figure className="panel play-stage">
			<div className="panel-head">
				<h2>{t("Your orbit")}</h2>
				<span className="panel-aside" role="status">
					{picked ? (
						<>
							#{sel + 1} {picked.name}
							{byTime && picked.durationMs !== undefined
								? ` · ${duration(picked.durationMs)}`
								: picked.count !== undefined &&
									` · ${tn(picked.count, "{n} play", "{n} plays", picked.count.toLocaleString(LOCALE))}`}{" "}
							·{" "}
							<a className="credit" href={href(picked)} target="_blank" rel="noreferrer noopener">
								{t("Open in Spotify")}
								<span className="sr-only">{t(" (opens in a new tab)")}</span>
							</a>
						</>
					) : byTime ? (
						t("Closer means more listening time. Drag to spin, pick an artist.")
					) : (
						t("Closer means more plays. Drag to spin, pick an artist.")
					)}
				</span>
			</div>
			<div className="orbit-stage" ref={stageRef}>
				<svg ref={svgRef} aria-label={t("Your top artists in orbit. Arrow keys spin it.")} />
			</div>
		</figure>
	);
}
