/**
 * Generated artwork for the demo's invented artists and albums: the logo's
 * own vocabulary (dots, a line, a ring) in one brand data colour, so sample
 * pages look like Soundtrail instead of a wall of initials. Solid colours
 * only, as the brand book asks. Returned as data: URLs (allowed by img-src).
 */

/** Data colours from the brand book: fill and the ink that reads on it. */
const TONES: [string, string][] = [
	["#e8613c", "#0b0d0c"],
	["#8e6cf0", "#0b0d0c"],
	["#3c9be8", "#0b0d0c"],
	["#c99a1e", "#0b0d0c"],
	["#e8507a", "#0b0d0c"],
	["#5fa35a", "#0b0d0c"],
	["#5b6f86", "#f3f5f2"],
	["#a2459c", "#f3f5f2"],
];

function hash(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
	return h;
}

const cache = new Map<string, string>();

export function demoArt(name: string, round: boolean): string {
	const key = `${round ? "a" : "b"}:${name}`;
	const hit = cache.get(key);
	if (hit) return hit;
	const h = hash(name);
	const [bg, ink] = TONES[h % TONES.length];
	let body: string;
	if (round) {
		// Artist: a ring ("you are here") with a short trail of dots leading in.
		const angle = ((h >>> 3) % 360) * (Math.PI / 180);
		const dots = [0, 1, 2, 3]
			.map((i) => {
				const r = 34 - i * 6;
				const x = 50 + Math.cos(angle) * r;
				const y = 50 + Math.sin(angle) * r;
				return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(3.4 - i * 0.3).toFixed(1)}" fill="${ink}"/>`;
			})
			.join("");
		body = `${dots}<circle cx="50" cy="50" r="9" fill="none" stroke="${ink}" stroke-width="5"/>`;
	} else {
		// Album: a winding trail across the cover, dotted then solid, ending in a ring.
		const y1 = 18 + (h % 20);
		const y2 = y1 + 28 + ((h >>> 5) % 20);
		const x2 = 24 + ((h >>> 9) % 30);
		const dots = [0, 1, 2, 3, 4].map((i) => `<circle cx="${12 + i * 9}" cy="${y1}" r="3.2" fill="${ink}"/>`).join("");
		const path = `M54 ${y1} H76 Q86 ${y1} 86 ${y1 + 10} V${y2 - 10} Q86 ${y2} 76 ${y2} H${x2}`;
		body = `${dots}<path d="${path}" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/><circle cx="${x2 - 8}" cy="${y2}" r="6" fill="none" stroke="${ink}" stroke-width="4"/>`;
	}
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="300" height="300"><rect width="100" height="100" fill="${bg}"/>${body}</svg>`;
	const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
	cache.set(key, url);
	return url;
}
