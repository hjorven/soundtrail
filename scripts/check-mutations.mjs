// Checks the core tests themselves: breaks one rule of the app at a time, only in the bundle and
// never in the files, and expects a test to fail. Run: node scripts/check-mutations.mjs
// Only some rules: node scripts/check-mutations.mjs import zip
//
// Not part of the CI, it takes a few minutes. Run it after a round of changes, and add a line for
// each new rule that has to hold. "not found" means the code has changed: adapt the line.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);

/** File, the code that stands there once, and what it is replaced with. */
const PROVIDERS = "src/shared/providers";
const IO = "src/shared/io";
const UI = "src/web/ui";
const RULES = [
	[`${PROVIDERS}/periods.ts`, "start = addDays(today, -27)", "start = addDays(today, -28)"],
	[`${PROVIDERS}/periods.ts`, '"this-year": (d) => monthsBack(d, 12)', '"this-year": (d) => addDays(d, -365)'],
	[`${PROVIDERS}/periods.ts`, "Math.min(d.getDate(), last)", "d.getDate()"],
	[`${PROVIDERS}/periods.ts`, "? (dow + 6) % 7 : dow", "? dow : dow"],
	[`${PROVIDERS}/periods.ts`, "addDays(days.last, 1).getTime(), end", "days.last.getTime(), end"],
	[`${PROVIDERS}/periods.ts`, "const PATTERN_DAYS = 14", "const PATTERN_DAYS = 15"],
	[`${PROVIDERS}/periods.ts`, "start: addDays(new Date(w.end - 1), -27)", "start: addDays(new Date(), -27)"],
	[`${PROVIDERS}/periods.ts`, "if (!isShort(w)) return { win: w, widened: false };", ""],

	[`${PROVIDERS}/local/aggregate.ts`, "(d.getDay() + 6) % 7", "d.getDay()"],
	[`${PROVIDERS}/local/aggregate.ts`, "if (e.incognito && leaveOutPrivate) continue;", ""],
	[`${PROVIDERS}/local/aggregate.ts`, "agg.durationMs += ms;", "agg.durationMs += ms + 1000;"],
	[
		`${PROVIDERS}/local/aggregate.ts`,
		"b[primary] - a[primary] || b[secondary] - a[secondary]",
		"b[primary] - a[primary]",
	],
	[`${PROVIDERS}/local/aggregate.ts`, "real.count += old.count;", ""],
	[`${PROVIDERS}/local/aggregate.ts`, "if (!days.has(dateKey(cursor.getTime())))", "if (false)"],
	[`${PROVIDERS}/local/habits.ts`, "read.aggregate(w.start, w.end)", "read.aggregate(fourWeeksTo(w).start, w.end)"],
	[`${PROVIDERS}/local/habits.ts`, "agg.plays >= STYLE_PLAYS", "true"],
	[`${PROVIDERS}/local/habits.ts`, "agg.artists.size >= artists.length * 4", "true"],
	[`${PROVIDERS}/local/coverage.ts`, "firstPlayAt <= prev.start + slack ? prev : undefined", "prev"],
	[`${PROVIDERS}/local/stored-span.ts`, "counted([row]).length > 0", "true"],
	[`${PROVIDERS}/local/memories.ts`, "d.count > a.count ? d : a", "a"],
	[`${PROVIDERS}/local/memories.ts`, "else if (lastOfFebruary && hasLeapDay(year))", "else if (false)"],
	[`${PROVIDERS}/local/genre-detail.ts`, "if (!isPlay(e) || (leavesOut && e.incognito)) continue;", "if (!isPlay(e)) continue;"],
	[`${PROVIDERS}/local/genre-detail.ts`, "(key === a.nameKey && all.uris.get(key)) || a.uri", "a.uri"],
	[`${PROVIDERS}/merge-same.ts`, "into.row.count = add(into.row.count, row.count);", ""],
	[`${PROVIDERS}/merge-same.ts`, ".sort((x, y) => by(y) - by(x))", ""],
	[`${PROVIDERS}/play-log.ts`, "const LATE_S = 3600", "const LATE_S = 0"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "{ ...rough, approx: true }", "rough"],

	[`${IO}/import.ts`, "const SAME_PLAY_MS = 90_000", "const SAME_PLAY_MS = 30_000"],
	[`${IO}/import.ts`, "< SAME_PLAY_MS &&", "<= SAME_PLAY_MS &&"],
	[`${IO}/import.ts`, "SAME_PLAY_MS && isSamePlay(s, row)", "SAME_PLAY_MS"],
	[`${IO}/import.ts`, "> ROUNDING_MS", "> 0"],
	[`${IO}/import.ts`, 'if (IS_WEB) ASK_FIRST.add("thresholdMs");', ""],
	[`${IO}/import.ts`, "for (const k of [b - 1, b, b + 1])", "for (const k of [b])"],
	[`${IO}/import.ts`, "for (const k of [b - 1, b, b + 1])", "for (const k of [b - 1, b])"],
	[`${IO}/import.ts`, "for (const k of [b - 1, b, b + 1])", "for (const k of [b, b + 1])"],
	[`${IO}/import.ts`, "if (!seen.has(exactKey(r))) remember", "remember"],
	[`${IO}/import.ts`, "if (file.size > MAX_FILE_BYTES)", "if (false)"],
	[`${IO}/import.ts`, "if (ASK_FIRST.has(name) || isChosen(name))", "if (isChosen(name))"],
	[`${IO}/import.ts`, 'if (name === "activeProvider") continue;', ""],
	[`${IO}/import.ts`, "if (err instanceof ImportLimitError) trailComplete = false;", ""],
	[`${IO}/zip.ts`, "if (count > ZIP_LIMITS.maxListed)", "if (false)"],
	[`${IO}/formats.ts`, "if (history.length > ZIP_LIMITS.maxEntries)", "if (false)"],
	[`${IO}/zip.ts`, "if (raw.byteLength > ZIP_LIMITS.maxEntryBytes)", "if (false)"],
	[`${IO}/zip.ts`, "budget.left < 0 || budget.entryLeft < 0", "budget.left < 0"],
	[`${IO}/trail-backup.ts`, "CODE}${text(a.id, 64) || i}", "CODE}${i}"],
	[`${UI}/device-lanes-core.ts`, "piece[1] === month - 1", "true"],
	["src/shared/storage/fast-history.ts", "saved.stamp === stamp &&", ""],
	["src/shared/storage/fast-history.ts", "&& l.length === rows", ""],
	["src/shared/storage/fast-history.ts", "t >= c.start[i - 1]", "true"],

	[`${PROVIDERS}/lastfm/client.ts`, "const MAX_RUNNING = 4", "const MAX_RUNNING = 40"],
	[`${PROVIDERS}/listenbrainz/client.ts`, "const MAX_RUNNING = 4", "const MAX_RUNNING = 40"],
	["src/shared/net/http.ts", "const OPEN_MS = 60_000", "const OPEN_MS = 1"],
	["src/shared/enrichment/art.ts", "const MB_GAP_MS = 1100", "const MB_GAP_MS = 100"],

	[`${UI}/compare-core.ts`, "Math.min(x.share, y.share)", "Math.max(x.share, y.share)"],
	[`${UI}/compare-core.ts`, "return plain || name.trim().toLowerCase();", "return plain;"],
	[`${UI}/compare-core.ts`, "text.length > 20_000", "false"],
	[`${UI}/compare-core.ts`, "const byRank = !!(mine.ranks || theirs.ranks)", "const byRank = !!mine.ranks"],
	[`${UI}/winner.ts`, "values.lastIndexOf(max) === at ? at : -1", "at"],
	[`${UI}/winner.ts`, "!hourly.partial && !hourly.approx", "!hourly.approx"],
	[`${UI}/winner.ts`, "!hourly.partial && !hourly.approx", "!hourly.partial"],
	[`${UI}/winner.ts`, "Math.min(99, p)", "p"],
	[`${UI}/share/amount.ts`, 'if (rank === "minutes" && x.durationMs !== undefined) return duration(x.durationMs);', ""],
	[`${UI}/share/amount.ts`, "tracks.every((x) => x.durationMs !== undefined)", "true"],
	[`${UI}/data.ts`, "ROLLING.has(w.id) || start === w.start", "true"],
	[`${UI}/day-total.ts`, "if (!b || b.partial)", "if (!b)"],
	[`${UI}/times-core.ts`, "c / Math.max(1, days[i])", "c"],
	[`${UI}/times-core.ts`, "mint === weeks.length && win.start < weeks[0].start", "mint === weeks.length"],
	[`${UI}/artist-core.ts`, "hours[at] >= HABIT_IN_HOUR && ", ""],
	[`${UI}/artist-core.ts`, "Math.min(start.place, ...middle.map((m) => m.place))", "start.place"],
	[`${UI}/fx/orbit-math.ts`, "max === min ? 0.5", "max === min ? i / weights.length"],
	[`${UI}/year-core.ts`, "d.unknown || d.date >= firstDay", "true"],
	[`${UI}/year-core.ts`, "days.filter((d) => d.count === most)", "days.filter((d) => d.count === most).slice(0, 1)"],
	[`${UI}/year-style.ts`, "if (style?.perSong === undefined) return null;", "if (!style) return null;"],
	[
		`${UI}/year-core.ts`,
		"now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()",
		"now.getFullYear()",
	],
];

const wanted = process.argv.slice(2);
const rules = RULES.map(([file, code, wrong], id) => ({ id, file, code, wrong })).filter(
	(r) => wanted.length === 0 || wanted.some((w) => r.file.includes(w)),
);
if (rules.length === 0) throw new Error(`No rule is about ${wanted.join(" or ")}.`);
const tests = readdirSync("test").filter((f) => f.endsWith(".test.ts"));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));

/** The tests as test/run.mjs bundles them, with one rule broken. */
async function bundle(rule, outdir) {
	await esbuild.build({
		entryPoints: ["test/env.ts", ...tests.map((f) => `test/${f}`)],
		inject: ["test/german.ts"],
		bundle: true,
		platform: "node",
		format: "esm",
		outdir,
		outExtension: { ".js": ".mjs" },
		external: ["fake-indexeddb"],
		define: { __WEB__: "true", __VERSION__: JSON.stringify(version) },
		logLevel: "error",
		plugins: [
			{
				name: "break-one-rule",
				setup(build) {
					build.onLoad({ filter: /\.tsx?$/ }, ({ path }) => {
						if (!rule || relative(root, path).split(sep).join("/") !== rule.file) return undefined;
						const contents = readFileSync(path, "utf8").replace(rule.code, () => rule.wrong);
						return { contents, loader: path.endsWith("x") ? "tsx" : "ts" };
					});
				},
			},
		],
	});
}

/** The first test that fails, or null when all pass. */
async function firstFailure(rule) {
	const out = join(root, "node_modules/.cache/soundtrail-mutations", String(rule?.id ?? "none"));
	try {
		await bundle(rule, out);
		return await new Promise((resolve) => {
			const args = ["--test", "--test-concurrency=1", "--test-reporter=tap", "--import", join(out, "env.mjs")];
			const child = spawn(process.execPath, [...args, ...tests.map((f) => join(out, f.replace(/\.ts$/, ".mjs")))], {
				env: { ...process.env, TZ: "Europe/Berlin", TEST_LANG: "en" },
				stdio: ["ignore", "pipe", "ignore"],
			});
			let text = "";
			child.stdout.on("data", (d) => {
				text += d;
				const name = /^\s*not ok \d+ - (.*)$/m.exec(text)?.[1];
				if (!name) return;
				child.kill();
				resolve(name);
			});
			child.on("close", (code) => resolve(code === 0 ? null : "the tests didn't run"));
		});
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
}

// A test that fails anyway would make every rule look covered.
const broken = await firstFailure(null);
if (broken) {
	console.log(`FAIL The tests don't pass as it is: ${broken}`);
	process.exit(1);
}

let bad = 0;
const queue = [...rules];
async function work() {
	for (let rule = queue.shift(); rule; rule = queue.shift()) {
		const name = `${rule.file.split("/").pop()}: ${rule.code.slice(0, 60)}`;
		const found = readFileSync(rule.file, "utf8").split(rule.code).length - 1;
		if (found !== 1) {
			bad++;
			console.log(`FAIL not found once but ${found} times  ${name}`);
			continue;
		}
		const failed = await firstFailure(rule);
		if (!failed) bad++;
		console.log(failed ? `ok   ${name}  <- ${failed}` : `FAIL no test notices  ${name}`);
	}
}
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, work));
console.log(bad ? `${bad} of ${rules.length} rules are not covered.` : `All ${rules.length} rules are covered.`);
process.exit(bad ? 1 : 0);
