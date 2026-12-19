/**
 * Builds src/web/ui/world-map-data.ts: the world as a grid of dots, each dot
 * holding the country it lies in. The Data trail page draws its country map
 * from it. Run it again only to change the grid or the borders.
 *
 * Source: Natural Earth 1:50m admin 0 countries (public domain).
 *
 *   curl -sSfL -o /tmp/ne_50m_admin_0_countries.geojson \
 *     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
 *   node scripts/world-map.mjs /tmp/ne_50m_admin_0_countries.geojson
 *
 * Decisions:
 * - Miller's projection (see below), Antarctica left out: the map shows
 *   where you were, and a close frame on Europe should still look like it.
 * - A dot belongs to the country under its centre. Countries too small to
 *   own a centre (Malta, Singapore, Andorra) get the dot under their
 *   label point, so every country Spotify can name has at least one dot.
 * - Spotify writes conn_country as ISO 3166-1 alpha-2, so that is the key.
 */
import { readFileSync, writeFileSync } from "node:fs";

const STEP = 1; // degrees of longitude per dot, and the same distance down
const NORTH = 84;
const SOUTH = -57;
const COLS = Math.round(360 / STEP);

/**
 * Miller's projection: rows closer together in latitude towards the poles,
 * so Europe and Scandinavia keep their shape in a close frame, without
 * Mercator's giant Greenland. y in degrees, like the columns.
 */
const RAD = Math.PI / 180;
const millerY = (lat) => (1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD))) / RAD;
const millerLat = (y) => (2.5 * Math.atan(Math.exp(0.8 * y * RAD)) - 0.625 * Math.PI) / RAD;
const TOP = millerY(NORTH);
const ROWS = Math.round((TOP - millerY(SOUTH)) / STEP);
const rowOf = (lat) => Math.max(0, Math.min(ROWS - 1, Math.floor((TOP - millerY(lat)) / STEP)));

// Natural Earth leaves these without a code; Spotify would report the country they belong to.
const FIX = { Somaliland: "SO", "Northern Cyprus": "CY", "Siachen Glacier": "" };

const file = process.argv[2];
if (!file) {
	console.error("usage: node scripts/world-map.mjs <ne_50m_admin_0_countries.geojson>");
	process.exit(1);
}
const geo = JSON.parse(readFileSync(file, "utf-8"));

const shapes = [];
const labels = [];
for (const f of geo.features) {
	const p = f.properties;
	// ISO_A2_EH: "TW" where ISO_A2 says "CN-TW", "FR" and "NO" where it says -99.
	const code = /^[A-Z]{2}$/.test(p.ISO_A2_EH) ? p.ISO_A2_EH : FIX[p.ADMIN];
	if (code === undefined) throw new Error(`no code for ${p.ADMIN}`);
	if (code === "AQ") continue;
	const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
	for (const rings of polys) {
		let [x0, y0, x1, y1] = [180, 90, -180, -90];
		for (const [x, y] of rings[0]) {
			x0 = Math.min(x0, x);
			x1 = Math.max(x1, x);
			y0 = Math.min(y0, y);
			y1 = Math.max(y1, y);
		}
		shapes.push({ code, rings, box: [x0, y0, x1, y1] });
	}
	labels.push({ code, x: p.LABEL_X, y: p.LABEL_Y, polys });
}

/** Even-odd ray cast over every ring, so holes (Lesotho in South Africa) stay holes. */
function inside(rings, x, y) {
	let hit = false;
	for (const ring of rings) {
		for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
			const [xi, yi] = ring[i];
			const [xj, yj] = ring[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
		}
	}
	return hit;
}

const grid = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
for (let r = 0; r < ROWS; r++) {
	const y = millerLat(TOP - (r + 0.5) * STEP);
	for (let c = 0; c < COLS; c++) {
		const x = -180 + (c + 0.5) * STEP;
		for (const s of shapes) {
			const [x0, y0, x1, y1] = s.box;
			if (x < x0 || x > x1 || y < y0 || y > y1) continue;
			if (inside(s.rings, x, y)) {
				grid[r][c] = s.code;
				break;
			}
		}
	}
}

const owned = new Set(grid.flat().filter((c) => c !== null));
for (const { code, x, y } of labels) {
	if (!code || owned.has(code)) continue;
	if (y > NORTH || y < SOUTH) continue;
	const r = rowOf(y);
	const c = Math.floor((x + 180) / STEP);
	grid[r][c] = code;
	owned.add(code);
}

/**
 * The main land of each country, in dots: the part under its label point
 * (or its largest part). The map frames these, so French Guiana doesn't
 * stretch a trip to Paris across the Atlantic.
 */
const boxes = {};
const area = (ring) => Math.abs(ring.reduce((a, [x, y], i) => a + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0)) / 2;
// Where two features share a code (Australia and its Indian Ocean islands), the bigger one frames it.
labels.sort((a, b) => b.polys.reduce((n, r) => n + area(r[0]), 0) - a.polys.reduce((n, r) => n + area(r[0]), 0));
for (const { code, x, y, polys } of labels) {
	if (!code || boxes[code]) continue;
	const main = polys.find((rings) => inside(rings, x, y)) ?? polys.reduce((a, b) => (area(b[0]) > area(a[0]) ? b : a));
	const xs = main[0].map((pt) => pt[0]);
	const ys = main[0].map((pt) => pt[1]);
	const col = (lon) => Math.max(0, Math.min(COLS - 1, Math.floor((lon + 180) / STEP)));
	boxes[code] = [col(Math.min(...xs)), rowOf(Math.max(...ys)), col(Math.max(...xs)), rowOf(Math.min(...ys))];
}

// One character per dot: " " is sea, "-" land without a code, any other a country by its place in CODES.
const codes = [...owned].filter(Boolean).sort();
// Printable ASCII without the characters a template string or the sea and border marks need, then Latin Extended.
const keys = [];
for (let n = 0x21; n <= 0x7e; n++) if (!"\\`$-".includes(String.fromCharCode(n))) keys.push(String.fromCharCode(n));
for (let n = 0x100; keys.length < codes.length; n++) keys.push(String.fromCharCode(n));
const KEYS = keys.slice(0, codes.length).join("");
// Runs: the dot's character, then the run's length as one character from U+00C0 on.
const RUN = 0xc0;
const rows = grid.map((row) => {
	const chars = row.map((code) => (code === null ? " " : code === "" ? "-" : KEYS[codes.indexOf(code)]));
	let out = "";
	for (let i = 0; i < chars.length; ) {
		let n = 1;
		while (i + n < chars.length && chars[i + n] === chars[i]) n++;
		out += chars[i] + String.fromCharCode(RUN + n);
		i += n;
	}
	return out;
});

const out = `/**
 * The world as ${COLS} × ${ROWS} dots, ${STEP}° of longitude apart, from ${NORTH}° N to ${-SOUTH}° S
 * in Miller's projection. Made by scripts/world-map.mjs from Natural Earth
 * (public domain); don't edit by hand.
 * A row is a list of runs, two characters each: what the dots are (" " sea,
 * "-" land without a country code, any other the country
 * CODES[MAP_KEYS.indexOf(character)]), then how many, as charCode - MAP_RUN.
 */
export const MAP_COLS = ${COLS};
export const MAP_ROWS = ${ROWS};
export const MAP_RUN = ${RUN};
export const MAP_KEYS =
	${JSON.stringify(KEYS)};
export const CODES: readonly string[] = [
${codes.map((c) => `\t${JSON.stringify(c)},`).join("\n")}
];
/** Each country's main land as [first column, first row, last column, last row]. */
export const MAP_BOXES: Readonly<Record<string, readonly [number, number, number, number]>> = {
${codes.map((c) => `\t${c}: [${boxes[c].join(", ")}],`).join("\n")}
};
export const MAP_GRID: readonly string[] = [
${rows.map((r) => `\t\`${r}\`,`).join("\n")}
];
`;
writeFileSync(new URL("../src/web/ui/world-map-data.ts", import.meta.url), out);
console.log(`${COLS}×${ROWS} dots, ${codes.length} countries, ${grid.flat().filter((c) => c !== null).length} on land`);
