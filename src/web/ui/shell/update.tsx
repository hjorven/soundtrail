/**
 * Updates without any effort: once the service worker (public/sw.js) has stored a new release,
 * the next page change loads it. Never in the middle of an import: then a line says so.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { LANG, t } from "../../../shared/i18n/i18n";
import { onHoldChange, updateHeld } from "./hold-update";

/** An open tab asks the server for a new release at most this often. */
const ASK_EVERY_MS = 5 * 60_000;

let ready = false;
let askedAt = 0;

/** Does this tab still run files that the new release no longer has? */
function outdated(files: string[]): boolean {
	const now = new Set(files.map((f) => new URL(f, document.baseURI).href));
	const mine = [
		...[...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((el) => el.src),
		...[...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].map((el) => el.href),
	];
	return mine.some((url) => !now.has(url));
}

/** Installs the service worker, which also makes the app open offline, and listens for new releases. */
export function watchForUpdates(): void {
	const sw = navigator.serviceWorker;
	sw.addEventListener("message", (e) => {
		if (Array.isArray(e.data?.release)) ready = outdated(e.data.release);
	});
	sw.startMessages();
	const ask = () => {
		if (ready || Date.now() - askedAt < ASK_EVERY_MS) return;
		askedAt = Date.now();
		sw.getRegistration().then(
			(reg) => reg?.update().catch(() => {}),
			() => {},
		);
	};
	const install = () => {
		askedAt = Date.now();
		sw.register("sw.js").catch(() => {});
		// Its file was loaded before there was a worker to store it.
		sw.ready.then(
			(reg) => reg.active?.postMessage({ language: LANG }),
			() => {},
		);
	};
	// This file comes with import(), so the page has often finished loading before it runs.
	if (document.readyState === "complete") install();
	else window.addEventListener("load", install);
	window.addEventListener("hashchange", ask);
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") ask();
	});
	setInterval(ask, 60 * 60_000);
}

const pageOf = (url: string) => new URL(url).hash.split("?")[0];

/** Loads a stored release at the next page change. Shows a line only when something held it back. */
export function UpdateNotice() {
	const held = useSyncExternalStore(onHoldChange, updateHeld);
	const [waiting, setWaiting] = useState(false);
	useEffect(() => {
		const on = (e: HashChangeEvent) => {
			if (!ready || pageOf(e.oldURL) === pageOf(e.newURL)) return;
			if (updateHeld()) setWaiting(true);
			else location.reload();
		};
		window.addEventListener("hashchange", on);
		return () => window.removeEventListener("hashchange", on);
	}, []);
	return (
		<div className="update-notice" role="status">
			{waiting && (
				<p>
					{held ? t("New version ready. It loads after the import.") : t("New version ready.")}
					{!held && (
						<button type="button" className="btn" onClick={() => location.reload()}>
							{t("Reload")}
						</button>
					)}
				</p>
			)}
		</div>
	);
}
