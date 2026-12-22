/** What this browser holds of the Spotify export: how much, from when to when, and how safe it is there. */
import { useCallback, useEffect, useRef, useState } from "react";
import { LOCALE, t, tn } from "../../../shared/i18n/i18n";
import { storedSpan } from "../../../shared/providers/local/stored-span";
import { type TrailInBackup, trailEntries } from "../../../shared/storage/data-trail";
import { keepStorage, type StorageState, storageState } from "../../../shared/storage/persist";
import { lastWriteAt } from "../../../shared/storage/play-events";
import { num } from "../components/format";
import { Icon } from "../components/icons";
import { DATA_CHANGED } from "../data";
import { useMotion } from "../fx/motion";

const month = (at: number) => new Date(at).toLocaleDateString(LOCALE, { month: "long", year: "numeric" });
const day = (at: number) => new Date(at).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });

function spanText({ first, last }: { first: number; last: number }): string {
	const [from, to] = [month(first), month(last)];
	return from === to ? from : t("{from} to {to}", { from, to });
}

/** Runs `read` now and after every import and delete. Undefined until the first answer. */
function useLive<T>(read: () => Promise<T>): [T | undefined, () => void] {
	const [value, setValue] = useState<T>();
	const [tick, setTick] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tick reads again
	useEffect(() => {
		let live = true;
		read().then(
			(v) => live && setValue(v),
			() => {},
		);
		return () => {
			live = false;
		};
	}, [tick, read]);
	const again = useCallback(() => setTick((n) => n + 1), []);
	useEffect(() => {
		window.addEventListener(DATA_CHANGED, again);
		return () => window.removeEventListener(DATA_CHANGED, again);
	}, [again]);
	return [value, again];
}

/** On the Sources card: where to look after the export, with what is known about it. */
export function ManageExport() {
	const [span] = useLive(storedSpan);
	if (!span) return null;
	const imported = lastWriteAt();
	return (
		<p className="muted small source-manage">
			<span>
				{spanText(span)}.{imported > 0 && ` ${t("Last import: {date}.", { date: day(imported) })}`}
			</span>
			<a className="text-link" href="#/settings?show=data">
				{t("Back up or delete")}
				<Icon name="chevron" size={16} />
			</a>
		</p>
	);
}

export interface Stored {
	/** "March 2025 to December 2026", or null without entries. */
	span: string | null;
	trail: TrailInBackup;
	storage: StorageState;
}

async function readStored(): Promise<Stored> {
	const [span, { trail }, storage] = await Promise.all([storedSpan(), trailEntries(), storageState()]);
	return { span: span && spanText(span), trail, storage };
}
export const useStored = () => useLive(readStored);

function size(bytes: number): string {
	const mb = bytes / 1e6;
	return `${mb.toLocaleString(LOCALE, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}

/** Period, last import, room taken, and whether the browser may clear it on its own. */
export function StoredFacts({
	plays,
	skips,
	stored,
	again,
}: {
	plays: number;
	skips: number;
	stored: Stored;
	again: () => void;
}) {
	const [refused, setRefused] = useState(false);
	const { span, storage } = stored;
	if (!span) return null;
	const imported = lastWriteAt();
	const amount =
		plays > 0 ? tn(plays, "{n} play", "{n} plays", num(plays)) : tn(skips, "{n} skip", "{n} skips", num(skips));
	return (
		<dl className="stored">
			<div>
				<dt>{t("Stored")}</dt>
				<dd>
					{amount}, {span}
				</dd>
			</div>
			{imported > 0 && (
				<div>
					<dt>{t("Last import")}</dt>
					<dd>{day(imported)}</dd>
				</div>
			)}
			{storage.bytes !== null && (
				<div>
					<dt>{t("Storage used")}</dt>
					<dd>{t("About {size}, the app included", { size: size(storage.bytes) })}</dd>
				</div>
			)}
			{storage.kept !== null && (
				<div>
					<dt>{t("Protection")}</dt>
					<dd>
						{storage.kept
							? t("On. The browser doesn't clear this on its own.")
							: t("Off. The browser may clear this when space runs low or after a long break. Keep a backup.")}
						{!storage.kept && (
							<button
								type="button"
								className="link stored-protect"
								onClick={async () => {
									setRefused(!(await keepStorage()));
									again();
								}}
							>
								{t("Ask the browser to protect it")}
							</button>
						)}
						<span className={refused && !storage.kept ? "block" : "sr-only"} role="status">
							{refused && !storage.kept && t("The browser said no for now. It often agrees once you visit more.")}
						</span>
					</dd>
				</div>
			)}
		</dl>
	);
}

/** How long the trail takes to run back. */
const BACK_MS = 900;
const DOTS = 14;

/**
 * The other end of `ImportCount`: the number runs down to 0 while the trail's dots go out from right
 * to left. Once, and without motion it shows the end right away. The status line says it in words.
 */
export function DeleteDone({ n }: { n: number }) {
	const motion = useMotion();
	const [left, setLeft] = useState(motion ? n : 0);
	const box = useRef<HTMLDivElement>(null);
	// It stands below the button that was pressed, on a phone often off screen.
	// In braces: newer browsers return a promise here, and React would take it for the cleanup.
	useEffect(() => {
		box.current?.nextElementSibling?.scrollIntoView({ block: "nearest" });
	}, []);
	useEffect(() => {
		if (!motion) return setLeft(0);
		let raf = 0;
		let from = 0;
		const step = (now: number) => {
			from ||= now;
			const part = Math.min(1, (now - from) / BACK_MS);
			setLeft(Math.round(n * (1 - part) ** 2));
			if (part < 1) raf = requestAnimationFrame(step);
		};
		raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(raf);
	}, [motion, n]);
	return (
		<div ref={box} className="delete-done" aria-hidden="true">
			<p className="source-found">
				<strong>{num(left)}</strong> <span>{tn(left, "play", "plays")}</span>
			</p>
			<svg viewBox={`0 0 ${DOTS * 20} 20`} role="presentation">
				{Array.from({ length: DOTS }, (_, i) => (
					<circle key={i} cx={10 + i * 20} cy={10} r={3.5} style={{ "--i": DOTS - 1 - i } as React.CSSProperties} />
				))}
			</svg>
		</div>
	);
}
