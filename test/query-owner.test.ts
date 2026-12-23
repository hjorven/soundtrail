/** Who asks when several blocks share a query: always one that is still on screen, and only for its own key. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ensure, getEntry, health, invalidate, subscribe } from "../src/app/query/cache";
import { useQuery } from "../src/app/query/useQuery";

const until = async (ready: () => boolean) => {
	const end = Date.now() + 10_000;
	while (!ready()) {
		assert.ok(Date.now() < end, "still not there after 10 s");
		await new Promise((r) => setTimeout(r, 5));
	}
};
/** Nothing with this prefix is being asked for any more. */
const quiet = async (prefix: string) => {
	await new Promise((r) => setTimeout(r, 20));
	await until(() => !health((k) => k.startsWith(prefix)).pending);
};
const refresh = async (prefix: string) => {
	invalidate((k) => k.startsWith(prefix));
	await quiet(prefix);
};

// React looks for the focus before every change.
Object.assign(globalThis, { HTMLIFrameElement: class {} });

/** Blocks that draw nothing need no page, only something React can hang them on. */
function root() {
	const node = { nodeType: 1, nodeName: "DIV", tagName: "DIV", addEventListener() {}, ownerDocument: document };
	return createRoot(node as unknown as HTMLElement);
}

test("the younger of two blocks goes: the one that stays asks up to its own, current end", async () => {
	const key = "web:o1:today";
	const asks: string[] = [];
	const Block = ({ name, end }: { name: string; end: number }) => {
		useQuery(key, async () => asks.push(`${name} ${end}`), { persist: false });
		return null;
	};
	const page = root();
	const draw = (end: number, hint: boolean) =>
		flushSync(() =>
			page.render([
				createElement(Block, { key: "tiles", name: "tiles", end }),
				hint && createElement(Block, { key: "hint", name: "hint", end }),
			]),
		);
	draw(900, true);
	await quiet(key);
	asks.length = 0;
	await refresh(key);
	assert.deepEqual(asks, ["hint 900"]);
	// The first plays are there, the hint goes, and time goes on.
	draw(905, false);
	draw(980, false);
	await quiet(key);
	asks.length = 0;
	await refresh(key);
	assert.deepEqual(asks, ["tiles 980"]);
	flushSync(() => page.unmount());
	asks.length = 0;
	await refresh(key);
	assert.deepEqual(asks, []);
});

test("a refresh right between drawing another period and asking for it brings no foreign numbers", async () => {
	const numbers = { year: 10, all: 30 };
	const seen: string[] = [];
	let cover = false;
	const Block = ({ period }: { period: "year" | "all" }) => {
		const q = useQuery(`web:o2:${period}`, async () => numbers[period], { persist: false });
		if (q.data !== undefined) seen.push(`${period} ${q.data}`);
		// A cover was found: drawn already, but the query still listens for the period before.
		useLayoutEffect(() => {
			if (cover) invalidate((k) => k.startsWith("web:o2:"));
		});
		return null;
	};
	const page = root();
	flushSync(() => page.render(createElement(Block, { period: "year" })));
	await quiet("web:o2:");
	cover = true;
	flushSync(() => page.render(createElement(Block, { period: "all" })));
	cover = false;
	await quiet("web:o2:");
	assert.equal(getEntry("web:o2:year").data, 10);
	assert.equal(getEntry("web:o2:all").data, 30);
	flushSync(() => page.render(createElement(Block, { period: "year" })));
	assert.equal(seen.at(-1), "year 10");
	assert.ok(!seen.includes("year 30"));
	flushSync(() => page.unmount());
});

test("the answer comes after its block has gone: it is still dated and saved as asked", async () => {
	const span = { start: 1, end: 2 };
	let answer = (_: number) => {};
	const off = subscribe("web:o3", () => {});
	const release = ensure(
		"web:o3",
		() => new Promise<number>((r) => (answer = r)),
		false,
		undefined,
		() => ({ span, copySpan: () => null }),
	);
	release();
	answer(5);
	await until(() => getEntry("web:o3").data === 5);
	assert.deepEqual(getEntry("web:o3").span, span);
	off();
});

test("numbers from before an import are marked until the new ones are in, looked up covers don't count", async () => {
	let plays = 12284;
	let answer = () => {};
	const ask = () => new Promise<number>((r) => (answer = () => r(plays)));
	const mark = () => [getEntry("web:o4").data, !!getEntry("web:o4").superseded];
	const mine = (k: string) => k === "web:o4";
	const off = subscribe("web:o4", () => {});
	const release = ensure("web:o4", ask, false);
	answer();
	await quiet("web:o4");
	assert.deepEqual(mark(), [12284, false]);
	// A cover was found.
	invalidate(mine);
	assert.deepEqual(mark(), [12284, false]);

	// The import ends while that request still counts the old plays.
	invalidate(mine, mine);
	assert.deepEqual(mark(), [12284, true]);
	answer();
	await new Promise((r) => setTimeout(r, 20));
	assert.deepEqual(mark(), [12284, true]);
	plays = 15284;
	answer();
	await quiet("web:o4");
	assert.deepEqual(mark(), [15284, false]);

	// Off screen nothing is asked for: the mark waits for whoever opens the page.
	off();
	release();
	invalidate(mine, mine);
	assert.deepEqual(mark(), [15284, true]);
});
