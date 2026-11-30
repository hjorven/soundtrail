/**
 * Soundtrail brand constants. The brand book (logo, colours, type, voice)
 * is the reference; change names and colours here and in ui/style.css.
 */
export const BRAND = {
	name: "Soundtrail",
	/** The wordmark is always lowercase. */
	wordmark: "soundtrail",
	tagline: "Your listening, traced.",
	repo: "hjorven/listening-stats-web",
};

/** Data colours: genre tiles, missing artwork, header gradient. White text works on all. */
export const TONES = [
	"#e8613c", // Ember
	"#8e6cf0", // Lilac
	"#3c9be8", // Sky
	"#c99a1e", // Sun
	"#e8507a", // Rose
	"#5fa35a", // Moss
	"#5b6f86", // Slate
	"#a2459c", // Plum
] as const;
