/**
 * Whether the browser may throw the stored plays away by itself. By default it may: when space runs
 * low, and Safari also after seven days of use without a visit here. A protected page is left out of
 * that. Chrome and Safari decide on their own, Firefox asks the user.
 */

const manager = (): StorageManager | undefined => (typeof navigator === "undefined" ? undefined : navigator.storage);

/** Asks the browser to keep what is stored here. True when it is protected afterwards. */
export async function keepStorage(): Promise<boolean> {
	try {
		return (await manager()?.persisted()) || (await manager()?.persist()) || false;
	} catch {
		return false;
	}
}

export interface StorageState {
	/** Null where the browser doesn't say. */
	kept: boolean | null;
	/** Everything of this site in this browser, the app's own files included. */
	bytes: number | null;
}

export async function storageState(): Promise<StorageState> {
	const [kept, estimate] = await Promise.all([
		manager()
			?.persisted?.()
			.catch(() => null),
		manager()
			?.estimate?.()
			.catch(() => null),
	]);
	return { kept: kept ?? null, bytes: estimate?.usage ?? null };
}
