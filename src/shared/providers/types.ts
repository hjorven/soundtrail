/**
 * The contract every data source implements.
 *
 * Instead of one big "stats" call, a provider answers small queries, one per
 * dashboard widget, so each widget can show its data as soon as it arrives.
 * A provider that can't answer a query leaves the method out, and the layout
 * shows a different widget in that slot.
 */
import type { ProviderId, RankMode } from "../settings/registry";
import type { AlbumDetail } from "./local/album-detail";
import type { Habits } from "./local/habits";
import type { PlayDots } from "./local/plays";
import type { TrackDetail } from "./local/track-detail";
import type { PeriodId, PeriodWindow } from "./periods";

export interface QueryArgs {
	window: PeriodWindow;
	rank: RankMode;
	limit: number;
	/** topTracks: only songs of artists with this genre. For sources with `genreDetail`; others don't look at it. */
	genre?: string;
	signal?: AbortSignal;
}

/** count/durationMs are undefined when the source doesn't know them (stats.fm free). */
interface Ranked {
	rank: number;
	count?: number;
	durationMs?: number;
	/** The service's own statistics: when it counted this list (ms). Each list is counted at its own time. */
	countedAt?: number;
	/** The list ends here because there is no more, not because the service hands out no more. Unset: not known. */
	whole?: boolean;
}

export interface TopTrack extends Ranked {
	/** Names the song in every period, where `uri` can be another release of it each time. */
	key?: string;
	uri: string;
	name: string;
	artistName: string;
	artistUri?: string;
	/** Everyone credited on it, guests included, when the source knows them. */
	artistUris?: string[];
	albumName?: string;
	albumUri?: string;
	/** `TopArtist.id` of the first artist and `TopAlbum.id`, where the source names them. */
	artistId?: string;
	albumId?: string;
	image?: string;
}

/**
 * Two artists or two albums can share a name. `id` tells them apart: the source's own id, with the
 * source in front ("statsfm-12"). Links carry it; sources that count by name have none.
 */
export interface TopArtist extends Ranked {
	id?: string;
	/** As in `TopTrack`. */
	key?: string;
	uri: string;
	name: string;
	image?: string;
	genres?: string[];
}

export interface TopAlbum extends Ranked {
	id?: string;
	key?: string;
	uri: string;
	name: string;
	artistName: string;
	image?: string;
	/** A Spotify track on this album, so its cover can be looked up exactly. */
	trackUri?: string;
}

/** How many of the top genres know their overlap with each other. */
export const GENRE_PAIRS = 6;

export interface TopGenre extends Ranked {
	name: string;
	/**
	 * 0..1 of all plays in the window, or of the listening time when ranked by time. An artist
	 * can have several genres, so the shares of all genres can add up to more than 1. Undefined
	 * when the source only gives the order (stats.fm without play counts).
	 */
	share?: number;
	/**
	 * The part of all plays (or time) that is this genre and another one at once, by the other's
	 * name. Only among the first GENRE_PAIRS genres, and only from sources that know the artists.
	 */
	both?: Record<string, number>;
}

export interface RecentPlay {
	uri: string;
	name: string;
	artistName: string;
	albumName?: string;
	image?: string;
	playedAt: number;
	/**
	 * The longest silence since the play before this one, skips and private sessions counted as music. Only from
	 * sources that know when a play ended.
	 */
	silence?: number;
}

export interface Summary {
	plays: number;
	/** Imported history only: plays from private sessions in this window, counted or left out. */
	privatePlays?: number;
	/** Undefined when the source doesn't track listening time (Last.fm). */
	durationMs?: number;
	/** Same measure for the previous window of equal length; undefined for all time. */
	previousDurationMs?: number;
	/** Plays in the previous window of equal length; undefined when unknown. */
	previousPlays?: number;
	uniqueTracks?: number;
	uniqueArtists?: number;
	newArtists?: number;
	/**
	 * Set when the data ends more than a day before the window does (an older export): the
	 * time of its last entry, for the places that say how old the numbers are. Days and the previous window
	 * count up to the last entry however recent it is.
	 */
	dataUntil?: number;
	/**
	 * Imported history only: the time of its last entry, when that is in the window, however recent. Nobody
	 * knows what was played after it, so the previous window counts up to the same point, and a date that
	 * leaves the page ends with its day.
	 */
	lastEntryAt?: number;
	activeDays?: number;
	/** Days in the window so far (for "6 of 7 days"). */
	windowDays: number;
	/** Those of them the data can speak for: fewer when it begins inside the window. Undefined when unknown. */
	knownDays?: number;
	/** Days in a row with plays, up to today or, while today has none yet, up to yesterday. */
	streak?: number;
	/** The streak includes today. */
	streakToday?: boolean;
	skipRate?: number;
	topGenre?: {
		name: string;
		/** As in TopGenre: of the plays, or of the listening time when ranked by time. */
		share?: number;
		/** 0..1 of all plays, however the list is ranked. */
		playShare?: number;
		/** 0..1 of all plays whose artist has a known genre. Undefined when the source can't tell. */
		tagged?: number;
	};
	/** All time only: no play is older than this (ms). Last.fm: the oldest scrobble. */
	firstPlayAt?: number;
	/**
	 * Set when the numbers and top lists are the service's own statistics instead of counted from the plays:
	 * they are from this time (ms), with days in UTC. All time: only what is unique and the lists, the plays are live.
	 */
	service?: {
		countedAt: number;
		/** When the plays per day were counted, which say where the data ends. The rest is counted at its own time. */
		playsAt?: number;
		/** The number of artists or songs was counted on another UTC day than the plays, so it reaches up to another one. */
		mixed?: boolean;
		/** Older plays that aren't in them, at least: an import takes the service up to two weeks. Of all time, whatever the period. */
		missing?: number;
		/** Deleted plays that are still in them, at least, for as long. Never together with `missing`. */
		removed?: number;
	};
}

/** Plays and minutes per bucket. hour: 24 buckets; weekday: 7, Monday first. */
export interface Buckets {
	counts: number[];
	durationMs: number[];
	/** True when only part of the window could be fetched (Last.fm page cap). */
	partial?: boolean;
	/** With `partial`: how much was loaded, and back to when (ms). */
	coverage?: { since: number; plays: number; total?: number };
	/** Counted in another time zone and shifted: a play can be an hour off, so no hour is surely the busiest. */
	approx?: boolean;
}

export interface DayCount {
	/** Local date, YYYY-MM-DD */
	date: string;
	count: number;
	durationMs: number;
	/** The source couldn't load this day (Last.fm page cap); not the same as no music. */
	unknown?: boolean;
}

export interface MonthCount {
	/** Local month, YYYY-MM */
	month: string;
	count: number;
	/** The source couldn't count this month; not the same as no music. */
	unknown?: boolean;
}

/** Plays on one date of an earlier year. */
export interface DayTotal {
	year: number;
	count: number;
	/** The plays are from 29 February, asked for on the 28th of a year without one. */
	leapDay?: boolean;
}

/** Something that happened today or in the last seven days, now or years ago. */
export interface Milestone {
	/** The nth play, n hours with the play's artist, or n years since that artist was first heard. */
	kind: "play" | "hours" | "anniversary";
	n: number;
	/** Anniversaries: the date is today's, not one of the days before. */
	today?: boolean;
	play: RecentPlay;
}

export interface Memories {
	/** Earlier years with plays on today's date, newest first. */
	days: DayTotal[];
	milestone?: Milestone;
}

export interface YearNews {
	/** The first play of the year. */
	firstPlay?: RecentPlay;
	/** Of the artists first heard in this year, the most played one. Undefined when nobody can tell. */
	discovery?: { name: string; count: number; firstPlayAt: number };
}

/** From when the history reaches, and the plays of every day that has some. */
export interface PlayTimeline {
	firstPlayAt?: number;
	days: { date: string; count: number }[];
}

/** Last.fm and some imports carry no Spotify uri; the UI resolves these on click. */
export const isPlayableUri = (uri: string | undefined): uri is string => !!uri && uri.startsWith("spotify:");

/** Everything one artist's page shows, from sources that keep the plays themselves. */
export interface ArtistDetail {
	plays: number;
	durationMs: number;
	firstPlayAt?: number;
	lastPlayAt?: number;
	/** Plays per calendar month, oldest first, from the first month heard to now. */
	months: { key: string; count: number }[];
	tracks: { uri: string; name: string; count: number; image?: string; albumName?: string }[];
	albums?: { uri: string; name: string; count: number; image?: string; trackUri?: string }[];
	/** The artist's Spotify uri, when the plays carry one. */
	uri?: string;
	image?: string;
	genres?: string[];
	/** 0..1 of all listening time. */
	timeShare?: number;
	firstTrack?: string;
	lastTrack?: string;
	/** The first play is about as old as the data itself, so it may not have been the first. */
	startsWithData?: boolean;
	/** The last entry of the whole history, when it ends on an earlier day than today (an export). */
	dataUntil?: number;
	/** The first entry of the whole history: nothing is known about the time before it. */
	dataFrom?: number;
	/** The 100th, 1,000th ... play. */
	milestones?: { n: number; at: number; track: string }[];
	/** Local days with plays, oldest first. */
	days?: DayCount[];
}

/** When one genre was heard, all time, from sources that keep the plays themselves. */
export interface GenreDetail {
	firstPlayAt: number;
	lastPlayAt: number;
	/** As in ArtistDetail. */
	dataUntil?: number;
	/** Every month from the first play to now: plays of this genre, and `of` all plays. */
	months: { key: string; count: number; of: number }[];
	/** All plays of the same quarter from before its first month, so that a quarter is a whole one. */
	before?: number;
}

export interface Provider {
	id: ProviderId;
	name: string;
	/** Periods this provider can answer, in display order. */
	periods: PeriodId[];
	/** True when top lists carry real per-item play counts. */
	perItemCounts(): boolean;
	/** False when the source (or this account) can only rank by play count. */
	rankByMinutes(): boolean;

	summary?(a: QueryArgs): Promise<Summary>;
	topTracks?(a: QueryArgs): Promise<TopTrack[]>;
	topArtists?(a: QueryArgs): Promise<TopArtist[]>;
	topAlbums?(a: QueryArgs): Promise<TopAlbum[]>;
	topGenres?(a: QueryArgs): Promise<TopGenre[]>;
	recent?(a: { limit: number; signal?: AbortSignal }): Promise<RecentPlay[]>;
	hourly?(a: QueryArgs): Promise<Buckets>;
	weekday?(a: QueryArgs): Promise<Buckets>;
	/** Per-day totals for the last `days` days before `end` (ms, exclusive; now when left out). */
	daily?(a: { days: number; end?: number; signal?: AbortSignal }): Promise<DayCount[]>;
	/** Plays per calendar month of `window`, for sources where days can be incomplete. */
	monthly?(a: { window: PeriodWindow; signal?: AbortSignal }): Promise<MonthCount[]>;
	/** One artist, all time, matched by name. null = never played. */
	artistDetail?(a: { name: string; signal?: AbortSignal }): Promise<ArtistDetail | null>;
	/** What today's date brings back from earlier years. */
	memories?(a: { signal?: AbortSignal }): Promise<Memories>;
	/** What began in a calendar year. */
	yearNews?(a: { window: PeriodWindow; signal?: AbortSignal }): Promise<YearNews>;
	/** One song and one album, all time, matched by title and artist. null = never played. */
	trackDetail?(a: { name: string; artist: string; signal?: AbortSignal }): Promise<TrackDetail | null>;
	albumDetail?(a: { name: string; artist: string; signal?: AbortSignal }): Promise<AlbumDetail | null>;
	/** One genre, all time, by its name as in topGenres. null = no play of it. */
	genreDetail?(a: { name: string; signal?: AbortSignal }): Promise<GenreDetail | null>;
	/** How someone listens (style, sentences on Home), from sources that keep the plays themselves. */
	habits?(a: QueryArgs): Promise<Habits>;
	/** Every play of the period as a dot, at most `limit` of them (Home). */
	playDots?(a: QueryArgs): Promise<PlayDots>;
	/** Plays per day over everything, from sources that keep the plays themselves (time ruler). */
	timeline?(a: { signal?: AbortSignal }): Promise<PlayTimeline>;
	/** Many periods will be asked for one after the other: the ruler is about to be dragged. */
	getReady?(): Promise<void>;
	/** How often one track was played, all time or inside `window`. null = unknown. */
	playCount?(a: {
		track: { uri: string; name: string; artistName: string };
		window?: PeriodWindow;
		signal?: AbortSignal;
	}): Promise<number | null>;
}

export type QueryName = Exclude<keyof Provider, "id" | "name" | "periods" | "perItemCounts" | "rankByMinutes">;

export function supports(p: Provider, q: QueryName): boolean {
	return typeof p[q] === "function";
}
