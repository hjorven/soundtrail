/**
 * Lets the page breathe during long work: clicks and animations run between the steps.
 * A message instead of a timer, because browsers slow timers down to one a second in a
 * hidden tab, and an import should finish there too.
 */
const STEP_MS = 12;

const nextTask = () =>
	new Promise<void>((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(0);
	});

/** Call it often: `if (pause.due()) await pause.now()`. It is only due when a step has run long enough. */
export function pacer() {
	let since = performance.now();
	return {
		due: () => performance.now() - since > STEP_MS,
		now: async () => {
			await nextTask();
			since = performance.now();
		},
	};
}
export type Pacer = ReturnType<typeof pacer>;
