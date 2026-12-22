// Core tests: bundles test/*.test.ts the way build.mjs builds the web app (__WEB__ = true) and runs
// them with node:test in several time zones and both languages. Run: pnpm test
// One combination only: TEST_TZ=UTC TEST_LANG=de pnpm test
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const here = join(root, "test");
// Inside node_modules: ignored by Git, and imports of packages still resolve from there.
const out = join(root, "node_modules/.cache/soundtrail-tests");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const tests = readdirSync(here).filter((f) => f.endsWith(".test.ts"));
await esbuild.build({
	entryPoints: [join(here, "env.ts"), ...tests.map((f) => join(here, f))],
	inject: [join(here, "german.ts")],
	bundle: true,
	platform: "node",
	format: "esm",
	outdir: out,
	outExtension: { ".js": ".mjs" },
	sourcemap: "inline",
	external: ["fake-indexeddb"],
	define: { __WEB__: "true", __VERSION__: JSON.stringify(version) },
	logLevel: "error",
});

const zones = process.env.TEST_TZ
	? [process.env.TEST_TZ]
	: ["Europe/Berlin", "America/New_York", "UTC", "Asia/Kolkata"];
const langs = process.env.TEST_LANG ? [process.env.TEST_LANG] : ["en", "de"];

const run = (TZ, TEST_LANG) =>
	new Promise((resolve) => {
		const args = ["--enable-source-maps", "--test", "--test-reporter=spec", "--import", join(out, "env.mjs")];
		const child = spawn(process.execPath, [...args, ...tests.map((f) => join(out, f.replace(/\.ts$/, ".mjs")))], {
			env: { ...process.env, TZ, TEST_LANG },
		});
		let text = "";
		child.stdout.on("data", (d) => {
			text += d;
		});
		child.stderr.on("data", (d) => {
			text += d;
		});
		child.on("close", (code) => {
			const count = (word) => Number(text.match(new RegExp(`${word} (\\d+)`))?.[1] ?? 0);
			// No tests found must not look like success.
			const ok = code === 0 && count("pass") > 0;
			console.log(`${ok ? "ok  " : "FAIL"} ${TZ}, ${TEST_LANG}: ${count("pass")} passed, ${count("fail")} failed`);
			if (!ok) console.log(text);
			resolve(ok);
		});
	});

let ok = true;
for (const zone of zones) {
	const results = await Promise.all(langs.map((lang) => run(zone, lang)));
	ok &&= results.every(Boolean);
}
process.exit(ok ? 0 : 1);
