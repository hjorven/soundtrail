/**
 * What goes along with a bug report. It is copied, never sent: only the person reporting pastes it. So it
 * holds what helps to find the fault and nothing about them or what they listen to. In English, like the
 * issues it is for.
 */
import { scrubText } from "../../shared/errors/scrub";

/** A fault since the page was opened. */
export interface Fault {
	at: number;
	/** How often in a row. */
	times: number;
	text: string;
}

const MOST_FAULTS = 5;

/** Names stand in addresses: of a song in the app's own, of a user in a service's. */
export function withoutNames(text: string, secrets: string[]): string {
	const clean = text.replace(/#\/([a-z]*)\?[^\s"')]*/gi, "#/$1").replace(/\/user\/[^/\s"')?]+/g, "/user/[redacted]");
	return scrubText(clean, secrets);
}

/** An error in one line, with the first two places it came from. */
export function faultText(err: unknown, secrets: string[]): string {
	const e = err as { name?: string; message?: string; kind?: string; status?: number; stack?: string } | undefined;
	const what = [e?.name ?? "Error", e?.kind, e?.status].filter(Boolean).join(" ");
	const from = (e?.stack ?? "")
		.split("\n")
		.map((l) => /([\w.-]+\.js:\d+:\d+)/.exec(l)?.[1])
		.filter(Boolean)
		.slice(0, 2);
	const message = String(e?.message ?? err)
		.replace(/\s+/g, " ")
		.slice(0, 300);
	return withoutNames(`${what}: ${message}${from.length ? ` (${from.join(", ")})` : ""}`, secrets);
}

/** Adds a fault to the last few; the same one again only counts up. */
export function addFault(faults: Fault[], text: string, at: number): Fault[] {
	const last = faults.at(-1);
	if (last?.text === text) return [...faults.slice(0, -1), { at, text, times: last.times + 1 }];
	return [...faults, { at, text, times: 1 }].slice(-MOST_FAULTS);
}

export interface Facts {
	version: string;
	page: string;
	period: string;
	source: string;
	language: string;
	browser: string;
	window: string;
	motion: string;
	online: boolean;
	faults: Fault[];
}

export function reportText(f: Facts): string {
	const time = (at: number) => new Date(at).toISOString().slice(11, 19);
	return [
		`Soundtrail ${f.version}`,
		`Page: ${f.page || "home"} (${f.period})`,
		`Source: ${f.source}`,
		`Language: ${f.language}`,
		`Browser: ${f.browser}`,
		`Window: ${f.window}, animations ${f.motion}, ${f.online ? "online" : "offline"}`,
		f.faults.length ? "Errors since the page was opened (UTC):" : "Errors since the page was opened: none",
		...f.faults.map((x) => `- ${time(x.at)} ${x.text}${x.times > 1 ? ` (${x.times} times)` : ""}`),
	].join("\n");
}
