// Checks the German UI text: every literal passed to t() or tn() under src/ must have an entry in
// src/shared/i18n/de.ts, and every entry there must still be used. The German lines are also read for
// words the app says differently and for places where a line may break inside a number.
// Run: node scripts/check-i18n.mjs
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

// A string literal in double or single quotes (Biome picks single quotes when the text holds a double quote).
const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')`;
// The literal must be the whole first argument: t("a" + x) is not a key.
const T_CALL = new RegExp(String.raw`\bt\s*\(\s*${STR}\s*[,)]`, "g");
const TN_CALL = new RegExp(String.raw`\btn\s*\(\s*[^,]+,\s*${STR}\s*,\s*${STR}\s*[,)]`, "g");
const TN_ANY = /\btn\s*\(/g;
// Any other first argument (a variable, a ternary) can't be checked, so it isn't allowed.
const T_ANY = /\bt\s*\(\s*(?=["'])/g;
const T_OTHER = /\bt\s*\(\s*(?!["'\s)])/g;
// Comments are blanked out (newlines kept, so reported line numbers stay right). A string that holds
// "//" (a URL) is skipped as a whole, so only real comments go.
const stripComments = (src) =>
	src.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m, str) =>
		str ? m : m.replace(/[^\n]/g, ""),
	);
const unquote = (q) => (q[0] === '"' ? JSON.parse(q) : JSON.parse(`"${q.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`));

// One word per thing in German. Left: what must not be there, right: what the app says.
const WORDS = [
	[/API-Schlüssel/i, "API-Key"],
	[/Bildunterschrift|Text zum Posten/i, "Text"],
	[/Play-Verlauf/i, "Hörverlauf"],
	[/Streaming-Verlauf/i, "Streamingverlauf (Spotify's own spelling)"],
	[/noch einmal/i, "nochmal"],
	[/importiere(?![\p{L}])/iu, "importier"],
	[/\bdas Zip\b/i, "die Zip"],
	[/\bWrapped\b/i, "Dein Jahr"],
];
// A number and what it counts stay on one line: "\u00a0" between them, not a space.
const LOOSE = [
	[/ %/, "a space before %"],
	[/(?:\d|\{\w+\}) Plays?(?![\p{L}-])/u, "a space between a number and Play(s)"],
];
// "{num(n)} {t("plays")}": the words around the number belong in the text, so German can order them.
const GLUED = /\}\s*(?:\{" "\}\s*)?\$?\{\s*t\(\s*"(?:plays|days)"\s*\)/g;
// t("plays") or t("times this year"): a text that begins with what is counted belongs under a number, wherever
// that number stands, and needs the form for one as well.
const COUNTED = /\bt\(\s*"((?:plays|times|days|weeks|months|years|hours|songs|skips)\b[^"]*)"\s*[,)]/g;
// Written before this rule and still without a form for one. Nothing new goes here.
const COUNTED_BEFORE = new Set([
	"times this year.",
	"times that year.",
	"times the app quit during a play or a pause",
	"plays, reported once you were back online",
	"plays, logged anyway",
]);

const used = new Map();
const dynamic = [];
const glued = [];
const counted = [];
for (const file of files(ROOT)) {
	const src = stripComments(readFileSync(file, "utf8"));
	if (!/from "[./]*(?:shared\/)?i18n(?:\/i18n)?"|from "\.\/i18n"/.test(src) && !file.endsWith("i18n.ts")) continue;
	const rel = file.slice(ROOT.length);
	for (const m of src.matchAll(T_CALL)) used.set(unquote(m[1]), rel);
	for (const m of src.matchAll(COUNTED))
		if (!COUNTED_BEFORE.has(m[1])) counted.push(`${rel}:${src.slice(0, m.index).split("\n").length}: ${JSON.stringify(m[1])}`);
	for (const m of src.matchAll(GLUED)) glued.push(`${rel}:${src.slice(0, m.index).split("\n").length}`);
	if (!file.endsWith("i18n.ts"))
		for (const m of src.matchAll(T_OTHER)) {
			const line = src.slice(0, m.index).split("\n").length;
			dynamic.push(`${rel}:${line}`);
		}
	for (const m of src.matchAll(TN_CALL)) {
		used.set(unquote(m[1]), rel);
		used.set(unquote(m[2]), rel);
	}
	// Every call must have been read as a plain text: count them.
	const line = (i) => src.slice(0, i).split("\n").length;
	const tAll = [...src.matchAll(T_ANY)].map((m) => m.index);
	const tOk = new Set([...src.matchAll(T_CALL)].map((m) => m.index));
	for (const i of tAll) if (!tOk.has(i)) dynamic.push(`${rel}:${line(i)}`);
	if (!file.endsWith("i18n.ts")) {
		const tnOk = new Set([...src.matchAll(TN_CALL)].map((m) => m.index));
		for (const m of src.matchAll(TN_ANY)) if (!tnOk.has(m.index)) dynamic.push(`${rel}:${line(m.index)}`);
	}
}

const deSrc = readFileSync(DE_FILE, "utf8");
const keys = new Set();
const badPlaceholders = [];
const wording = [];
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
for (const m of deSrc.matchAll(new RegExp(String.raw`^\t(?:${STR}|([A-Za-z_$][\w$]*)):\s*${STR},?$`, "gm"))) {
	const key = m[1] !== undefined ? unquote(m[1]) : m[2];
	keys.add(key);
	const german = unquote(m[3]);
	if (holes(key) !== holes(german)) badPlaceholders.push(key);
	for (const [bad, good] of WORDS) if (bad.test(german)) wording.push(`say "${good}": ${JSON.stringify(german)}`);
	for (const [bad, what] of LOOSE) if (bad.test(german)) wording.push(`${what}, use \\u00a0: ${JSON.stringify(german)}`);
}

const missing = [...used].filter(([k]) => !keys.has(k));
const unused = [...keys].filter((k) => !used.has(k));
for (const [k, f] of missing) console.error(`missing German text (${f}): ${JSON.stringify(k)}`);
for (const k of unused) console.error(`unused German text: ${JSON.stringify(k)}`);
for (const k of badPlaceholders) console.error(`German text has other {placeholders} than: ${JSON.stringify(k)}`);
for (const at of dynamic) console.error(`t() needs a plain text, not an expression (${at})`);
for (const w of wording) console.error(`German text: ${w}`);
for (const at of glued) console.error(`a number beside t("plays") or t("days"), use tn() with {n} (${at})`);
for (const at of counted) console.error(`"1 plays": a counted word needs a form for one, use tn() (${at})`);
console.log(`${used.size} texts, ${missing.length} missing, ${unused.length} unused, ${dynamic.length} not plain, ${badPlaceholders.length} placeholder mismatches, ${wording.length + glued.length + counted.length} wording, ${keys.size} German entries`);
if (missing.length || unused.length || dynamic.length || badPlaceholders.length || wording.length || glued.length || counted.length) process.exit(1);
