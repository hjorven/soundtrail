/**
 * Soundtrail brand constants. The brand book (logo, colours, type, voice)
 * is the reference; change names and colours here and in ui/styles/base.css.
 */
export const BRAND = {
	name: "Soundtrail",
	/** Shown in the footer and used as the release tag (v + this). */
	version: "0.1.0-beta.1",
	/** The wordmark is always lowercase. */
	wordmark: "soundtrail",
	tagline: "Your listening, traced.",
	repo: "hjorven/soundtrail",
};

const NIGHT = "#0b0d0c";
const PAPER = "#f3f5f2";

/**
 * Data colours as solid fill + text ink. Night text reaches at least 5:1 on
 * the first six; Slate and Plum are dark enough that Paper does (4.7, 4.9).
 * Used for genre tiles, placeholders, share cards and the artist slide in Your year, never as
 * a page background.
 */
export const TONES = [
	{ name: "Ember", bg: "#e8613c", ink: NIGHT },
	{ name: "Lilac", bg: "#8e6cf0", ink: NIGHT },
	{ name: "Sky", bg: "#3c9be8", ink: NIGHT },
	{ name: "Sun", bg: "#c99a1e", ink: NIGHT },
	{ name: "Rose", bg: "#e8507a", ink: NIGHT },
	{ name: "Moss", bg: "#5fa35a", ink: NIGHT },
	{ name: "Slate", bg: "#5b6f86", ink: PAPER },
	{ name: "Plum", bg: "#a2459c", ink: PAPER },
] as const;

export type Tone = (typeof TONES)[number];
