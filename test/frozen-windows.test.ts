/**
 * No period up to now is worked out once and kept. After two minutes such a window stands still, takes
 * over the request it shares with other blocks, and holds back the numbers of the whole page. Windows
 * up to now come from src/web/ui/year-window.ts.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const UI = "src/web/ui";
/** Kept on purpose, with the reason. The text is what stands in the call. */
const FINE: [file: string, text: string, why: string][] = [
	["views/home-notices.tsx", 'periodWindow("last-month")', "a month that is over, made anew when the month changes"],
];
/** Still to be moved, each by the change that owns the file. */
const LATER = new Set(["compare.tsx", "year.tsx"]);

/** What stands between the brackets that open at `from`. */
function inside(code: string, from: number): string {
	let depth = 0;
	for (let i = from; i < code.length; i++) {
		if (code[i] === "(") depth++;
		if (code[i] === ")" && --depth === 0) return code.slice(from + 1, i);
	}
	return code.slice(from);
}

const KEPT = /\b(?:useMemo|useState|useRef|useCallback)\s*(?:<[^()]*>)?\(/g;
const WINDOW = /\b(?:periodWindow|yearWindow|sideWindow|monthWindow)\(/g;

/** Windows that are made inside something React keeps, without the time that moves on. */
export function frozen(code: string): string[] {
	const found: string[] = [];
	for (const kept of code.matchAll(KEPT)) {
		const body = inside(code, kept.index + kept[0].length - 1);
		// The list at the end says what makes it anew.
		const deps = /,\s*\[([^[\]]*)\]\s*,?\s*$/.exec(body)?.[1] ?? "";
		const moves = /\bnow\b/.test(deps);
		for (const w of body.matchAll(WINDOW)) {
			const args = inside(body, w.index + w[0].length - 1);
			if (!moves || !/\bnow\b/.test(args) || /Date\.now/.test(args)) found.push(`${w[0]}${args})`);
		}
	}
	return found;
}

test("the guard sees a window that stands still, and lets one that moves on pass", () => {
	assert.deepEqual(frozen('const all = useMemo(() => periodWindow("all-time"), []);'), ['periodWindow("all-time")']);
	assert.equal(frozen("useMemo(() => yearWindow(year), [year])").length, 1);
	assert.equal(frozen("useMemo<PeriodWindow>(() => yearWindow(year, Date.now()), [year, now])").length, 1);
	assert.equal(
		frozen('useMemo(\n\t() => [periodWindow("this-week", Date.now(), w()), periodWindow("all-time")],\n\t[],\n)')
			.length,
		2,
	);
	assert.equal(frozen('const [w] = useState(() => periodWindow("today"));').length, 1);
	assert.deepEqual(frozen("useMemo(() => sideWindow(id, now, weekStart), [id, weekStart, now])"), []);
	assert.deepEqual(frozen('const w = periodWindow("all-time", now);'), []);
});

test("no page keeps a window up to now", () => {
	const files = readdirSync(UI, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
	assert.ok(files.length > 50);
	const bad: string[] = [];
	const used = new Set<string>();
	for (const f of files) {
		const name = f.replaceAll("\\", "/");
		for (const call of frozen(readFileSync(join(UI, f), "utf8"))) {
			const fine = FINE.find(([file, text]) => file === name && text === call);
			if (fine) used.add(fine[1]);
			else if (!LATER.has(name)) bad.push(`${name}: ${call}`);
		}
	}
	assert.deepEqual(bad, []);
	// An exception nobody needs any more goes.
	assert.equal(used.size, FINE.length);
});
