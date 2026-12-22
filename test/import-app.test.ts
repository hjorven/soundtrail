/** The app's one import: a single run at a time, stopping, deleting meanwhile, full storage, reasons. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
	type ImportResult,
	ImportStoppedError,
	importFile,
	importFiles,
	NothingImportedError,
} from "../src/shared/io/import";
import { isDemoOn, setDemo } from "../src/shared/providers/demo/demo-provider";
import { clearDataTrail } from "../src/shared/storage/data-trail";
import { allPlayEvents, clearPlayEvents, countPlayEvents } from "../src/shared/storage/play-events";
import { entryProblemText, importErrorText, StopRequest, storageProblem } from "../src/web/ui/import-errors";
import { importState, startImport, stopImport, withoutImport } from "../src/web/ui/import-store";
import { at, entry, file } from "./helpers";

const DE = process.env.TEST_LANG === "de";
const plays = (y: number, n: number) => Array.from({ length: n }, (_, i) => entry(at(y, 1, 1, i), `Song${i}`));
const history = (y: number, n: number) => file(`Streaming_History_Audio_${y}.json`, plays(y, n)) as unknown as File;
const clear = async () => {
	await clearPlayEvents();
	await clearDataTrail();
};
beforeEach(clear);

/** Lets the first `ok` writes of plays through and fails the next one like a full disk. */
function failAfter(ok: number, error: DOMException): () => void {
	const add = IDBObjectStore.prototype.add;
	let rows = 0;
	IDBObjectStore.prototype.add = function (...args) {
		if (this.name === "playEvents" && ++rows > ok) throw error;
		return add.apply(this, args);
	};
	return () => {
		IDBObjectStore.prototype.add = add;
	};
}

test("storage runs full halfway: the error carries what was saved, and importing again completes it", async () => {
	const restore = failAfter(
		2000,
		new DOMException("The current transaction exceeded its quota.", "QuotaExceededError"),
	);
	let result: ImportResult | undefined;
	await assert.rejects(importFile(history(2023, 3500)), (err) => {
		assert.ok(err instanceof ImportStoppedError);
		result = err.result;
		const text = importErrorText(err);
		assert.match(
			text,
			DE ? /Speicher dieses Browsers ist voll.*2\.000\u00a0Plays/ : /no storage space left.*2,000 plays/,
		);
		return true;
	});
	restore();
	assert.equal(result?.imported, 2000);
	assert.equal(await countPlayEvents(), 2000);
	const again = await importFile(history(2023, 3500));
	assert.deepEqual([again.imported, again.duplicates], [1500, 2000]);
	assert.equal(await countPlayEvents(), 3500);
});

test("a stop ends the import before its next write", async () => {
	const stop = new AbortController();
	const run = importFile(history(2023, 3500), {
		signal: stop.signal,
		onProgress: (p) => p.step === "saving" && stop.abort(new StopRequest("user")),
	});
	await assert.rejects(run, (err) => err instanceof ImportStoppedError && err.cause instanceof StopRequest);
	assert.equal(await countPlayEvents(), 0);
});

test("a second import doesn't start, and the first one is complete and exact", async () => {
	const first = startImport([history(2023, 3500)]);
	await startImport([history(2023, 3500)]);
	assert.equal(importState().busy, true);
	assert.equal(importState().refused, true);
	await first;
	assert.deepEqual(
		[importState().busy, importState().outcome?.tone, importState().outcome?.added],
		[false, "ok", 3500],
	);
	assert.equal(await countPlayEvents(), 3500);
});

test("deleting while an import runs stops it, and nothing comes back", async () => {
	await importFile(history(2020, 10));
	const run = startImport([history(2023, 3500)]);
	while (importState().progress?.step !== "saving") await new Promise((r) => setTimeout(r, 0));
	await withoutImport(clear);
	assert.equal(await countPlayEvents(), 0);
	await run;
	assert.equal(await countPlayEvents(), 0);
	assert.equal(importState().outcome?.tone, "error");
	assert.match(importState().outcome?.text ?? "", DE ? /gelöscht/ : /deleted/);
});

test("stopping by hand says how many plays are in", async () => {
	const run = startImport([history(2023, 3500)]);
	stopImport();
	await run;
	const saved = (await allPlayEvents()).length;
	assert.equal(importState().outcome?.added, saved);
	assert.match(importState().outcome?.text ?? "", DE ? /Import gestoppt/ : /Import stopped/);
});

test("an import only takes over from the sample data when that was on from the start", async () => {
	setDemo(true);
	await startImport([history(2021, 3)]);
	assert.equal(isDemoOn(), false);
	const run = startImport([history(2022, 3)]);
	setDemo(true);
	await run;
	assert.equal(isDemoOn(), true);
	setDemo(false);
});

test("entries that can't be read are counted per file with a reason", async () => {
	const bad = plays(2023, 5).map((e, i) => (i < 2 ? { ...e, ts: "broken" } : e));
	const r = await importFiles([file("a.json", bad), file("b.json", plays(2024, 3))]);
	assert.equal(r.files[0].errors, 2);
	const kinds = Object.entries(r.files[0].errorKinds ?? {});
	assert.deepEqual(
		kinds.map(([k, n]) => [entryProblemText(k), n]),
		[[DE ? "Datum fehlt oder ist unmöglich" : "date missing or impossible", 2]],
	);
	assert.equal(r.files[1].errorKinds, undefined);
	assert.equal(r.first, at(2023, 1, 1, 2));
	assert.equal(r.last, at(2024, 1, 1, 2));
});

test("several files and none readable: one reason for each", async () => {
	await assert.rejects(importFiles([file("a.json", "[{"), file("b.json", "")]), (err) => {
		assert.ok(err instanceof NothingImportedError);
		assert.deepEqual(
			err.result.files.map((f) => [f.name, f.status, !!f.reason]),
			[
				["a.json", "failed", true],
				["b.json", "failed", true],
			],
		);
		return true;
	});
});

test("browser errors are told apart by what to do next", () => {
	const dom = (name: string, message = "") => new DOMException(message, name);
	assert.equal(storageProblem(dom("QuotaExceededError")), "full");
	assert.equal(storageProblem(dom("SecurityError", "The request was denied.")), "blocked");
	assert.equal(storageProblem(dom("UnknownError", "Internal error opening backing store")), "unreadable");
	assert.equal(storageProblem(new Error("Opening listening-stats is blocked by another connection")), "unreadable");
	assert.equal(storageProblem(new TypeError("x is undefined")), null);
	// Nothing a browser says reaches the page as it is.
	for (const e of [dom("UnknownError", "Internal error"), new TypeError("x is undefined")])
		assert.doesNotMatch(importErrorText(e), /Internal|undefined/);
});
