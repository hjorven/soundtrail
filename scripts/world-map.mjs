/**
 * Builds src/web/ui/world-map-data.ts: every country as one SVG path, for
 * the country map on the Data trail page. Run it again only to change the
 * borders or how fine they are.
 *
 * Source: Natural Earth 1:50m admin 0 countries (public domain).
 *
 *   curl -sSfL -o /tmp/ne_50m_admin_0_countries.geojson \
 *     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
 *   node scripts/world-map.mjs /tmp/ne_50m_admin_0_countries.geojson
 *
 * Decisions:
 * - Miller's projection, Antarctica left out: a close frame on Europe looks
 *   like Europe, without Mercator's giant Greenland.
 * - Borders simplified to about 15 km and written in tenths of a degree, so
 *   the whole world is a small file and still sharp when the map frames
 *   one region.
 * - Spotify writes conn_country as ISO 3166-1 alpha-2, so that is the key.
 *   Which countries are too small to see depends on the frame, so the map
 *   decides that (map-camera.ts), from the box written here.
 * - Natural Earth files overseas parts with their country (Réunion with
 *   France, Bonaire with the Netherlands), but they have codes of their
 *   own, so they are cut out and stand under those codes (PARTS). A place
 *   the file leaves out (Gibraltar) is a point without a shape (POINTS).
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const NORTH = 84;
const SOUTH = -57;
/** Simplification tolerance and grid, in degrees. */
const TOLERANCE = 0.15;
const GRID = 0.1;
/** Parts smaller than this (square degrees) are dropped, unless they are a country's largest. */
const MIN_PART = 0.08;

// Natural Earth leaves these without a code; Spotify would report the country they belong to.
const FIX = { Somaliland: "SO", "Northern Cyprus": "CY", "Siachen Glacier": "" };

/** Parts with an ISO code of their own: [code, the country the file puts them in, west, south, east, north]. */
const PARTS = [
	["GF", "FR", -55, 2, -51, 6],
	["GP", "FR", -62, 15.8, -61, 16.6],
	["MQ", "FR", -61.3, 14.3, -60.7, 15],
	["RE", "FR", 55, -21.5, 56, -20.8],
	["YT", "FR", 45, -13.1, 45.4, -12.6],
	["SJ", "NO", 10, 74, 34, 81],
	["BQ", "NL", -69, 12, -62.9, 17.7],
	["CX", "AU", 105, -11, 106, -10],
	["CC", "AU", 96, -13, 97, -11],
];
/** Places the file doesn't have at all: [code, longitude, latitude]. */
const POINTS = [
	["GI", -5.35, 36.14],
	["TK", -171.8, -9.2],
];

const RAD = Math.PI / 180;
const millerY = (lat) => (1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD))) / RAD;
const TOP = millerY(NORTH);
const HEIGHT = TOP - millerY(SOUTH);
/** [x, y] in degrees from the top left corner of the map: x is longitude + 180. */
const project = ([lon, lat]) => [lon + 180, TOP - millerY(Math.max(SOUTH - 5, Math.min(NORTH + 5, lat)))];

const file = process.argv[2];
if (!file) {
	console.error("usage: node scripts/world-map.mjs <ne_50m_admin_0_countries.geojson>");
	process.exit(1);
}
const geo = JSON.parse(readFileSync(file, "utf-8"));

function area(ring) {
	let a = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
	return Math.abs(a) / 2;
}

/** Douglas-Peucker on a closed ring, split at the point farthest from its start (a ring ends where it begins). */
function simplify(ring, tol) {
	const keep = new Uint8Array(ring.length);
	let far = 0;
	let farD = -1;
	for (let i = 1; i < ring.length; i++) {
		const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
		if (d > farD) {
			farD = d;
			far = i;
		}
	}
	keep[0] = keep[far] = keep[ring.length - 1] = 1;
	const stack = [
		[0, far],
		[far, ring.length - 1],
	];
	while (stack.length) {
		const [a, b] = stack.pop();
		const [ax, ay] = ring[a];
		const [bx, by] = ring[b];
		const dx = bx - ax;
		const dy = by - ay;
		const len = Math.hypot(dx, dy) || 1;
		let worst = -1;
		let at = -1;
		for (let i = a + 1; i < b; i++) {
			const d = Math.abs(dy * (ring[i][0] - ax) - dx * (ring[i][1] - ay)) / len;
			if (d > worst) {
				worst = d;
				at = i;
			}
		}
		if (worst > tol) {
			keep[at] = 1;
			stack.push([a, at], [at, b]);
		}
	}
	return ring.filter((_, i) => keep[i]);
}

function inside(ring, x, y) {
	let hit = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = ring[i];
		const [xj, yj] = ring[j];
		if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
	}
	return hit;
}

/** The box around a ring: [x0, y0, x1, y1]. */
function boxOf(ring) {
	const xs = ring.map((pt) => pt[0]);
	const ys = ring.map((pt) => pt[1]);
	return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The code a polygon belongs to: its country's, or its own where it is one of PARTS. */
function codeOf(rings, country) {
	const [w, s, e, n] = boxOf(rings[0]);
	const part = PARTS.find((p) => p[1] === country && w >= p[2] && s >= p[3] && e <= p[4] && n <= p[5]);
	return part ? part[0] : country;
}

/** Per code: polygons (projected), the main part's box, the label point. */
const countries = new Map();
const cut = new Map(PARTS.map(([code]) => [code, []]));
for (const f of geo.features) {
	const p = f.properties;
	// ISO_A2_EH: "TW" where ISO_A2 says "CN-TW", "FR" and "NO" where it says -99.
	const code = /^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : FIX[p.ADMIN];
	if (code === undefined) throw new Error(`no code for ${p.ADMIN}`);
	if (!code || code === "AQ") continue;
	const polys = [];
	for (const rings of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)
		(cut.get(codeOf(rings, code)) ?? polys).push(rings.map((r) => r.map(project)));
	if (polys.length === 0) continue;
	const total = polys.reduce((n, rings) => n + area(rings[0]), 0);
	const label = project([p.LABEL_X, p.LABEL_Y]);
	const c = countries.get(code) ?? { polys: [], total: 0 };
	c.polys.push(...polys);
	// Where two features share a code (Australia and its Indian Ocean islands), the bigger one frames it.
	if (total > c.total) {
		c.total = total;
		c.label = label;
		const main =
			polys.find((rings) => inside(rings[0], label[0], label[1])) ??
			polys.reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a));
		c.box = boxOf(main[0]);
	}
	countries.set(code, c);
}
for (const [code, polys] of cut) {
	if (polys.length === 0) throw new Error(`no part found for ${code}`);
	const main = polys.reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a));
	const box = boxOf(main[0]);
	countries.set(code, { polys, box, label: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] });
}
for (const [code, lon, lat] of POINTS) {
	const label = project([lon, lat]);
	countries.set(code, { polys: [], box: [...label, ...label], label });
}

const q = (v) => Math.round(v / GRID);
/** One path per country: absolute start of each ring, then relative steps, in tenths of a degree. */
function pathOf(polys) {
	let largest = 0;
	for (const rings of polys) largest = Math.max(largest, area(rings[0]));
	let d = "";
	for (const rings of polys) {
		if (area(rings[0]) < MIN_PART && area(rings[0]) < largest) continue;
		for (const ring of rings) {
			if (ring !== rings[0] && area(ring) < MIN_PART) continue;
			const pts = simplify(ring, TOLERANCE).map(([x, y]) => [q(x), q(y)]);
			const clean = pts.filter((pt, i) => i === 0 || pt[0] !== pts[i - 1][0] || pt[1] !== pts[i - 1][1]);
			if (clean.length < 3) continue;
			d += `M${clean[0][0]} ${clean[0][1]}l`;
			const steps = [];
			for (let i = 1; i < clean.length; i++) steps.push(`${clean[i][0] - clean[i - 1][0]} ${clean[i][1] - clean[i - 1][1]}`);
			d += `${steps.join(" ")}z`;
		}
	}
	return d;
}

const codes = [...countries.keys()].sort();
const r1 = (v) => Math.round(v * 10) / 10;
const lines = codes.map((code) => {
	const c = countries.get(code);
	const [x0, y0, x1, y1] = c.box;
	const nums = [c.label[0], c.label[1], x0, y0, x1, y1].map(r1).join(", ");
	return `\t${code}: [\n\t\t${JSON.stringify(pathOf(c.polys))},\n\t\t${nums.replace(/, /g, ",\n\t\t")},\n\t],`;
});

const out = `/**
 * Every country as an SVG path in Miller's projection, from ${NORTH}° N to ${-SOUTH}° S.
 * Made by scripts/world-map.mjs from Natural Earth (public domain); don't edit by hand.
 * Map units are degrees: x is longitude + 180, y runs down from ${NORTH}° N.
 * Paths are in tenths of those units (draw them scaled by 0.1).
 */
export const MAP_WIDTH = 360;
export const MAP_HEIGHT = ${r1(HEIGHT)};
/**
 * Per ISO 3166-1 alpha-2 code: path (empty for a place without a shape),
 * label point x and y, and the main part's box (x0, y0, x1, y1).
 */
export const COUNTRIES: Readonly<Record<string, readonly [string, number, number, number, number, number, number]>> =
	{
${lines.join("\n")}
	};
`;
const target = fileURLToPath(new URL("../src/web/ui/world-map-data.ts", import.meta.url));
writeFileSync(target, out);
// The repository's formatter has the last word on layout, so lint passes without a second step.
execSync(`npx biome format --write "${target}"`, { stdio: "ignore" });
console.log(`${codes.length} countries, ${out.length} bytes`);
