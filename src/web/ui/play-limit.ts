import { useEffect, useState } from "react";
import { playThreshold } from "../../shared/io/import";
import { type PlayLimits, splitAt } from "../../shared/io/play-limits";
import { knownLimits, storedLimits } from "../../shared/providers/local/stored-limits";
import { DATA_CHANGED } from "./data";

/** The threshold for a sentence, "30"; null when these plays and skips weren't told apart by it. */
export function limitText(limits: PlayLimits | null): string | null {
	const ms = playThreshold();
	return limits && ms > 0 && splitAt(limits, ms) ? String(Math.round(ms / 1000)) : null;
}

/** The same for the imported history; null until it is read. `on`: nothing is read before it is needed. */
export function usePlayLimit(on: boolean): string | null {
	const [limits, setLimits] = useState(knownLimits);
	useEffect(() => {
		if (!on) return;
		let gone = false;
		const read = () => {
			// What was true of the rows before may not be true of the new ones.
			setLimits(knownLimits());
			storedLimits().then(
				(l) => !gone && setLimits(l),
				() => {},
			);
		};
		read();
		window.addEventListener(DATA_CHANGED, read);
		return () => {
			gone = true;
			window.removeEventListener(DATA_CHANGED, read);
		};
	}, [on]);
	return on ? limitText(limits) : null;
}
