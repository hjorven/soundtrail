/**
 * A new release loads by itself at the next page change (shell/update.tsx). Work that a
 * reload would cut off holds it back: call holdUpdate() when it starts and the returned
 * function when it is over, also after a failure.
 */
import { useSyncExternalStore } from "react";
import { t } from "../../../shared/i18n/i18n";

let holds = 0;
const subs = new Set<() => void>();

export function holdUpdate(): () => void {
	holds++;
	for (const f of subs) f();
	let over = false;
	return () => {
		if (over) return;
		over = true;
		holds--;
		for (const f of subs) f();
	};
}

export const updateHeld = (): boolean => holds > 0;

export function onHoldChange(fn: () => void): () => void {
	subs.add(fn);
	return () => {
		subs.delete(fn);
	};
}

/** For the language, which needs a reload: true while that would cut something off, and what it then says. */
export const useUpdateHeld = (): boolean => useSyncExternalStore(onHoldChange, updateHeld);
export const languageHeld = () => t("You can change the language once the import or backup is done.");
