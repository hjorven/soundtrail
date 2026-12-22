/** The browser globals the shared code reads, loaded before every test file. */
import "fake-indexeddb/auto";

const items = new Map<string, string>();
const storage = {
	getItem: (k: string) => items.get(k) ?? null,
	setItem: (k: string, v: string) => void items.set(k, String(v)),
	removeItem: (k: string) => void items.delete(k),
	key: (i: number) => [...items.keys()][i] ?? null,
	clear: () => items.clear(),
	get length() {
		return items.size;
	},
};
// Object.keys(localStorage) lists the stored keys, as in a browser.
const localStorage = new Proxy(storage, {
	ownKeys: () => [...items.keys()],
	getOwnPropertyDescriptor: (_, k) =>
		items.has(String(k)) ? { enumerable: true, configurable: true, value: items.get(String(k)) } : undefined,
});
const events = new EventTarget();
const globals: Record<string, unknown> = {
	localStorage,
	sessionStorage: localStorage,
	window: globalThis,
	document: { addEventListener() {}, visibilityState: "visible", documentElement: { dataset: {} } },
	addEventListener: events.addEventListener.bind(events),
	removeEventListener: events.removeEventListener.bind(events),
	dispatchEvent: events.dispatchEvent.bind(events),
};
for (const [name, value] of Object.entries(globals))
	Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

localStorage.setItem("listening-stats:v3:language", JSON.stringify(process.env.TEST_LANG ?? "en"));
