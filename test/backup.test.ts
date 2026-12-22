/** A backup is whole or it isn't saved, and nothing is deleted while one is being made. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { buildCsvExport, buildJsonExport, HistoryChangedError } from "../src/shared/io/export";
import { importFile } from "../src/shared/io/import";
import { countPlayEvents } from "../src/shared/storage/play-events";
import { clearImported } from "../src/shared/storage/wipe";
import { backupState, saveBackup } from "../src/web/ui/backup";
import { updateHeld } from "../src/web/ui/shell/hold-update";
import { deleteImport } from "../src/web/ui/sources/upkeep";
import { at, entry, file } from "./helpers";

/** More than two of the chunks the rows are read in (2,000 each). */
const N = 4500;
const history = (n = N) =>
	file(
		"Streaming_History_Audio_2023.json",
		Array.from({ length: n }, (_, i) => entry(at(2023, 1, 1, 0, i * 5), `Song${i}`)),
	);

const saved: { name: string; text: Promise<string> }[] = [];
let blob: Blob;
URL.createObjectURL = (b) => {
	blob = b as Blob;
	return "blob:test";
};
Object.assign(document, {
	createElement: () => ({
		download: "",
		click() {
			saved.push({ name: this.download, text: blob.text() });
		},
	}),
});

beforeEach(async () => {
	await clearImported();
	saved.length = 0;
});

/** Runs `then` once the first chunk of rows is read. */
function afterFirstChunk(then: () => void): void {
	const getAll = IDBIndex.prototype.getAll;
	IDBIndex.prototype.getAll = function (...args) {
		IDBIndex.prototype.getAll = getAll;
		const r = getAll.apply(this, args);
		r.addEventListener("success", then);
		return r;
	};
}

test("deleting right after the backup was started waits: the file has every play", async () => {
	await importFile(history());
	let deleted: Promise<void> | undefined;
	afterFirstChunk(() => {
		deleted = deleteImport();
	});
	assert.equal(await saveBackup("json"), true);
	assert.ok(deleted, "the delete came while the backup was read");
	await deleted;
	assert.equal(await countPlayEvents(), 0);
	assert.equal(saved.length, 1);
	assert.match(saved[0].name, /^soundtrail-backup-.*\.json$/);
	const text = await saved[0].text;
	const backup = JSON.parse(text);
	assert.deepEqual([backup.count, backup.events.length, backup.trail.ts.length], [N, N, N]);
	const back = await importFile(file("backup.json", text));
	assert.equal(back.imported, N);
});

test("plays that go away while they are read: an error, never half a file", async () => {
	for (const build of [buildJsonExport, buildCsvExport]) {
		await importFile(history());
		let cleared: Promise<void> | undefined;
		// Past the lock, as a tab with an older version of the app would do it.
		afterFirstChunk(() => {
			cleared = clearImported();
		});
		await assert.rejects(build(), HistoryChangedError);
		await cleared;
	}
	await assert.rejects(saveBackup("json"), HistoryChangedError, "nothing left to save");
	assert.equal(saved.length, 0);
	assert.equal(backupState(), null);
});

test("one file at a time, and no reload while it is made", async () => {
	await importFile(history(50));
	const first = saveBackup("json");
	assert.deepEqual([backupState(), updateHeld()], ["json", true]);
	assert.equal(await saveBackup("csv"), false);
	assert.equal(await first, true);
	assert.deepEqual([backupState(), updateHeld(), saved.length], [null, false, 1]);
	assert.equal(await saveBackup("csv"), true);
	assert.equal((await saved[1].text).trim().split("\n").length, 51);
});
