import assert from "node:assert/strict";
import { test } from "node:test";
import { LANG } from "../src/shared/i18n/i18n";
import { type Card, describe, pictureUrls } from "../src/web/ui/share/card";

const base = { title: "Title", kicker: "2025", footer: "soundtrail.jorven.de" };

test("share card in words: ranks, artists and plays are all there", () => {
	const rows = [
		{ rank: 1, name: "Halo", sub: "Beyoncé", value: "12 plays", image: "https://x.test/a.jpg" },
		{ rank: 2, name: "Who?" },
	];
	assert.equal(describe({ ...base, rows }), "Title, 2025. 1. Halo, Beyoncé, 12 plays. 2. Who? soundtrail.jorven.de");
	assert.deepEqual(pictureUrls({ ...base, rows }), ["https://x.test/a.jpg", undefined]);
});

test("share card in words: a receipt with and without counts", () => {
	const card: Card = {
		...base,
		receipt: {
			items: [{ name: "Says", sub: "Nils Frahm", value: "3" }, { name: "Halo" }],
			totals: [["Total", "9"]],
			stamp: "1/1/2025",
		},
	};
	assert.equal(describe(card), "Title, 2025. 1. Says, Nils Frahm, Plays: 3. 2. Halo. Total: 9. soundtrail.jorven.de");
});

test("share card in words: genres, lineup and numbers", () => {
	const share = LANG === "de" ? "50 %" : "50%";
	const text = describe({ ...base, genres: [{ name: "r&b", share: 0.5 }] }).replace(/\u00a0/g, " ");
	assert.equal(text, `Title, 2025. R&B: ${share}. soundtrail.jorven.de`);
	assert.equal(describe({ ...base, lineup: ["A", "B"] }), "Title, 2025. A, B. soundtrail.jorven.de");
	assert.equal(
		describe({ ...base, numbers: { big: "9 h", bigLabel: "of music", facts: [["Plays", "7"]] } }),
		"Title, 2025. 9 h of music. Plays: 7. soundtrail.jorven.de",
	);
});
