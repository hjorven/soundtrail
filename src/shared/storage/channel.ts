/**
 * A line between the open tabs of this browser. Null where there is none: old browsers, and Firefox
 * with cookies blocked, which throws when one is opened. Everything has to work without it.
 */
export function openChannel(name: string): BroadcastChannel | null {
	try {
		const channel = new BroadcastChannel(name);
		// Node's channels keep a test run alive.
		(channel as { unref?: () => void }).unref?.();
		return channel;
	} catch {
		return null;
	}
}
