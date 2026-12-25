/** "Copy details for the report", under every page: the facts of report-core.ts, shown as they are copied. */
import { useState } from "react";
import { health, onHealth } from "../../app/query/cache";
import { useApp } from "../../app/state";
import { storedSecrets } from "../../shared/errors/scrub";
import { LANG, t } from "../../shared/i18n/i18n";
import { readListenBrainzConfig } from "../../shared/providers/listenbrainz/client";
import { BRAND } from "../brand";
import { addFault, type Fault, faultText, reportText } from "./report-core";
import { currentRoute } from "./route";
import { NO_PERIOD } from "./shell/routes";

let faults: Fault[] = [];

/** The names and keys of the connected accounts. */
function secrets(): string[] {
	const name = readListenBrainzConfig()?.username;
	return name ? [...storedSecrets(), name, encodeURIComponent(name)] : storedSecrets();
}

const note = (err: unknown) => {
	faults = addFault(faults, faultText(err, secrets()), Date.now());
};

/** Keeps the last few errors in memory, from the start of the visit. Kept nowhere else, sent nowhere. */
export function watchFaults(): void {
	window.addEventListener("error", (e) => note(e.error ?? e.message));
	window.addEventListener("unhandledrejection", (e) => note(e.reason));
	const seen = new WeakSet<object>();
	onHealth(() => {
		for (const { error } of health(() => true).failed) {
			if (typeof error !== "object" || error === null || seen.has(error)) continue;
			seen.add(error);
			note(error);
		}
	});
}

export function ReportDetails() {
	const { providerId, periodId } = useApp();
	const [said, setSaid] = useState<{ ok: boolean; text: string }>();
	const copy = async () => {
		const { page } = currentRoute();
		const text = reportText({
			version: BRAND.version,
			page,
			period: NO_PERIOD.has(page) ? "no period" : periodId,
			source: providerId,
			language: LANG,
			browser: navigator.userAgent,
			window: `${innerWidth} x ${innerHeight} at ${devicePixelRatio}`,
			motion: document.documentElement.dataset.motion ?? "off",
			online: navigator.onLine,
			faults,
		});
		try {
			await navigator.clipboard.writeText(text);
			setSaid({ ok: true, text });
		} catch {
			setSaid({ ok: false, text });
		}
	};
	return (
		<>
			{" "}
			<button type="button" className="link" onClick={() => void copy()}>
				{t("Copy details for the report")}
			</button>
			<span role="status" className={said ? "report-said" : "sr-only"}>
				{said &&
					(said.ok
						? t("Copied. This is all that is in it:")
						: t("Copying isn't allowed here. Select this text and copy it by hand:"))}
			</span>
			{/* biome-ignore lint/a11y/noNoninteractiveTabindex: it can scroll, so the keyboard has to reach it */}
			{said && <pre tabIndex={0}>{said.text}</pre>}
		</>
	);
}
