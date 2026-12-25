/** "What's new" and the details for a bug report. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasNews, markNewsSeen, NEWEST } from "../src/web/ui/news-seen";
import { addFault, type Fault, faultText, reportText, withoutNames } from "../src/web/ui/report-core";
import { NEWS } from "../src/web/ui/sources/news";

test("the newest entry comes first and is the one the mark goes by", () => {
	const days = NEWS.map((n) => n.day);
	assert.deepEqual(days, [...days].sort().reverse());
	assert.equal(days[0], NEWEST);
});

test("the mark: none on the first visit, there after a new entry, gone once seen", () => {
	localStorage.removeItem("soundtrail:news-seen");
	assert.equal(hasNews(), false);
	assert.equal(hasNews(), false);
	localStorage.setItem("soundtrail:news-seen", "2020-01-01");
	assert.equal(hasNews(), true);
	markNewsSeen();
	assert.equal(hasNews(), false);
});

test("a report names no account, no key and nothing that was played", () => {
	const text = faultText(
		Object.assign(new Error("GET https://ws.audioscrobbler.com/2.0/?api_key=abc123&user=me failed for Jo Doe"), {
			kind: "server",
			status: 500,
			stack: "Error\n at a (https://x.example/assets/app-1.js:3:4)\n at b (https://x.example/assets/q.js:5:6)",
		}),
		["Jo Doe"],
	);
	assert.match(text, /^Error server 500: /);
	assert.match(text, /\(app-1\.js:3:4, q\.js:5:6\)$/);
	assert.doesNotMatch(text, /abc123|user=me|Jo Doe/);
	assert.equal(withoutNames("at #/artist?name=Mara%20Okafor now", []), "at #/artist now");
	assert.equal(
		withoutNames("https://api.example/1/user/some%20one/listens", []),
		"https://api.example/1/user/[redacted]/listens",
	);
	assert.equal(faultText("just text", []), "Error: just text");
});

test("the same fault again only counts up, and the oldest of six goes", () => {
	let faults: Fault[] = [];
	for (const [i, text] of ["a", "a", "b", "c", "d", "e"].entries()) faults = addFault(faults, text, i);
	assert.deepEqual(faults[0], { at: 1, text: "a", times: 2 });
	assert.equal(faults.length, 5);
	faults = addFault(faults, "f", 9);
	assert.deepEqual(
		faults.map((f) => f.text),
		["b", "c", "d", "e", "f"],
	);
	const facts = { version: "1", page: "", period: "today", source: "local", language: "en", browser: "B" };
	const text = reportText({
		...facts,
		window: "1 x 1",
		motion: "on",
		online: true,
		faults: [{ at: 0, text: "a", times: 2 }],
	});
	assert.match(text, /^Soundtrail 1\nPage: home \(today\)\n/);
	assert.match(text, /- 00:00:00 a \(2 times\)$/);
});
