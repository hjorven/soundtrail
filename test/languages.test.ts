/** The languages of the web app: which one a browser gets, and that dates and plural forms fit each of them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { DE } from "../src/shared/i18n/de";
import { LANGS, LANGUAGES, pickLang } from "../src/shared/i18n/languages";
import { isUnknownArtist } from "../src/shared/util/unknown-artist";
import { LINES } from "../src/web/languages";

const translated = LANGS.filter((l) => l !== "en");

test("a browser gets the first of its languages that the app speaks", () => {
	assert.equal(pickLang(["es-MX", "en"]), "es");
	assert.equal(pickLang(["PT-br"]), "pt");
	assert.equal(pickLang(["sv-SE", "pl", "en"]), "pl");
	assert.equal(pickLang(["en-GB", "de"]), "en");
	assert.equal(pickLang(["sv"]), "en");
	assert.equal(pickLang(["", "x"]), "en");
	// Filipino is no French or Finnish: only the whole code counts.
	assert.equal(pickLang(["fil-PH"]), "en");
	assert.equal(pickLang([]), "en");
});

test("every language has a line for every text", async () => {
	for (const lang of translated) {
		const lines = await LINES[lang]();
		assert.deepEqual(
			Object.keys(DE).filter((k) => !lines[k]),
			[],
			lang,
		);
	}
});

test("a name for unknown artists is recognised in every language", async () => {
	for (const lang of translated) assert.ok(isUnknownArtist((await LINES[lang]())["Unknown artist"]), lang);
});

test("the dates of every language come apart the way dates.ts needs them", () => {
	const at = (y: number, m: number, d: number) => new Date(y, m, d);
	for (const lang of translated) {
		const { locale } = LANGUAGES[lang];
		const days = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
		for (const [a, b] of [
			[at(2026, 2, 1), at(2026, 2, 22)],
			[at(2026, 2, 1), at(2026, 4, 22)],
			[at(2025, 11, 3), at(2026, 0, 22)],
		])
			assert.equal(days.formatRange(a, b).split(/\s*[–-]\s*/).length, 2, days.formatRange(a, b));
		// periodWhen tells a whole month from days by the missing number of a day.
		const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" });
		for (let m = 0; m < 12; m++) assert.match(month.format(at(2026, m, 1)), /^\D+\d{4}$/);
	}
});
