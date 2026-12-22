/**
 * The plays an online source hands out page by page, newest first, kept in
 * memory so every widget reads from one walk instead of paging on its own.
 *
 * What was loaded is a set of stretches: gapless runs of plays from `top`
 * backwards. The one that starts at "now" serves everything recent and only
 * goes further back when a widget needs older days; a finished span (a past
 * year, "on this day") gets its own. A refresh loads the last hour again plus
 * what came after it, because plays show up late: they carry the time the song
 * began and are only listed once it has played, or minutes later.
 * Each stretch stops after `maxPages` requests, and the answer then says so.
 *
 * Times are Unix seconds. Spans are [from, to).
 */

export interface PageRequest {
	/** Where the stretch starts; the same for all of its pages. */
	anchor: number;
	/** The oldest second loaded so far (`anchor` before the first page). */
	bottom: number;
	/** How far back the caller needs to go. */
	from: number;
	/** Pages taken from the anchor so far, for sources that number them. */
	page: number;
	/** Requests left before the stretch is full. */
	room: number;
}

export interface PageResult<T> {
	plays: T[];
	/** How many pages (and requests) this was. */
	pages: number;
	/** Nothing older exists. */
	end: boolean;
	/** For numbered pages: how many plays the source counts below the anchor now. */
	total?: number;
}

export interface PlaySource<T> {
	maxPages: number;
	/** Plays per numbered page; undefined when pages go by time instead. */
	pageSize?: number;
	/** The next plays below `bottom`, newest first. */
	load(r: PageRequest): Promise<PageResult<T>>;
}

export interface PlaySpan<T> {
	/** Newest first. */
	plays: T[];
	/** True when the page limit was hit before reaching `from`. */
	partial: boolean;
	/** The oldest second loaded; days before it are unknown when `partial`. */
	since: number;
}

interface Stretch<T> {
	anchor: number;
	/** Grows past `anchor` as new plays are added on top. */
	top: number;
	bottom: number;
	plays: T[];
	/** Plays below the anchor, which is what page numbers count. */
	belowAnchor: number;
	/** The source's own count below the anchor; when it grows, late plays have pushed the pages down. */
	total?: number;
	page: number;
	requests: number;
	/** Just took over another stretch: the next page may repeat plays already here. */
	overlap: boolean;
	end: boolean;
	toppedAt: number;
	readers: number;
	loading?: Promise<void>;
	topping?: Promise<void>;
}

const now = () => Math.floor(Date.now() / 1000);
/** New plays are asked for at most once a minute. */
const FRESH_S = 60;
/** How late a play may show up and still be found by a refresh; an hour of plays fits on its one page. */
const LATE_S = 3600;
/** Plays can also arrive later than that (offline listening, an import), so start over after an hour. */
const KEEP_S = 3600;

let asked = 0;
/** "Check again" on an empty account: the first plays can carry times from before the last look, so start over. */
export const forgetPlays = (): void => {
	asked++;
};

export class PlayLog<T extends { at: number }> {
	private live?: Stretch<T>;
	private past: Stretch<T>[] = [];
	private born = now();
	private asked = asked;

	constructor(private source: PlaySource<T>) {}

	async read(from: number, to: number, signal?: AbortSignal): Promise<PlaySpan<T>> {
		if (now() - this.born > KEEP_S || this.asked !== asked) {
			this.live = undefined;
			this.past = [];
			this.born = now();
			this.asked = asked;
		}
		const s = await this.stretchFor(from, to, signal);
		await this.reach(s, from, signal);
		return {
			plays: s.plays.filter((p) => p.at >= from && p.at < to),
			partial: !this.covers(s, from),
			since: s.bottom,
		};
	}

	private covers(s: Stretch<T>, from: number): boolean {
		return s.end || s.bottom < from;
	}

	private async stretchFor(from: number, to: number, signal?: AbortSignal): Promise<Stretch<T>> {
		// A span that ended within the hour may still get plays, so it counts as recent too.
		const recent = to > now() - LATE_S;
		if (recent) this.live ??= this.start(now() + 1);
		const live = this.live;
		if (live && to > live.top - LATE_S && now() - live.toppedAt >= FRESH_S) await this.topUp(live);
		if (live && recent) return this.live ?? live;
		const all = this.live ? [this.live, ...this.past] : this.past;
		const ready = all.find((s) => s.top >= to && this.covers(s, from));
		if (ready) return ready;
		// Already inside this span: going on from there repeats nothing.
		if (this.live && this.live.bottom <= to && this.live.requests < this.source.maxPages) {
			const s = this.live;
			await this.reach(s, from, signal);
			if (this.covers(s, from)) return s;
		}
		const same = this.past.find((s) => s.anchor === to);
		if (same) return same;
		const s = this.start(to);
		this.past.push(s);
		return s;
	}

	private start(anchor: number): Stretch<T> {
		return {
			anchor,
			top: anchor,
			bottom: anchor,
			plays: [],
			belowAnchor: 0,
			page: 0,
			requests: 0,
			overlap: false,
			end: false,
			toppedAt: now(),
			readers: 0,
		};
	}

	/** Loads page after page until `from` is covered. Several readers share each page. */
	private async reach(s: Stretch<T>, from: number, signal?: AbortSignal): Promise<void> {
		s.readers++;
		try {
			while (!this.covers(s, from) && s.requests < this.source.maxPages) {
				signal?.throwIfAborted();
				if (!s.loading) {
					s.loading = this.next(s, from).finally(() => {
						s.loading = undefined;
					});
				}
				await s.loading;
				this.report(s, !this.covers(s, from) && s.requests < this.source.maxPages);
			}
		} finally {
			s.readers--;
			if (!s.readers) this.report(s, false);
		}
	}

	private async next(s: Stretch<T>, from: number): Promise<void> {
		const met = this.past.find((o) => o !== s && o.top >= s.bottom && o.bottom < s.bottom && s.bottom < s.anchor);
		if (met) {
			// Those days are already here, or on their way: take them over instead of loading them again.
			while (met.loading) await met.loading;
			const older = met.plays.filter((p) => p.at < s.bottom);
			s.plays = [...s.plays, ...older];
			s.belowAnchor += older.length;
			s.bottom = met.bottom;
			s.end = met.end;
			if (this.source.pageSize) s.page = Math.floor(s.belowAnchor / this.source.pageSize);
			s.overlap = true;
			this.past = this.past.filter((o) => o !== met || o.readers > 0);
			return;
		}
		const r = await this.source.load({
			anchor: s.anchor,
			bottom: s.bottom,
			from,
			page: s.page,
			room: this.source.maxPages - s.requests,
		});
		// Plays that came in late move everything below them down, so a numbered page starts with
		// as many plays from the page before.
		let repeats = Math.max(0, (r.total ?? 0) - (s.total ?? r.total ?? 0));
		s.total = r.total;
		const fresh = r.plays.filter((p) => p.at < s.bottom || (p.at === s.bottom && !s.overlap && repeats-- <= 0));
		if (fresh.length) s.overlap = false;
		s.plays = [...s.plays, ...fresh];
		s.belowAnchor += fresh.length;
		s.bottom = fresh.at(-1)?.at ?? s.bottom;
		s.page += r.pages;
		s.requests += r.pages;
		s.end = r.end;
	}

	/** Loads the last hour before the last look again, with everything since, and puts it in place of what was there. */
	private topUp(s: Stretch<T>): Promise<void> {
		s.topping ??= (async () => {
			const from = s.top - LATE_S;
			const add = this.start(now() + 1);
			await this.reach(add, from);
			if (this.covers(add, from) && s.bottom < from) {
				s.plays = [...add.plays.filter((p) => p.at >= from), ...s.plays.filter((p) => p.at < from)];
				s.top = add.top;
				s.toppedAt = now();
			} else if (this.live === s) {
				// Everything here was loaded again, or there are more new plays than one stretch holds:
				// carry on from the new ones.
				this.live = add;
			}
		})().finally(() => {
			s.topping = undefined;
		});
		return s.topping;
	}

	private report(s: Stretch<T>, running: boolean): void {
		if (running) setProgress({ pages: s.requests, plays: s.plays.length, since: s.bottom * 1000 });
		else setProgress(null);
	}
}

// --- progress, for the page that waits ------------------------------------------

/** How far a walk through the pages has come, while more are on their way. */
export interface LoadProgress {
	pages: number;
	plays: number;
	/** Loaded back to this moment (ms). */
	since: number;
}

let progress: LoadProgress | null = null;
const listeners = new Set<() => void>();

function setProgress(p: LoadProgress | null): void {
	if (p === progress) return;
	progress = p;
	for (const f of listeners) f();
}

export const loadProgress = (): LoadProgress | null => progress;

export function onLoadProgress(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}
