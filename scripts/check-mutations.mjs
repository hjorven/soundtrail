// Checks the core tests themselves: breaks one rule of the app at a time, only in the bundle and
// never in the files, and expects a test to fail. Run: node scripts/check-mutations.mjs
// Only some rules: node scripts/check-mutations.mjs import zip
//
// Not part of the CI, it takes a few minutes. Run it after a round of changes, and add a line for
// each new rule that has to hold. "not found" means the code has changed: adapt the line.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);

/** File, the code that stands there once, and what it is replaced with. */
const PROVIDERS = "src/shared/providers";
const IO = "src/shared/io";
const UI = "src/web/ui";
const RULES = [
	[`${UI}/report-core.ts`, 'text.replace(/#\\/([a-z]*)\\?[^\\s"\')]*/gi, "#/$1")', "text"],
	[`${UI}/report-core.ts`, "return scrubText(clean, secrets);", "return clean;"],
	[`${UI}/report-core.ts`, "times: last.times + 1", "times: 1"],
	[`${UI}/report-core.ts`, ".slice(-MOST_FAULTS)", ""],
	[`${UI}/news-seen.ts`, "seen < NEWEST", "false"],
	[`${UI}/charts-core.ts`, '${live ? "live:" : ""}', ""],
	[`${UI}/charts-core.ts`, "if (x.uri) keys.add(x.uri);", "keys.add(x.uri ?? '');"],
	[`${UI}/charts-core.ts`, '[credit, ...credit.split(", ")]', "[credit]"],
	[`${UI}/charts-core.ts`, "looseName(mainArtist(credit))", "looseName(credit)"],
	[`${UI}/charts-core.ts`, "a.rank - b.rank", "b.rank - a.rank"],
	[`${UI}/charts-core.ts`, "counted ? all.reduce((sum, x) => sum + (x.count ?? 0), 0)", "counted ? all[0].count"],
	[`${UI}/copy-core.ts`, "`${rank}. ", "`${lines.length}. "],
	[`${PROVIDERS}/local/listen-match.ts`, "last.find((p) => at - p.at < SENT_TWICE_MS && p.by === by)", "undefined"],
	[`${PROVIDERS}/local/listen-match.ts`, "last.find((p) => !p.sentBy.has(by)) ??", ""],
	[`${PROVIDERS}/local/listen-match.ts`, "last.find((p) => !p.sentBy.has(by))", "last.findLast((p) => !p.sentBy.has(by))"],
	[`${PROVIDERS}/local/listen-match.ts`, "if (same) same.sentBy.add(by);", "if (same) void 0;"],
	[`${PROVIDERS}/local/listen-match.ts`, "else if (!this.sentAgain(rows, l.at, by, sentBy)) open.push(l);", "else open.push(l);"],
	[`${PROVIDERS}/local/listen-match.ts`, "if (!apps || apps.has(by)) continue;", "if (!apps) continue;"],
	[`${PROVIDERS}/local/listen-match.ts`, "song.sentBy === SENDS_THE_END ? AFTER_END_MS : 0", "0"],
	[`${PROVIDERS}/local/listen-match.ts`, "song.sentBy === SENDS_THE_END ? AFTER_END_MS : 0", "AFTER_END_MS"],
	[`${PROVIDERS}/local/listen-match.ts`, "				used[row] = 1;\n", ""],
	[`${PROVIDERS}/local/listen-match.ts`, "this.isPlay[i] && at < this.end[i] + late", "at < this.end[i] + late"],
	[`${PROVIDERS}/local/listen-match.ts`, "!used[i] && this.isPlay[i]", "this.isPlay[i]"],
	[`${PROVIDERS}/local/listen-match.ts`, "const same = song.uri ? this.byUri.get(song.uri) : undefined;", "const same = undefined;"],
	[`${PROVIDERS}/local/listen-match.ts`, "const SAME_SONG_MS = 3 * 3_600_000;", "const SAME_SONG_MS = 60_000;"],
	[`${PROVIDERS}/local/one-history.ts`, "while (i < stop && added[i].startedAt < e.startedAt) out.push(added[i++]);", ""],
	[`${PROVIDERS}/local/one-history.ts`, "({ ...e, playedMs: 0 })", "e"],
	[`${PROVIDERS}/local/listens.ts`, "if (hasExport && wanted() &&", "if ("],
	[`${PROVIDERS}/local/listens.ts`, "const whole = copy?.version !== VERSION;", "const whole = false;"],
	[`${PROVIDERS}/listenbrainz/all-listens.ts`, "sent.length ? sent : ", ""],
	[`${PROVIDERS}/local/listens.ts`, "return dateKey(now) !== dateKey(n.at);", "return false;"],
	[`${PROVIDERS}/local/listens.ts`, "readListenBrainzConfig()?.username === n.user ?", "n.user ?"],
	[`${PROVIDERS}/local/local-provider.ts`, "latest(idx.lastEntryAt, store.knownUntil?.())", "idx.lastEntryAt"],

	[`${PROVIDERS}/periods.ts`, "start = addDays(today, -27)", "start = addDays(today, -28)"],
	[`${PROVIDERS}/periods.ts`, '"this-year": (d) => monthsBack(d, 12)', '"this-year": (d) => addDays(d, -365)'],
	[`${PROVIDERS}/periods.ts`, "Math.min(d.getDate(), last)", "d.getDate()"],
	[`${PROVIDERS}/periods.ts`, "? (dow + 6) % 7 : dow", "? dow : dow"],
	[`${PROVIDERS}/periods.ts`, "addDays(days.last, 1).getTime(), end", "days.last.getTime(), end"],
	[`${PROVIDERS}/periods.ts`, "const PATTERN_DAYS = 14", "const PATTERN_DAYS = 15"],
	[`${PROVIDERS}/periods.ts`, "start: addDays(new Date(w.end - 1), -27)", "start: addDays(new Date(), -27)"],
	[`${PROVIDERS}/periods.ts`, "if (!isShort(w)) return { win: w, widened: false };", ""],
	[`${PROVIDERS}/periods.ts`, "endOfDay(s.end - 1) !== s.end;", "false;"],

	[`${PROVIDERS}/local/aggregate.ts`, "(d.getDay() + 6) % 7", "d.getDay()"],
	[`${PROVIDERS}/local/aggregate.ts`, "if (e.incognito && leaveOutPrivate) continue;", ""],
	[`${PROVIDERS}/local/aggregate.ts`, "agg.durationMs += ms;", "agg.durationMs += ms + 1000;"],
	[
		`${PROVIDERS}/local/aggregate.ts`,
		"b[primary] - a[primary] || b[secondary] - a[secondary]",
		"b[primary] - a[primary]",
	],
	[`${PROVIDERS}/local/aggregate.ts`, "if (!days.has(dateKey(cursor.getTime())))", "if (false)"],
	[
		`${PROVIDERS}/local/aggregate.ts`,
		"(name: string) => name.trim().toLowerCase()",
		"(name: string) => name.toLowerCase()",
	],
	[
		`${PROVIDERS}/local/aggregate.ts`,
		'isUnknownArtist(artistName) ? "unknown artist" : nameKey(artistName)',
		"nameKey(artistName)",
	],
	[
		`${PROVIDERS}/local/aggregate.ts`,
		"isUnknownArtist(artistName) ? unknownArtist() : artistName.trim()",
		"artistName.trim()",
	],
	[`${PROVIDERS}/local/habits.ts`, "read.aggregate(w.start, w.end)", "read.aggregate(fourWeeksTo(w).start, w.end)"],
	[`${PROVIDERS}/local/habits.ts`, "agg.plays >= STYLE_PLAYS", "true"],
	[`${PROVIDERS}/local/habits.ts`, "agg.artists.size >= artists.length * 4", "true"],
	[`${PROVIDERS}/local/habits.ts`, "log.at[i] < latest", "log.at[i] < w.end"],
	[`${PROVIDERS}/local/habits.ts`, "return d.setDate(d.getDate() + BLOCK_DAYS);", "return ms + BLOCK_DAYS * DAY;"],
	[`${PROVIDERS}/local/habits.ts`, "...(lastEntryAt < until && { open: true })", ""],
	[
		`${PROVIDERS}/local/habits.ts`,
		"const from = new Date(w.start).setHours(DAY_FROM, 0, 0, 0);",
		"const from = w.start;",
	],
	[
		`${PROVIDERS}/local/habits.ts`,
		"const days = knownDays(w, firstPlayAt);",
		"const days = windowDays(w, firstPlayAt);",
	],
	[`${PROVIDERS}/local/habits.ts`, "if (b - a >= STYLE_PLAYS)", "if (b > a)"],
	[`${PROVIDERS}/local/habits.ts`, "artists.length >= NEW_ARTISTS_FROM &&", ""],
	[`${PROVIDERS}/local/habits.ts`, "firstAt[x] >= start)", "firstAt[x] >= from)"],
	[`${PROVIDERS}/local/coverage.ts`, "firstPlayAt <= prev.start + slack ? prev : undefined", "prev"],
	[`${PROVIDERS}/local/stored-span.ts`, "counted([row]).length > 0", "true"],
	[`${PROVIDERS}/local/memories.ts`, "d.count > a.count ? d : a", "a"],
	[`${PROVIDERS}/local/memories.ts`, "else if (lastOfFebruary && hasLeapDay(year))", "else if (false)"],
	[
		`${PROVIDERS}/local/memories.ts`,
		"today: dateKey(best.heard.first.startedAt).slice(5) === dateKey(now).slice(5)",
		"today: best.at === dayStart(now)",
	],
	[
		`${PROVIDERS}/local/genre-detail.ts`,
		"if (!isPlay(e) || (leavesOut && e.incognito)) continue;",
		"if (!isPlay(e)) continue;",
	],
	[`${PROVIDERS}/local/genre-detail.ts`, "first.getMonth() - (first.getMonth() % 3)", "first.getMonth()"],
	[`${PROVIDERS}/merge-same.ts`, "into.row.count = add(into.row.count, row.count);", ""],
	[`${PROVIDERS}/merge-same.ts`, ".sort((x, y) => by(y) - by(x))", ""],
	[`${PROVIDERS}/merge-same.ts`, "rows.length < a.asked &&", "merged.length < a.asked &&"],
	[`${PROVIDERS}/merge-same.ts`, "&& merged.length <= a.limit", ""],
	[`${PROVIDERS}/play-log.ts`, "const LATE_S = 3600", "const LATE_S = 0"],
	[`${PROVIDERS}/play-log.ts`, "const recent = to > now() - LATE_S;", "const recent = to > now();"],

	[`${IO}/import.ts`, "const SAME_PLAY_MS = 90_000", "const SAME_PLAY_MS = 30_000"],
	[`${IO}/import.ts`, "- t) < SAME_PLAY_MS)", "- t) <= SAME_PLAY_MS)"],
	[`${IO}/import.ts`, "exports ? ROUNDING_MS", "exports ? 0"],
	[`${IO}/import.ts`, 'if (IS_WEB) ASK_FIRST.add("thresholdMs");', ""],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.starts", "return [b]\n\t\t.flatMap((k) => index.starts"],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.ends", "return [b]\n\t\t.flatMap((k) => index.ends"],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.starts", "return [b - 1, b]\n\t\t.flatMap((k) => index.starts"],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.ends", "return [b - 1, b]\n\t\t.flatMap((k) => index.ends"],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.starts", "return [b, b + 1]\n\t\t.flatMap((k) => index.starts"],
	[`${IO}/import.ts`, "return [b - 1, b, b + 1]\n\t\t.flatMap((k) => index.ends", "return [b, b + 1]\n\t\t.flatMap((k) => index.ends"],
	[`${IO}/import.ts`, "if (!seen.has(exactKey(r))) remember", "remember"],
	[`${IO}/import.ts`, "if (file.size > MAX_FILE_BYTES)", "if (false)"],
	[`${IO}/import.ts`, "if (ASK_FIRST.has(name) || isChosen(name))", "if (isChosen(name))"],
	[`${IO}/import.ts`, 'if (name === "activeProvider") continue;', ""],
	[`${IO}/import.ts`, "if (err instanceof ImportLimitError) trailComplete = false;", ""],
	[`${IO}/import.ts`, "if (e.incognito) res.privatePlays++;", "res.privatePlays++;"],
	[`${IO}/import.ts`, "total.privatePlays += one.privatePlays;", "total.privatePlays = one.privatePlays;"],
	[`${IO}/import.ts`, "const CLOCKS_MS = 5000", "const CLOCKS_MS = 1000"],
	[`${IO}/import.ts`, 'f.error ? "failed" : f.passed ? "skipped" : "read"', 'f.error ? "failed" : "read"'],
	[`${IO}/import.ts`, "err instanceof NotHistoryError && files.length > 1", "false"],
	[`${IO}/zip.ts`, "if (count > ZIP_LIMITS.maxListed)", "if (false)"],
	[`${IO}/formats.ts`, "if (history.length > ZIP_LIMITS.maxEntries)", "if (false)"],
	[`${IO}/formats.ts`, "(?!\\.)[^/]*(Streaming_History_Audio_|endsong_\\d)", "(Streaming_History_Audio_|endsong_\\d)"],
	[`${IO}/formats.ts`, "(?!\\.)[^/]*Streaming_History_Video_", "Streaming_History_Video_"],
	[`${IO}/formats.ts`, "? [...history, ...others] : history", "? history : history"],
	[`${IO}/formats.ts`, "if (isPacked(data))", "if (false)"],
	[`${IO}/zip.ts`, "if (raw.byteLength > ZIP_LIMITS.maxEntryBytes)", "if (false)"],
	[`${IO}/zip.ts`, "budget.left < 0 || budget.entryLeft < 0", "budget.left < 0"],
	[`${IO}/trail-backup.ts`, "CODE}${text(a.id, 64) || i}", "CODE}${i}"],
	[`${UI}/device-lanes-core.ts`, "piece[1] === month - 1", "true"],
	[
		`${UI}/device-lanes-core.ts`,
		"return cutTo(trail) === null ? trail.devices.filter(namesModel).length : null;",
		"return trail.devices.filter(namesModel).length;",
	],
	[`${UI}/device-lanes-core.ts`, "if (!d.months?.length) return [d.first, d.last];", "return [d.first, d.last];"],
	[`${UI}/device-lanes-core.ts`, "(YEAR_PX * font) / 16", "YEAR_PX"],
	[`${UI}/device-lanes-core.ts`, "beside.length > 0 || all.length === 0", "true"],
	["src/shared/storage/fast-history.ts", "saved.stamp === stamp &&", ""],
	["src/shared/storage/fast-history.ts", "&& l.length === rows", ""],
	["src/shared/storage/fast-history.ts", "t >= c.start[i - 1]", "true"],

	[`${PROVIDERS}/lastfm/client.ts`, "const MAX_RUNNING = 4", "const MAX_RUNNING = 40"],
	[`${PROVIDERS}/lastfm/client.ts`, "const FIRST_DATE = Date.UTC(2002, 0, 1) / 1000;", "const FIRST_DATE = 0;"],
	[`${PROVIDERS}/lastfm/client.ts`, "Math.ceil(total / OLDEST_PAGE)", "1"],
	[`${PROVIDERS}/listenbrainz/client.ts`, "const MAX_RUNNING = 4", "const MAX_RUNNING = 40"],
	["src/shared/net/http.ts", "const OPEN_MS = 60_000", "const OPEN_MS = 1"],
	["src/shared/enrichment/art.ts", "const MB_GAP_MS = 1100", "const MB_GAP_MS = 100"],

	[`${UI}/compare-core.ts`, "Math.min(x.share, y.share)", "Math.max(x.share, y.share)"],
	[`${UI}/compare-core.ts`, "return plain || name.trim().toLowerCase();", "return plain;"],
	[`${UI}/compare-core.ts`, "text.length > 20_000", "false"],
	[`${UI}/compare-core.ts`, "const byRank = !!(mine.ranks || theirs.ranks)", "const byRank = !!mine.ranks"],
	[`${UI}/compare-core.ts`, 'export const MEASURE: RankMode = "streams"', 'export const MEASURE: RankMode = "minutes"'],
	[`${UI}/compare-core.ts`, "else if (looksByTime(artists)) {", "else if (false) {"],
	[`${UI}/compare-core.ts`, "i > 0 && c > list[i - 1][1]", "i > 0 && c >= list[i - 1][1]"],
	[`${UI}/compare-core.ts`, "artists.sort((a, b) => b[1] - a[1]);", ""],
	[`${UI}/winner.ts`, "values.lastIndexOf(max) === at ? at : -1", "at"],
	[`${UI}/winner.ts`, "!hourly.partial && !hourly.approx", "!hourly.approx"],
	[`${UI}/winner.ts`, "!hourly.partial && !hourly.approx", "!hourly.partial"],
	[`${UI}/winner.ts`, "Math.min(99, p)", "p"],
	[`${UI}/share/amount.ts`, 'if (rank === "minutes" && x.durationMs !== undefined) return duration(x.durationMs);', ""],
	[`${UI}/share/amount.ts`, "tracks.every((x) => x.durationMs !== undefined)", "true"],
	[`${UI}/data.ts`, "ROLLING.has(w.id) || start === w.start", "true"],
	[`${UI}/data.ts`, "a.start === b.start && dateKey", "dateKey"],
	[`${UI}/data.ts`, "main.data !== undefined && apart(q, main) ?", "false ?"],
	[`${UI}/data.ts`, "mixed: spans.some((s) => !sameDays(s, { start, end }))", "mixed: false"],
	[`${UI}/data.ts`, "(g.share === 0 ?", "(false ?"],
	[`${UI}/day-total.ts`, "if (!b || b.partial)", "if (!b)"],
	[`${UI}/times-core.ts`, "c / Math.max(1, days[i])", "c"],
	[`${UI}/times-core.ts`, "mint === weeks.length && win.start < weeks[0].start", "mint === weeks.length"],
	[`${UI}/times-core.ts`, "&& wholeDays(window.previous);", "&& window.previous;"],
	[`${UI}/times-core.ts`, "now < weeks[last].end ? last : -1", "true ? last : -1"],
	[`${UI}/times-core.ts`, "endsOnEarlierDay(data.last, win.end - 1) ? data.last + 1", "true ? data.last + 1"],
	[`${UI}/times-core.ts`, "return start < end ? { start, end } : win;", "return { start, end };"],
	[`${UI}/times-core.ts`, "const last = dateKey(span.last);", "const last = dateKey(span.last - DAY);"],
	[`${UI}/times-core.ts`, " * (1 + 1e-9) : 0", " : 0"],
	[`${UI}/artist-core.ts`, "hours[at] >= HABIT_IN_HOUR && ", ""],
	[`${UI}/artist-core.ts`, "Math.min(start.place, ...middle.map((m) => m.place))", "start.place"],
	[`${UI}/fx/orbit-math.ts`, "max === min ? 0.5", "max === min ? i / weights.length"],
	[`${UI}/year-core.ts`, "d.unknown || d.date >= firstDay", "true"],
	[`${UI}/year-core.ts`, "days.filter((d) => d.count === most)", "days.filter((d) => d.count === most).slice(0, 1)"],
	[`${UI}/year-style.ts`, "if (style?.perSong === undefined) return null;", "if (!style) return null;"],
	[`${UI}/year-core.ts`, "now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear()", "now.getFullYear()"],
	[`${UI}/year-core.ts`, "if (peak < 0 || approx) return { peak };", "if (peak < 0) return { peak };"],
	[`${UI}/year-core.ts`, "ofYear.some((d) => d.unknown && d.date < earliest)", "false"],
	[
		`${UI}/year-core.ts`,
		"return from && firstMonth(months, from) === Number(from.slice(5, 7)) - 1 ? from : undefined;",
		"return from;",
	],
	[`${UI}/year-core.ts`, "months.findIndex((m) => m !== 0)", "0"],
	[`${UI}/year-core.ts`, "amounts[0] === undefined || amounts[0] !== amounts[1]", "true"],
	["src/app/query/cache.ts", "end(a) > end(b)", "end(a) >= end(b)"],
	["src/app/query/cache.ts", "s.askers = s.askers.filter((a) => a !== asker);", ""],
	["src/app/query/cache.ts", "superseded: s.stale && superseded", "superseded: false"],
	["src/app/query/cache.ts", "asked?.mend ? asked.mend(saved.data) : saved.data", "saved.data"],
	["src/app/query/cache.ts", "drops === startDrops ? data : withoutPictures(data)", "data"],
	[
		"src/app/query/useQuery.ts",
		"useEffect(() => {\n\t\tlatest.current = { fetcher, asked: opts.asked };\n\t});",
		"latest.current = { fetcher, asked: opts.asked };",
	],
	[
		`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`,
		"daily_activity ?? {}, w), approx: true }",
		"daily_activity ?? {}, w) }",
	],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "if (!span.partial) return { plays: span.plays, atLeast", "if (true) return { plays: span.plays, atLeast"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "if (known !== undefined && known > MAX_PLAYS) return { atLeast: known };", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "const NEARLY_ALL = 0.9", "const NEARLY_ALL = 0"],
	[
		`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`,
		"limit: Number.POSITIVE_INFINITY }).length",
		"limit: 1 }).length",
	],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "dataUntil: until,", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "month <= cut ?", "month < cut ?"],
	[
		`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`,
		"windowDays: windowDays(w, firstPlayAt)",
		"windowDays: windowDays(w)",
	],
	[`${UI}/views/shared.tsx`, "!complete && !before.every((x) => x.whole)", "!complete && before.length >= 200"],
	[`${UI}/components/cards.tsx`, "values[0] > 0 && values[0] === values[1]", "false"],
	[`${UI}/components/cards.tsx`, "values[0] > 0 && values[0] === values[1]", "values[0] === values[1]"],
	[`${PROVIDERS}/lastfm/lastfm-provider.ts`, "(first ?? info.since)", "info.since"],
	[`${UI}/insights.ts`, "s.knownDays < STYLE_DAYS", "false"],
	[`${UI}/insights.ts`, "if (!endsMidDay(span))", "if (true)"],
	[`${UI}/insights.ts`, "const HOPS = 0.15", "const HOPS = 0.2"],
	["src/app/format.ts", '(isOver(periodId, now) ? "" : "-so-far")', '""'],
	["src/app/format.ts", "w.previous && endsMidDay(w.previous)", "w.previous"],
	[`${UI}/genre-core.ts`, "if (size === 3) counts[0] += d.before ?? 0;", ""],
	[`${UI}/genre-core.ts`, "if (size === 3)", "if (true)"],
	[`${UI}/artist-trail.tsx`, "trail.running && d.dataUntil === undefined", "trail.running"],
	[`${UI}/artist-trail.tsx`, "open && trail.counts[step] > 0", "open"],
	[`${IO}/play-limits.ts`, "l.longestSkip < ms && l.shortestPlay >= ms", "l.shortestPlay >= ms"],
	[`${IO}/play-limits.ts`, "l.longestSkip < ms && l.shortestPlay >= ms", "l.longestSkip < ms"],
	[`${IO}/play-limits.ts`, "l.shortestPlay >= ms", "l.shortestPlay > ms"],
	[`${UI}/import-store.ts`, 'if (counts || n === 0) return "";', 'if (n === 0) return "";'],
	[`${UI}/import-store.ts`, "id: ++endings", "id: endings"],
	[`${UI}/import-store.ts`, "if (r.trail && r.skips === 0 && r.ignored === 0)", "if (false)"],
	["src/app/query/pictures.ts", 'k !== "image"', "true"],
	[`${UI}/sources/upkeep.ts`, "await forgetPictures();", ""],
	["src/shared/settings/registry.ts", "&& !OWN_TO_A_TAB.has(name)", ""],
	["src/shared/settings/registry.ts", "listen(CHANGED_ELSEWHERE, hear)", "() => {}"],
	["src/shared/storage/choice.ts", "if (now === mine.over) return mine.value;", "return mine.value;"],
	["src/shared/storage/choice.ts", "unsaved.set(key, { value, over: stored(key) });", ""],
	[
		`${PROVIDERS}/local/local-provider.ts`,
		"key: r.key,\n\t\t\t\turi: r.uri,\n\t\t\t\tname: r.name,\n\t\t\t\tartistName",
		"uri: r.uri,\n\t\t\t\tname: r.name,\n\t\t\t\tartistName",
	],
	[`${UI}/same-name.tsx`, "const top = exact ?? ", "const top = "],
	[`${UI}/same-name.tsx`, "named.filter((x) => !otherId(x.id, id))", "named"],
	[`${UI}/same-name.tsx`, "possible.some(credited) ? possible.filter(credited) : possible", "possible"],
	[`${UI}/same-name.tsx`, "(id ? undefined : close.find((x) => !x.id)) ?? ", ""],
	[`${UI}/same-name.tsx`, "o.id === songOf && !!(o.id || top?.id)", "o.id === songOf"],
	[`${UI}/same-name.tsx`, "o.id === songOf && !!(o.id || top?.id)", "!!o.id && o.id === songOf"],
	["src/app/query/cache.ts", "if (s.inflight) void s.inflight.then(look);", "if (s.inflight) continue;"],
	[`${IO}/clock-offset.ts`, "const MIN_PAIRS = 5", "const MIN_PAIRS = 1"],
	[`${IO}/clock-offset.ts`, "agree > around.length / 2", "true"],
	[`${IO}/clock-offset.ts`, "sorted.slice(Math.max(0, low - EACH_SIDE), low + EACH_SIDE)", "sorted"],
	[`${IO}/import.ts`, "if (aheadAt) {", "if (false) {"],
	[`${IO}/import.ts`, "if (!twin || second ||", "if (!twin ||"],
	[`${UI}/same-name.tsx`, "a !== b && sourceOf(a) === sourceOf(b)", "a !== b"],
	[`${UI}/route.ts`, '["name", "artist", "id", "t"]', '["name", "artist", "t"]'],
	[`${IO}/data-trail.ts`, "namedCount: real.filter(namesModel).length", "namedCount: kept.filter(namesModel).length"],
	[`${IO}/data-trail.ts`, 'd.family === "unknown" || inList.has(d)', "inList.has(d)"],
	[`${IO}/data-trail.ts`, "&& (t.namedCount !== undefined || t.devices.length < MAX_DEVICES)", ""],
	[`${IO}/data-trail.ts`, "a.key === b.key || a.prefix !== b.prefix || a.v6 !== b.v6", "a.key === b.key"],
	[`${UI}/share/canvas.ts`, "? part : part + hyphen)", "? part + hyphen : part + hyphen)"],
	[`${UI}/share/card-lineup.ts`, "Math.max(max / 2, ...parts.filter((w) => w <= max))", "max / 2"],
	[`${UI}/share/card-numbers.ts`, "sizeFor(ctx, [nb.bigLabel], 700, w, 1, 40 * u * s, 28 * u)", "40 * u * s"],
	[`${UI}/share/card-receipt.ts`, "give(extra.names, MOST_LINES - level.nameLines);", ""],
	[`${UI}/share/card-tour.ts`, "months.every((m) => !m || m.durationMs !== undefined)", "true"],
	[`${PROVIDERS}/demo/demo-provider.ts`, "unsaved = on;", ""],
	[`${UI}/drop-zone.tsx`, "(HISTORY_FILE.test(f.name) || DATA_FILE.test(f.name))", "HISTORY_FILE.test(f.name)"],
	[`${UI}/timeline-core.ts`, "- reach.from) * n) / long(reach))", "- reach.from) / long(reach)) * n)"],
	[`${UI}/timeline-core.ts`, "sign * (stop.from - d.from) > 0", "true"],
	[`${UI}/timeline-core.ts`, "ahead[sign < 0 ? ahead.length - 1 : 0]", "ahead[0]"],
	[`${UI}/timeline-core.ts`, "if (wholeMonths(d)) return moveBy", "if (true) return moveBy"],

	[`${IO}/import.ts`, "some((s) => isSamePlay(s, row, e.trackUri, index, arriving))", "length > 0"],
	[`${IO}/import.ts`, "< apart && overlap(a, c) > -CLOCKS_MS", "< apart"],
	[`${IO}/import.ts`, "< apart && overlap(a, c) > -CLOCKS_MS", "< -1"],
	[`${IO}/import.ts`, "some((s) => isSameEnd(s, row, e.trackUri, arriving))", "some(() => false)"],
	[`${IO}/import.ts`, "endsApart(a, c) < apart", "false"],
	[`${IO}/import.ts`, "if (overlap(a, b) > -CLOCKS_MS && endsApart(a, b) > CLOCKS_MS) return false;", ""],
	[`${IO}/import.ts`, "if (near(index, uri, b).some((s) => startsApart(s, b) < apart)) return false;", ""],
	[`${IO}/import.ts`, "min - LONGEST_PAUSE_MS", "min - SAME_PLAY_MS"],
	[`${IO}/import.ts`, "Math.max(max, lastEnd) + 2 * SAME_PLAY_MS", "max + SAME_PLAY_MS"],
	[`${IO}/import.ts`, "recorded || !isExported(r)", "!isExported(r)"],
	[`${PROVIDERS}/local/aggregate.ts`, "const ak = artistNameKey(e.artistName);", "const ak = e.artistUri || artistNameKey(e.artistName);"],
	[`${PROVIDERS}/local/aggregate.ts`, "const bk = albumNameKey(e);", "const bk = e.albumUri || albumNameKey(e);"],
	[`${PROVIDERS}/local/aggregate.ts`, "if (isStandIn(b.uri) && !isStandIn(e.albumUri)) b.uri = e.albumUri;", ""],
	[`${PROVIDERS}/local/local-provider.ts`, "a.uri = artistUris.get(a.key) ?? a.uri;", ""],
	[`${PROVIDERS}/local/genre-detail.ts`, "else if (isStandIn(a.uri) && !isStandIn(e.artistUri)) a.uri = e.artistUri;", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "const total = known ?? (await listenCount(signal));", "const total = known ?? span.plays.length;"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "if (total < span.plays.length) throw stillCounting();", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "return oldest && knownDays(w, oldest);", "return days;"],
	[`${PROVIDERS}/lastfm/lastfm-provider.ts`, "knownDays: first && !isAllTime(a) ? knownDays(a.window, first) : undefined,", ""],
	[`${PROVIDERS}/lastfm/lastfm-provider.ts`, "windowDays: windowDays(a.window, first ?? 0),", "windowDays: windowDays(a.window, 0),"],
	[`${PROVIDERS}/lastfm/lastfm-provider.ts`, "const since = await oldestScrobble(cfg()).catch(", "const since = await Promise.reject().catch("],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "const MAY_MISS = 0.05;", "const MAY_MISS = 0.1;"],
	["src/app/query/cache.ts", "(a && end(a) > end(b) ? a : b)", "b"],
	["src/app/query/cache.ts", 'if (prev.status === "success" && !quiet)', 'if (prev.status === "success")'],
	["src/app/query/cache.ts", "refreshing: s.entry.refreshing || s.inflight !== undefined", "refreshing: s.entry.refreshing"],
	["src/app/format.ts", "Math.min(days.last.getTime() + 1, now)", "days.last.getTime() + 1"],
	["src/web/ui/data.ts", "if (asked && asked.end !== span.end) return false;", ""],
	["src/web/ui/data.ts", "asked.end - span.end >= REMOTE_REFRESH_MS || asked.end <= now", "asked.end - span.end >= REMOTE_REFRESH_MS"],
	["src/web/ui/data.ts", "asked.end - span.end >= REMOTE_REFRESH_MS || asked.end <= now", "asked.end > span.end"],
	["src/web/ui/data.ts", "const TOGETHER_MS = 10 * 60_000", "const TOGETHER_MS = 60 * 60_000 * 24"],
	["src/web/ui/data.ts", "const TOGETHER_MS = 10 * 60_000", "const TOGETHER_MS = 9 * 60_000"],
	["src/web/ui/data.ts", "(a.asked.start === b.asked.start && !sameDays(a.span, b.span))", "false"],
	["src/web/ui/data.ts", "q.old || q.superseded || late(q)", "q.old || late(q)"],
	["src/web/ui/data.ts", "q.old || q.superseded || late(q)", "q.old || q.superseded"],
	["src/web/ui/data.ts", "const late = (q: Part) => q.error === undefined &&", "const late = (q: Part) =>"],
	["src/web/ui/data.ts", "|| far(a.asked.end, b.asked.end)) return false;", ") return false;"],
	[`${UI}/compare-core.ts`, "new Date(service.countedAt - 1)", "new Date(service.countedAt)"],
	[`${UI}/compare-core.ts`, "if (!service) return dataUntil ?? lastEntryAt;", "return dataUntil;"],
	[`${UI}/compare-core.ts`, "Math.min(noon, dataUntil ?? Number.POSITIVE_INFINITY)", "(dataUntil ?? noon)"],
	[`${UI}/insights.ts`, "pending ? (share + pending) / (tagged + pending) : known", "known"],
	[`${UI}/insights.ts`, "(share + pending) / (tagged + pending)", "share + pending"],
	[`${UI}/insights.ts`, 'reason === "days" && windowDays(win) >= STYLE_DAYS ? "part" : reason', "reason"],
	[`${UI}/insights.ts`, 'reason === "days" && windowDays(win) >= STYLE_DAYS', 'reason === "days"'],
	[`${PROVIDERS}/local/habits.ts`, "!records.has(a.uri) && canLookUp(a.uri, a.name)", "!records.get(a.uri)?.genres.length"],
	[`${PROVIDERS}/local/habits.ts`, "&& canLookUp(a.uri, a.name)", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "if (!allTime && !all.some((b) => utcKey(b.from_ts) === first)) return null;", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "&& utcKey(b.from_ts) <= last)", ")"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "last_updated || Number.POSITIVE_INFINITY);", "Number.POSITIVE_INFINITY);"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "(checked?.behind ? []", "(false ? []"],
	[`${UI}/views/home-insights.tsx`, "before.length < BEFORE", "true"],
	[`${IO}/import.ts`, "Math.min(total.limits.shortestPlay, one.limits.shortestPlay)", "one.limits.shortestPlay"],
	[`${IO}/import.ts`, "Math.max(total.limits.longestSkip, one.limits.longestSkip)", "one.limits.longestSkip"],
	[`${PROVIDERS}/local/stored-limits.ts`, "if (writes === before) known = limits;", "known = limits;"],
	[`${PROVIDERS}/lastfm/client.ts`, ".filter((s) => s >= FIRST_DATE)", ".filter(() => true)"],
	[`${PROVIDERS}/lastfm/client.ts`, "p.catch(() => oldest.delete(key));", ""],
	[`${IO}/formats.ts`, "if (isNamed(e)) throw tooMany();", "throw tooMany();"],
	[`${UI}/device-lanes-core.ts`, "x >= half && x < width - half", "true"],
	[`${UI}/share/card.ts`, "author.length > LONGEST_AUTHOR", "false"],

	[`${PROVIDERS}/local/local-provider.ts`, "silence: quiet.get(e),", ""],
	[`${PROVIDERS}/local/local-provider.ts`, "silences(rows, new Set(plays))", "silences(plays, new Set(plays))"],
	[`${PROVIDERS}/local/silence.ts`, "Number.isFinite(end) ? end : 0, e.startedAt, e.endedAt", "e.startedAt, e.endedAt"],
	[`${PROVIDERS}/local/silence.ts`, "Math.max(longest, e.startedAt - end)", "longest + Math.max(0, e.startedAt - end)"],
	[`${PROVIDERS}/local/silence.ts`, "if (begun) found.set(e, longest);", "found.set(e, longest);"],
	[`${UI}/history-core.ts`, "const PAUSE_MS = 30 * 60_000", "const PAUSE_MS = 29 * 60_000"],
	[`${PROVIDERS}/demo/demo-store.ts`, "if (cache) return cache;", ""],
	[`${PROVIDERS}/demo/demo-store.ts`, "rows.slice(0, lowerBound(rows, now + 1))", "rows"],
	[`${PROVIDERS}/demo/demo-provider.ts`, "if (on && !was && Date.now() - leftAt >= KEPT_MS) restartDemo();", ""],
	[`${PROVIDERS}/demo/demo-provider.ts`, "on && !was &&", "on &&"],
	[`${PROVIDERS}/demo/demo-provider.ts`, "const KEPT_MS = 60_000", "const KEPT_MS = 50_000"],

	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "|| Math.max(missing, removed) > (plays + missing) * MAY_MISS", ""],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "Math.max(missing, removed) >", "missing >"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "total - counted.plays - recent.length", "total - counted.plays"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "const removed = counted.plays + after - total;", "const removed = counted.plays - total;"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "l.at >= counted.end", "l.at >= newest"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "removed > MAY_CROSS ? removed : 0", "Math.max(0, removed)"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "all !== undefined && all <= MAX_PLAYS", "false"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, 'stats<LbArtistsPayload>("artists", range, { count: 1 }, a.signal).catch(orNothing)', 'stats<LbArtistsPayload>("artists", range, { count: 1 }, a.signal)'],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, 'stats<LbRecordingsPayload>("recordings", range, { count: 1 }, a.signal).catch(orNothing)', 'stats<LbRecordingsPayload>("recordings", range, { count: 1 }, a.signal)'],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "if (behind || firstYear === undefined) throw err;", "throw err;"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "firstPlayAt ?? (firstYear && firstYear * 1000)", "firstPlayAt"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "removed: removed || undefined,", "removed: undefined,"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "service: ages.length\n", "service: !ages.length\n"],
	[`${UI}/service-note.tsx`, 'album: "period"', "album: null"],
	[`${UI}/service-note.tsx`, "if (service?.removed) return", "if (false) return"],
	[`${UI}/compare-core.ts`, "if (body.i === 1) out.incomplete = true;", ""],
	[`${UI}/compare-core.ts`, "i: t.incomplete ? 1 : undefined,", ""],
	[`${UI}/status-line.tsx`, "of !== undefined && of !== period", "of !== undefined"],
	[`${UI}/status-line.tsx`, 'page === "" && of', "of"],

	[`${UI}/insights.ts`, "habits.supported ? [summary, habits] :", "habits.supported ? [summary] :"],
	[`${UI}/insights.ts`, "const lost = parts.find(failed);", "const lost = undefined;"],
	[`${UI}/insights.ts`, "dataBeside(q, summary) === undefined || ", ""],
	[`${UI}/insights.ts`, "|| !!q.superseded !== !!summary.superseded", ""],
	[`${UI}/insights.ts`, "isMonth(s) && s.uniqueTracks === undefined", "false"],
	[`${UI}/insights.ts`, "if (s.plays === 0 || tooLittle({ summary: s })) return { apart: false };", ""],
	[`${UI}/insights.ts`, "const g = counted && largest ?", "const g = !s.topGenre && largest ?"],
	[`${UI}/insights.ts`, "const g = counted && largest ?", "const g = !counted && largest ?"],
	[`${UI}/share/card-end.ts`, 'period !== "all-time" &&', ""],
	[`${UI}/share/card-end.ts`, "dataBeside(summary, main) === undefined", "false"],
	[`${UI}/share/card-end.ts`, "CAN_END_EARLY.has(providerId) &&", ""],

	[`${PROVIDERS}/local/coverage.ts`, "const prev = upTo.previous;", "const prev = known.window.previous;"],
	[`${PROVIDERS}/local/coverage.ts`, "lastEntryAt >= w.start && lastEntryAt < w.end", "lastEntryAt < w.end"],
	[
		`${PROVIDERS}/local/coverage.ts`,
		"window: inside && endsOnEarlierDay(lastEntryAt, w.end - 1) ? upTo : w,",
		"window: upTo,",
	],
	[
		`${PROVIDERS}/local/coverage.ts`,
		"window: inside && endsOnEarlierDay(lastEntryAt, w.end - 1) ? upTo : w,",
		"window: ended ? upTo : w,",
	],
	[`${PROVIDERS}/local/coverage.ts`, "dateKey(lastEntryAt) < dateKey(at)", "at - lastEntryAt > DAY"],
	[`${PROVIDERS}/periods.ts`, "if (half && !cut)", "if (half)"],
	[`${PROVIDERS}/periods.ts`, "if (half && !cut)", "if (false)"],
	[`${PROVIDERS}/local/artist-detail.ts`, "endsOnEarlierDay(lastEntryAt, now) ?", "now - lastEntryAt > DAY ?"],
	[`${UI}/times-core.ts`, "endsOnEarlierDay(data.last, win.end - 1) ?", "win.end - data.last > DAY ?"],
	[`${UI}/times-core.ts`, "return covered && window.previous && wholeDays(window.previous);", "return covered;"],
	["src/app/format.ts", "const NEARLY_NOW = 3_600_000", "const NEARLY_NOW = 0"],
	["src/app/format.ts", 'if (periodId === "today") return "part-today";', ""],
	["src/app/format.ts", '? "part-day" : "part"', '? "part" : "part"'],
	["src/app/format.ts", "dataUntil !== undefined || endsBefore(lastEntryAt, w.end)", "dataUntil !== undefined"],
	[`${UI}/share/card-tour.ts`, "))?.lastEntryAt;", "))?.dataUntil;"],
	[`${UI}/compare-core.ts`, "if (days) return end.setDate", "if (false) return end.setDate"],
	[`${UI}/insights.ts`, "sort((a, b) => b.share - a.share)\n\t\t.slice(0, GENRE_DOTS)", "slice(0, GENRE_DOTS)"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "mixed: mixed || undefined,", "mixed: undefined,"],
	[`${PROVIDERS}/listenbrainz/listenbrainz-provider.ts`, "\t\t\t\t\tplaysAt,\n", ""],
	[`${UI}/share/card-end.ts`, "dayOf(l[0].countedAt) !== playsDay", "false"],
	[`${UI}/share/card-end.ts`, "uniques && !!s.service?.mixed", "false"],
	[`${UI}/share/card-end.ts`, 'providerId === "listenbrainz" && countedApart(', "false && countedApart("],
	[`${UI}/year-core.ts`, "firstPlayAt === undefined && thisYear", "false"],
	[`${UI}/year-core.ts`, "if (!plays) return undefined;\n\t// West", "// West"],
];

const wanted = process.argv.slice(2);
const rules = RULES.map(([file, code, wrong], id) => ({ id, file, code, wrong })).filter(
	(r) => wanted.length === 0 || wanted.some((w) => r.file.includes(w)),
);
if (rules.length === 0) throw new Error(`No rule is about ${wanted.join(" or ")}.`);
const tests = readdirSync("test").filter((f) => f.endsWith(".test.ts"));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));

/** The tests as test/run.mjs bundles them, with one rule broken. Returns those that hold its file: the others can't notice. */
async function bundle(rule, outdir) {
	const { metafile } = await esbuild.build({
		metafile: true,
		entryPoints: ["test/env.ts", ...tests.map((f) => `test/${f}`)],
		inject: ["test/lines.ts"],
		bundle: true,
		platform: "node",
		format: "esm",
		outdir,
		outExtension: { ".js": ".mjs" },
		external: ["fake-indexeddb"],
		define: { __WEB__: "true", __VERSION__: JSON.stringify(version) },
		logLevel: "error",
		plugins: [
			{
				name: "break-one-rule",
				setup(build) {
					build.onLoad({ filter: /\.tsx?$/ }, ({ path }) => {
						if (!rule || relative(root, path).split(sep).join("/") !== rule.file) return undefined;
						const contents = readFileSync(path, "utf8").replace(rule.code, () => rule.wrong);
						return { contents, loader: path.endsWith("x") ? "tsx" : "ts" };
					});
				},
			},
		],
	});
	if (!rule) return tests;
	const outputs = Object.entries(metafile.outputs);
	const built = (f) => outputs.find(([path]) => path.endsWith(`/${f.replace(/\.ts$/, ".mjs")}`))[1];
	const holds = (f) => rule.file in built(f).inputs;
	if (holds("env.ts")) return tests;
	// The test that has the least else in it is most likely the one about this file.
	return tests.filter(holds).sort((a, b) => built(a).bytes - built(b).bytes);
}

/** The first test that fails, or null when all pass. */
async function firstFailure(rule) {
	const out = join(root, "node_modules/.cache/soundtrail-mutations", String(rule?.id ?? "none"));
	try {
		const holding = await bundle(rule, out);
		if (holding.length === 0) return null;
		return await new Promise((resolve) => {
			const args = ["--test", "--test-concurrency=1", "--test-reporter=tap", "--import", join(out, "env.mjs")];
			const child = spawn(process.execPath, [...args, ...holding.map((f) => join(out, f.replace(/\.ts$/, ".mjs")))], {
				env: { ...process.env, TZ: "Europe/Berlin", TEST_LANG: "en" },
				stdio: ["ignore", "pipe", "ignore"],
			});
			let text = "";
			child.stdout.on("data", (d) => {
				text += d;
				const name = /^\s*not ok \d+ - (.*)$/m.exec(text)?.[1];
				if (!name) return;
				child.kill();
				resolve(name);
			});
			child.on("close", (code) => resolve(code === 0 ? null : "the tests didn't run"));
		});
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
}

// A test that fails anyway would make every rule look covered.
const broken = await firstFailure(null);
if (broken) {
	console.log(`FAIL The tests don't pass as it is: ${broken}`);
	process.exit(1);
}

let bad = 0;
const queue = [...rules];
async function work() {
	for (let rule = queue.shift(); rule; rule = queue.shift()) {
		const name = `${rule.file.split("/").pop()}: ${rule.code.slice(0, 60)}`;
		const found = readFileSync(rule.file, "utf8").split(rule.code).length - 1;
		if (found !== 1) {
			bad++;
			console.log(`FAIL not found once but ${found} times  ${name}`);
			continue;
		}
		const failed = await firstFailure(rule);
		if (!failed) bad++;
		console.log(failed ? `ok   ${name}  <- ${failed}` : `FAIL no test notices  ${name}`);
	}
}
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, work));
console.log(bad ? `${bad} of ${rules.length} rules are not covered.` : `All ${rules.length} rules are covered.`);
process.exit(bad ? 1 : 0);
