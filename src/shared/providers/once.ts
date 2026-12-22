/**
 * Widgets ask for the same thing at the same time (hours and weekdays share
 * the daily activity, the summary and the lists share a chart); one request
 * serves all of them, and whoever asks again within a minute.
 */
const shared = new Map<string, { answer: Promise<unknown>; until: number }>();
const SHARE_MS = 60_000;

/** "Check again" means now: the next question goes out, however fresh the last answer is. */
export const forgetAnswers = (): void => shared.clear();

export function once<T>(key: string, make: () => Promise<T>, signal?: AbortSignal): Promise<T> {
	const hit = shared.get(key);
	let p = hit && Date.now() < hit.until ? (hit.answer as Promise<T>) : undefined;
	if (!p) {
		for (const [k, e] of shared) if (Date.now() >= e.until) shared.delete(k);
		// Not tied to one caller's signal, since others may be waiting on it too.
		p = make();
		const entry = { answer: p, until: Number.POSITIVE_INFINITY };
		shared.set(key, entry);
		p.then(
			() => {
				entry.until = Date.now() + SHARE_MS;
			},
			() => {
				entry.until = 0;
			},
		);
	}
	if (!signal) return p;
	const q = p;
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(signal.reason);
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
		q.then(resolve, reject);
	});
}
