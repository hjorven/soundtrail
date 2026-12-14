// Checks the German UI text: every literal passed to t() or tn() under src/ must have an entry in
// src/shared/i18n/de.ts, and every entry there must still be used. Run: node scripts/check-i18n.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname;
const DE_FILE = join(ROOT, "shared/i18n/de.ts");

function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) return files(p);
		return /\.tsx?$/.test(name) && p !== DE_FILE ? [p] : [];
	});
}

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const T_CALL = new RegExp(String.raw`\bt\(\s*${STR}`, "g");
const TN_CALL = new RegExp(String.raw`\btn\(\s*[^,]+,\s*${STR}\s*,\s*${STR}`, "g");
const unquote = (s) => JSON.parse(`"${s}"`);

const used = new Map();
for (const file of files(ROOT)) {
	const src = readFileSync(file, "utf8");
	if (!/from "[./]*(?:shared\/)?i18n(?:\/i18n)?"|from "\.\/i18n"/.test(src) && !file.endsWith("i18n.ts")) continue;
	const rel = file.slice(ROOT.length);
	for (const m of src.matchAll(T_CALL)) used.set(unquote(m[1]), rel);
	for (const m of src.matchAll(TN_CALL)) {
		used.set(unquote(m[1]), rel);
		used.set(unquote(m[2]), rel);
	}
}

const deSrc = readFileSync(DE_FILE, "utf8");
const keys = new Set();
for (const m of deSrc.matchAll(/^\t(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$]*)):/gm)) keys.add(m[1] !== undefined ? unquote(m[1]) : m[2]);

const missing = [...used].filter(([k]) => !keys.has(k));
const unused = [...keys].filter((k) => !used.has(k));
for (const [k, f] of missing) console.error(`missing German text (${f}): ${JSON.stringify(k)}`);
for (const k of unused) console.error(`unused German text: ${JSON.stringify(k)}`);
console.log(`${used.size} texts, ${missing.length} missing, ${unused.length} unused`);
if (missing.length || unused.length) process.exit(1);
