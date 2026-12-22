/** Serves dist-web the way Cloudflare does, with the headers from _headers, and can break or change release. */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../../dist-web", import.meta.url));
const TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
	".png": "image/png",
	".woff2": "font/woff2",
	".webmanifest": "application/manifest+json",
};

/** The blocks of _headers that fit a path: exact, or a prefix before "*". */
function headersFor(text: string, path: string): Record<string, string> {
	const out: Record<string, string> = {};
	let on = false;
	for (const line of text.split("\n")) {
		if (line.startsWith("/")) {
			const rule = line.trim();
			on = rule.endsWith("*") ? path.startsWith(rule.slice(0, -1)) : rule === path;
			continue;
		}
		const pair = on && /^\s+([A-Za-z-]+):\s*(.*)$/.exec(line);
		if (pair) out[pair[1]] = pair[2];
	}
	return out;
}

/** "hang" never answers, "error" answers 503. */
type Mode = "ok" | "hang" | "error";

export interface Site {
	url: string;
	mode: Mode;
	/** From now on the server has another release: the same app with other file names. */
	deploy: () => void;
	stop: () => Promise<void>;
}

/** The name of the script the second release starts with. */
export const NEXT_RELEASE = /app-NEXT[^/]*\.js$/;

/** A copy of the build in which the start script has a new name, as after any change to the code. */
function nextRelease(): string {
	const dir = mkdtempSync(join(tmpdir(), "soundtrail-next-"));
	cpSync(DIST, dir, { recursive: true });
	const old = readdirSync(join(dir, "assets")).find((f) => /^app-.*\.js$/.test(f));
	if (!old) throw new Error("dist-web/assets has no app-*.js");
	const name = old.replace("app-", "app-NEXT");
	renameSync(join(dir, "assets", old), join(dir, "assets", name));
	for (const f of ["index.html", "sw.js"]) {
		const text = readFileSync(join(dir, f), "utf8").replaceAll(old, name);
		writeFileSync(join(dir, f), text.replace(/"soundtrail-[0-9a-f]{12}"/, '"soundtrail-00000000beef"'));
	}
	return dir;
}

export async function serve(): Promise<Site> {
	if (!existsSync(join(DIST, "index.html"))) throw new Error("No dist-web/. Run pnpm build:web first.");
	let dir = DIST;
	const server = createServer((req, res) => {
		const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
		if (site.mode === "hang") return;
		if (site.mode === "error") {
			res.writeHead(503, { "content-type": "text/html" }).end("<h1>503</h1>");
			return;
		}
		const file = normalize(join(dir, path === "/" ? "index.html" : path));
		const headers = headersFor(readFileSync(join(dir, "_headers"), "utf8"), path);
		if (!file.startsWith(dir + sep) || !extname(file) || !existsSync(file)) {
			res.writeHead(404, headers).end();
			return;
		}
		res.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
		res.end(readFileSync(file));
	});
	const site: Site = {
		url: "",
		mode: "ok",
		deploy: () => {
			dir = nextRelease();
		},
		stop: async () => {
			// Closing twice is fine: a test may already have taken the server away.
			await new Promise((done) => {
				server.close(done);
				server.closeAllConnections();
			});
			if (dir !== DIST) rmSync(dir, { recursive: true, force: true });
		},
	};
	await new Promise<void>((done) => server.listen(0, "localhost", done));
	site.url = `http://localhost:${(server.address() as AddressInfo).port}/`;
	return site;
}
