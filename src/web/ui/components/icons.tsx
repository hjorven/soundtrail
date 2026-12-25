/** The icon set: one outline style, drawn inline. */

/**
 * One icon set: 24 px grid, drawn inside 3–21, 2 px stroke, round caps and
 * joins. Outline by default; the current page uses the filled variant of the
 * same shape plus an indicator behind it (Material 3 navigation, Apple tab
 * bars), so state never rests on colour alone.
 */
const ICONS = {
	home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z",
	tracks: "M9 18V5l12-2v13M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
	artists: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0Z",
	albums: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
	genres:
		"M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z",
	rhythm: "M4 21V12M9.3 21V4M14.7 21v-7M20 21V8",
	history: "M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2",
	// Sources: a plug. A three-line icon would read as a menu.
	sources: "M9 3v4M15 3v4M6 7h12v4a6 6 0 0 1-12 0ZM12 17v4",
	// Three dots drawn as rings of the same stroke, so they weigh what the other icons weigh.
	more: "M5 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0ZM17 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0Z",
	// Opens on open.spotify.com in a new tab: the arrow points up and out of the page.
	external: "M14 3h7v7M21 3l-9 9M19 14v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6",
	plus: "M12 5v14M5 12h14",
	close: "M6 6l12 12M18 6 6 18",
	// Forward and back: chevrons point the way the link goes (reading direction = forward).
	chevron: "M9 5l7 7-7 7",
	// Down: for cues about content below, not another page.
	chevronDown: "M5 9l7 7 7-7",
	back: "M15 5l-7 7 7 7",
	check: "M5 12.5l4.5 4.5L19 7.5",
	// Share: an arrow leaving a tray, the common "send this somewhere" sign.
	share: "M12 15V3M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
	table: "M3 5h18v14H3ZM3 10h18M3 15h18M9 5v14",
	// Compare: two rings that overlap, like the page's showpiece.
	compare: "M3 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0ZM9 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0Z",
	// World charts: a globe.
	charts: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18",
	// Your year: the logo's trail, ending in a ring.
	year: "M20 4h-9a4 4 0 0 0 0 8h3a4 4 0 0 1 0 8H9M4.5 20a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z",
	// Data trail: an eye, for what someone else sees of you.
	datatrail: "M3 12c2.4-4 5.4-6 9-6s6.6 2 9 6c-2.4 4-5.4 6-9 6s-6.6-2-9-6ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
	// Settings: two sliders with their knobs; a gear's teeth get lost at 22 px.
	settings: "M3 7h9M18 7h3M3 17h3M12 17h9M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
} as const;

export type IconName = keyof typeof ICONS;

/** Icons whose filled variant would hide their own detail (clock hands, lines) stay outline. */
const NO_FILL = new Set<IconName>([
	"charts",
	"compare",
	"year",
	"history",
	"rhythm",
	"external",
	"plus",
	"close",
	"chevron",
	"chevronDown",
	"back",
	"check",
	"table",
	"share",
]);

export function Icon({ name, size = 22, filled }: { name: IconName; size?: number; filled?: boolean }) {
	const fill = filled && !NO_FILL.has(name);
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="icon">
			<path
				d={ICONS[name]}
				fill={fill ? "currentColor" : "none"}
				fillRule="evenodd"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}
