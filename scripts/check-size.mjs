// Size brake: what a first visit has to download before the app starts, compressed as the server
// sends it. Fails above the limit. Run after pnpm build:web: pnpm check:size
//
// Over the limit? First look for what grew. If it is worth it, raise the number here in the same
// pull request and say why.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// js: the start, the connect page of a first visit and the largest file of texts. The other pages load when
// they are opened, so a new one hardly counts here.
const LIMITS_KB = { js: 211.5, css: 26.5 };

const size = (f) => gzipSync(readFileSync(`dist-web/${f}`), { level: 9 }).length;
const html = readFileSync("dist-web/index.html", "utf8");
let ok = true;
for (const [type, limit] of Object.entries(LIMITS_KB)) {
	const files = [...html.matchAll(new RegExp(`(?:src|href)="(assets/[^"]+\\.${type})"`, "g"))].map((m) => m[1]);
	// Every language but English loads one, before the first text shows (src/web/main.tsx).
	if (type === "js") {
		const texts = readdirSync("dist-web/assets").filter((f) => /^part-[a-z]{2}-/.test(f)).map((f) => `assets/${f}`);
		files.push(texts.sort((a, b) => size(b) - size(a))[0]);
	}
	if (files.length === 0) throw new Error(`Size check: dist-web/index.html names no .${type} file.`);
	const kb = files.reduce((sum, f) => sum + size(f), 0) / 1000;
	const fits = kb <= limit;
	ok &&= fits;
	console.log(`${fits ? "ok  " : "FAIL"} ${type}: ${kb.toFixed(1)} kB gzip, limit ${limit} kB`);
}
process.exit(ok ? 0 : 1);
