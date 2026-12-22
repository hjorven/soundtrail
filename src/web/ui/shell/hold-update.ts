/**
 * A new release loads by itself at the next page change (shell/update.tsx). Work that a
 * reload would cut off holds it back: call holdUpdate() when it starts and the returned
 * function when it is over, also after a failure.
 */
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
