// Size brake: what a first visit has to download before the app starts, compressed as the server
// sends it. Fails above the limit. Run after pnpm build:web: pnpm check:size
//
// Over the limit? First look for what grew. If it is worth it, raise the number here in the same
// pull request and say why; when pages load on demand, lower it again.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// js: 250 until 12/2026. The new pages and showpieces need room; back down once pages load on demand (package 40).
// css: 20 until 12/2026. The same new pages filled it up; back down with package 40 too.
const LIMITS_KB = { js: 300, css: 25 };

const html = readFileSync("dist-web/index.html", "utf8");
let ok = true;
for (const [type, limit] of Object.entries(LIMITS_KB)) {
	const files = [...html.matchAll(new RegExp(`(?:src|href)="(assets/[^"]+\\.${type})"`, "g"))].map((m) => m[1]);
	if (files.length === 0) throw new Error(`Size check: dist-web/index.html names no .${type} file.`);
	const kb = files.reduce((sum, f) => sum + gzipSync(readFileSync(`dist-web/${f}`), { level: 9 }).length, 0) / 1000;
	const fits = kb <= limit;
	ok &&= fits;
	console.log(`${fits ? "ok  " : "FAIL"} ${type}: ${kb.toFixed(1)} kB gzip, limit ${limit} kB`);
}
process.exit(ok ? 0 : 1);
