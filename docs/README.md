# Soundtrail developer notes

How the web app is put together, what each source can and can't do, and how it gets deployed. For setup commands see the [project README](../README.md#run-locally).

## From source to page

1. [`src/web/main.tsx`](../src/web/main.tsx) imports [`shim.ts`](../src/web/shim.ts) first, loads the texts of the page's language (none for English), and only then [`start.tsx`](../src/web/start.tsx), because every text is picked when its module loads. Nothing `main.tsx` imports directly may call `t()`. The shared code was written for Spicetify and reads a global `Spicetify` object. The shim provides React, a toast, the clipboard and links that open the Spotify web player. Everything Spotify-internal (player, Liked Songs, playlists) stays undefined, and the code already treats that as "not available on this client".
2. The UI in [`src/web/ui/`](../src/web/ui/) asks the active provider one small question per widget through hooks in [`data.ts`](../src/web/ui/data.ts). Results go through the query cache from `src/app/query/`. Switching periods keeps the old numbers on screen, marked as updating, until the new ones arrive.
3. The provider ([`src/shared/providers/`](../src/shared/providers/)) turns that question into API calls, or into a query on imported plays for the local source.

The contract is [`types.ts`](../src/shared/providers/types.ts): `summary`, `topTracks`, `topArtists`, `topAlbums`, `topGenres`, `recent`, `hourly`, `weekday`, `daily`, `monthly`, `playCount`, and for sources that keep or count every play `artistDetail`, `trackDetail`, `albumDetail`, `memories`, `yearNews`, `habits`, `playDots`, `timeline` and `genreDetail`. A provider that can't answer one leaves the method out. `supports(provider, name)` tells the UI to show something else instead.

Rules that keep the parts apart:

- **Pages** are files of their own. A new one goes into `LOAD` in [`shell/pages.tsx`](../src/web/ui/shell/pages.tsx) and is never imported by the start code, or every visit downloads it.
- **Address and history** change only through [`route.ts`](../src/web/ui/route.ts) (`navigate`, `setParams`), never through `location.hash` or `history.replaceState`. A free period is written `period=2024-03-01..2024-05-31`, first and last day included.
- **Plays** are written only through [`play-events.ts`](../src/shared/storage/play-events.ts), so the compact copy (see Storage) knows it is out of date.
- **Menus** are [`sheet.tsx`](../src/web/ui/sheet.tsx) (`PickMenu`, `Sheet`): a sheet from the bottom on phones, a menu at its button elsewhere.
- **Charts** read through `useReadout()` ([`readout.tsx`](../src/web/ui/components/readout.tsx)): one tab stop, arrow keys, the value above the mark. The peak comes from `soleWinner()` ([`winner.ts`](../src/web/ui/winner.ts)), which names none on a tie or under 5 plays.
- **Dates and times** in a text come from [`dates.ts`](../src/shared/i18n/dates.ts) (dates), [`format.ts`](../src/app/format.ts) (`formatHour`, `formatClock`) and [`period-words.ts`](../src/web/ui/period-words.ts) (a period inside a sentence, one function per place). Nothing formats a date by itself; a test holds the list of exceptions.
- **Languages** are listed in [`languages.ts`](../src/shared/i18n/languages.ts), English first and German second. `t()` takes the English text as its key. A further language needs a line there, a file like [`es.ts`](../src/shared/i18n/es.ts), a line in [`src/web/languages.ts`](../src/web/languages.ts) and in [`test/lines.ts`](../test/lines.ts), and its name for "Unknown artist" in [`unknown-artist.ts`](../src/shared/util/unknown-artist.ts); `check:i18n` and the tests name what is missing. A language with two plural forms writes `{n:utwory|utworów}`, the form for 2 to 4 and the one for 5 and more.
- **Numbers on an open page** follow five rules, see [below](#numbers-on-an-open-page).
- **Short periods:** under 14 calendar days (`isShort()` in [`periods.ts`](../src/shared/providers/periods.ts)) only patterns (weekdays, the hour dial, repeats, new artists) are measured over 28 days. Those end with the chosen period, never with today, and the text names them. Artists, shares and the hours of the listening style always come from the chosen period.
- **"Before"** names the days it counts. The comparison of a running period ends at the same point (`comparisonId()` in [`format.ts`](../src/app/format.ts)), and with an export at the point of its last entry, however recent (`comparable()` in [`coverage.ts`](../src/shared/providers/local/coverage.ts), `Summary.lastEntryAt`). When that is more than an hour before the end, the text says "the same part" and Home names the time. That holds for the last 6 months too, which otherwise have whole days before them. Days after the last entry are never days without music, from the first midnight on (`endsOnEarlierDay()`): active days, the calendar, the months of a year and of an artist all end with the last day there is data for. Only data more than a day old is marked as old (`dataUntil`). Marks such as "New" only appear when the list before is complete and belongs to the period on screen (`ranksOf()` in [`shared.tsx`](../src/web/ui/views/shared.tsx)).
- **Same names:** links to artists and albums can carry `id`, the source's own id with the source in front (`statsfm-12`, `mbid-...`). Without one the name decides: an entry with exactly the link's credit before one with guests, and one that has no id either before those that have one (`pickNamed()`). The page says when several entries of the top 50 share the name ([`same-name.tsx`](../src/web/ui/same-name.tsx)). An export counts by name and has no ids.
- **World charts** ([`charts-core.ts`](../src/web/ui/charts-core.ts)): an entry is yours when the Spotify id is the same, or the title without edition notes and one credited artist. Yours is always all time, by plays.
- **Compare** always counts plays, whatever the lists are sorted by (`MEASURE` in [`compare-core.ts`](../src/web/ui/compare-core.ts)).
- **Focus and announcements:** `focusHeading()` and `announce()` in [`a11y.ts`](../src/web/ui/a11y.ts).
- **Late answers:** a page fills from the top. A part that can come much later appears only while its place is out of sight (`useLateArrival()` in [`keep-place.ts`](../src/web/ui/keep-place.ts)).
- **Placeholders** ([`shapes.tsx`](../src/web/ui/components/shapes.tsx)) use the classes of the real thing, so nothing jumps when it arrives.
- **Share cards:** no text under 31 px on the 1080 px square (36 px in the lineup). What doesn't fit is left out instead of getting smaller. The one exception is the small print above the footer that names the authors and licences of Wikimedia photos (18 to 24 px on a card 1080 px wide).

### Numbers on an open page

A page that stays open shows what it would show after a reload. Five rules hold that up:

- **Final:** an answer is only final when it was asked up to the end that holds now (`isFinal()` in [`data.ts`](../src/web/ui/data.ts)). Otherwise it is asked again.
- **Running:** periods up to now only come from `useNow()`, `useRunningWindow()` and `useYearWindow()` ([`year-window.ts`](../src/web/ui/year-window.ts)), which move on every minute. One worked out once stands still, and a test looks for such places (`test/frozen-windows.test.ts`). When several parts of a page ask the same question, the latest end counts.
- **Belongs together:** numbers stand on one card, in one link or in one sentence only when none is out of date and their ends are at most 10 minutes apart (`fitOf()` and `dataBeside()` in `data.ts`). While `fitOf()` says "waiting", nothing leaves the page. Compare checks each side by itself, and `countedUntil()` in [`compare-core.ts`](../src/web/ui/compare-core.ts) names its last day.
- **Not received is not none:** a statement picked from several answers is only made when all of them are there and belong together. Leaving out a number is fine, saying something else instead is not. `styleGaps()` in [`insights.ts`](../src/web/ui/insights.ts) decides that for the listening style, on Home and on the card (`lost`: an answer failed, `apart`: they are from different times). `endUnknown()` in [`card-end.ts`](../src/web/ui/share/card-end.ts) says whether a card may name its last day. A month before the first play is "not in your data", also while nobody knows when the first play was (`beganAt()` in [`year-core.ts`](../src/web/ui/year-core.ts)). Rules about plays read the list with the most plays first, whatever it is sorted by (`partsOf()` in `insights.ts`).
- **The note goes with the number:** wherever numbers from ListenBrainz's statistics stand, it also says what is missing from them or too much, on every page, card and link. `SHOWS` in [`service-note.tsx`](../src/web/ui/service-note.tsx) names every page and the period its note is about; a page without an entry is a type error and fails `test/service-note.test.ts`. A part of a page that reads another period than the one in the bar brings its own note (`OtherServiceNote`). `serviceText()` is the long text for pages, `serviceGap()` the short one for cards. On a card it is `card.gap`, which stands in the footer and the caption; when the footer needs more lines, what is above it moves up (`footerLines()` in [`card.ts`](../src/web/ui/share/card.ts)).

**The sample data is the exception.** Its plays are made once, up to that moment ([`demo-store.ts`](../src/shared/providers/demo/demo-store.ts)), and stay the same until the page is loaded again or the sample data is switched on again after a minute or more (`restartDemo()`). So an open page has to agree with itself, not with one just loaded, and "Today" is empty after midnight.

The minute is `now` in [`state.tsx`](../src/app/state.tsx), which also catches up when the device wakes. The refresh of the numbers follows it (`useLiveRefresh()`), so requests need no timer of their own. What is told about all time (the pages of an artist, a song, an album and a genre) has the day in its key and is asked again after midnight. The numbers of imported plays and the sample data are worked out again without a word (`renew()` in [`cache.ts`](../src/app/query/cache.ts)): `refreshing` stays off, so a hint such as "Updating" hangs on `superseded` or `old`. When a notice on Home ("Your 2026 is ready") can't get its numbers, it stays away and the status line leaves the failure out (`isNotice()` in [`status-line.tsx`](../src/web/ui/status-line.tsx)).

Layout: phones up to 600 px have a tab bar at the bottom. From 601 to 1199 px the pages are a rail on the left (96 px), from 1200 px a sidebar with the source list. In a low window the pages in the rail scroll, and Sources and Settings stay at the bottom. Up to 1199 px wide and 500 px high (a phone held sideways, from 561 px wide) the tab bar is a column on the left. The content is at most 1,400 px wide and grows to 1,840 px on windows wider than 1,945 px (`--stage`).

## Sources

| | ListenBrainz | stats.fm | Last.fm | Spotify export |
| --- | --- | --- | --- | --- |
| Needs | Username | Public profile | Username and API key | The zip from Spotify |
| Periods | 7 (no "Last 6 months") | 8 | 8 and any days | 8 and any days |
| Listening time | No | Yes | No | Yes |
| Rank by minutes | No | stats.fm Plus only | No | Yes |
| Play counts per item | Yes | stats.fm Plus only | Yes | Yes |
| Genres | No | Yes | No | Looked up through stats.fm's public search when allowed (only artist names are sent) |
| Covers and artist photos | Covers yes, photos looked up | Yes | Looked up (Last.fm only sends a placeholder) | Looked up |
| Code | `listenbrainz/` | `statsfm/` | `lastfm/` | `local/`, `src/shared/io/` |

The sample data (`demo/`) answers everything the Spotify export does.

**One history from both** ([`one-history.ts`](../src/shared/providers/local/one-history.ts)). A switch on Sources joins the Spotify export with ListenBrainz. It is not a source of its own: `local` then reads the export and the added plays in one go, so every page works as with an export.

- The listens are copied into the browser ([`listens.ts`](../src/shared/providers/local/listens.ts)), apart from the export. A page never waits for the network; new plays are asked for every five minutes, with the two days before, because plays can arrive late. Backups, the CSV and the data trail hold the export only.
- What the export has is decided one play with one play ([`listen-match.ts`](../src/shared/providers/local/listen-match.ts)): the same song (Spotify id, or title without edition notes and a credited artist) closest in time, at most three hours apart, then any play that ran at that very moment under another name. Most apps send when a play began, a connected Spotify account when it ended (`submission_client` is `listenbrainz`). Two apps that send the same play are therefore a song's length apart: before matching, a listen is dropped when another app has sent the same song that long before. When in doubt a listen is left out. Added plays take the export's names, so a song stays one line; the artist is the first of `artist_names`, because a name can have a comma of its own.
- Deleting the export, disconnecting and switching off stop a copy that is being loaded. `save()` looks again before it switches anything on, because another tab may have done it.
- ListenBrainz has no listening time and no skips. A partial sum would look like all of it, so the joined history has neither: `durationMs` and `skipRate` are undefined and `rankByMinutes()` is false.
- Days without a play count as days without music up to the last look at ListenBrainz (`knownUntil()`), not only up to the last play.

**Pauses** in the history need the end of a play. Only stored plays have both ends: `RecentPlay.silence` is the longest silence before a play, with skips and private sessions counted as music ([`silence.ts`](../src/shared/providers/local/silence.ts)). The other sources give one time per play (stats.fm its end), so the page only says how much earlier a play was.

**Covers** ([`art.ts`](../src/shared/enrichment/art.ts), [`with-art.ts`](../src/shared/enrichment/with-art.ts)). The web build fills in pictures a source didn't bring, only for the first 50 items of a list on screen, straight from the browser: covers of songs and albums with a Spotify track id through Spotify's oEmbed endpoint; without an id, or when Spotify no longer has the song, a MusicBrainz search by name and the Cover Art Archive. Artist photos come from stats.fm's search by exact name when stats.fm is allowed, otherwise from MusicBrainz and the image Wikidata lists (Wikimedia Commons), whose author and licence are shown on the artist page. When several artists share a name, up to five album names help to pick the right one. MusicBrainz gets at most one request a second. Results and misses are kept in the IndexedDB database `soundtrail-art`, misses are asked again after 30 days, and the reset deletes it. The setting "Load covers and artist photos" (on by default) turns all of it off, and a running search stops at once. Pictures already found stay visible and load from their servers. An item with no match keeps its initial.

**Genres** ([`artists.ts`](../src/shared/enrichment/artists.ts)). For a Spotify export stats.fm's search is asked for every artist, most played first, six at a time with a pause in between. The lookup shows its progress, can be stopped and goes on where it was. A genre's share is its part of all plays, and an artist can have several genres, so the shares can add up to more than 100%. `canLookUp()` in [`unknown-artist.ts`](../src/shared/util/unknown-artist.ts) alone decides who is looked up. The listening style knows which part of the plays belongs to artists still to come (`genre.pending`) and only names Genre Hopper when the top genre would stay at 15% or less even if all of them had it.

**Artists and albums** count by name in an export and in desktop backups, like songs. An artist's uri is the first real one of the whole history, so genres and pictures stay the same in every period.

**Songs** are counted by title and artist in an export and the sample data, not by Spotify id: single and album version are one row, live versions and remixes stay their own.

Notes per source:

- **ListenBrainz** ([`client.ts`](../src/shared/providers/listenbrainz/client.ts), [`listenbrainz-provider.ts`](../src/shared/providers/listenbrainz/listenbrainz-provider.ts)). Public reads need no token. The API allows about 30 requests per 10 seconds. The client runs at most 4 at a time and pauses when the `X-RateLimit-Remaining` header gets low. Up to 10,000 plays in the chosen period everything is counted from the listens themselves, 1,000 per page, at most 10 pages: up to now and in local days. Above that ListenBrainz's own statistics count, where one of the precomputed ranges (`this_week`, `this_month`, `month`, `this_year`, `all_time`) starts on the day the period starts. Those lag behind by hours or days and their days are UTC days, so the page says both ([`service-note.tsx`](../src/web/ui/service-note.tsx)). Hours and weekdays are then shifted by one offset and marked `approx`, and nothing names a busiest hour. ListenBrainz counts one statistic after the other, the lists of a night an hour or two before the plays per day, which alone say where the data ends. Every list and the summary carry when they were counted (`countedAt`, `service.playsAt`, `service.mixed`): while those are different UTC days, dated cards wait, and a compare link moves its last day by the difference. While the statistics answer 204, or hold less than 90% of the plays known to exist, the totals and top lists say that ListenBrainz is still counting instead of showing a part as the whole, and charts say from which day they count. Plays from an import can be missing although the statistics were renewed today: missing are `listen-count` minus the `all_time` statistics minus the plays of the newest two to three days. Deleted plays are the other way round: they stay in the statistics until the full recount on the 2nd and the 16th of a month, and are the `all_time` statistics plus the plays after them minus `listen-count` (`service.removed`). Up to 5 of those (`MAY_CROSS`) don't count, as they can have come in between two answers. Up to 5% (`MAY_MISS`) the page says how many are missing or too many, above that ListenBrainz counts as still counting, and All time shows only its live total. When that total can't be had, there is an error and never a guess. With at most 10,000 plays in all, This year is counted from the listens whatever the statistics say. An import and a deletion at the same time cancel out and can't be seen, so the note always adds that changes of the last two weeks may not be counted yet. When only the number of artists or songs, or the oldest play, can't be had, just that is left out. A compare link made from such numbers carries `i: 1`; older links and older versions of the app do without it.
- **stats.fm** ([`statsfm/client.ts`](../src/shared/providers/statsfm/client.ts)). Only public profile data, no login. Without Plus there are no counts per genre, song or album, so shares are left out and the rank is shown. Every period is sent as an explicit `after`/`before` window. Connecting fails with a clear message if the profile hides its stats.
- **Last.fm** ([`lastfm/client.ts`](../src/shared/providers/lastfm/client.ts)). Last.fm reports rate limits as HTTP 200 with error 29. `bodyError` in [`http.ts`](../src/shared/net/http.ts) turns that into a failure so the circuit breaker notices. At most 4 calls run at once. Hour, weekday and calendar data come from paging through scrobbles, 200 per page, at most 15 pages (3,000 plays); a chart that stops there says so. Totals per month are one small request each and always complete. Two more `user.getRecentTracks` requests per visit find the oldest scrobble, which can be older than the account; the choice of years starts there. Since 1 December 2026 Last.fm only accepts API keys whose owner has Last.fm Pro, and the connect screen says so when a key is rejected.
- **Spotify export** ([`formats.ts`](../src/shared/io/formats.ts), [`zip.ts`](../src/shared/io/zip.ts), [`import.ts`](../src/shared/io/import.ts)). Reads `Streaming_History_Audio_*.json` (and older `endsong_*.json`) from the zip with the browser's `DecompressionStream`, no zip library. Zip64 is read too. Limits: 300 MB per file, 200 history files in a zip that may list up to 20,000 entries, 200 MB per unpacked entry, 2 GB unpacked in total. The same import also takes one of those JSON files on its own, CSV files from Soundtrail and Listening Stats, and JSON backups. A file that can't be read is reported and skipped, the others are still imported. Files that were renamed are read too: in a zip or folder the content of a `.json` decides, and any other `.json` is named in the report. From a dropped folder every `.json`, zip and CSV is read (`historyIn()` in [`drop-zone.tsx`](../src/web/ui/drop-zone.tsx)). 7z and rar archives are recognised by their first bytes and refused with a hint. A play counts as a duplicate of one the desktop app recorded when the same track started within 90 seconds of it, unless the two hardly ran at the same time and another entry fits better. Both are also compared by their end (at most 5 seconds apart), because the start worked out from an export is late by the length of a pause; for that, stored plays are read from 30 days before the first entry on. The app's times come from the computer's clock: where at least 5 plays around the same time are in both without doubt and most of them agree, their difference (up to 90 seconds) is taken off before anything is compared ([`clock-offset.ts`](../src/shared/io/clock-offset.ts)). Two rows of Spotify's own export are the same play only when they ran at the same time, so a short song on repeat keeps every play. Songs without an artist get "Unknown artist", and nothing is looked up for that name. Imported files have no covers and no artist ids, so pictures are looked up (see Covers above). The same files hold more than the play: the device, the country, the IP address, why a play started and ended, shuffle, offline and private session. The web build adds these to the data trail while it imports ([`data-trail.ts`](../src/shared/io/data-trail.ts)). For that it also reads `Streaming_History_Video_*.json`, which add no plays. What is kept of it is listed under Storage. The data trail counts an entry on the day and in the month it ended, because that is the time Spotify writes down; every other page counts a play when it began. A song that runs over midnight at the end of a month is therefore in the next month on the device lanes and in the month before everywhere else.

All HTTP goes through `getJson` in [`http.ts`](../src/shared/net/http.ts) (ListenBrainz has its own fetch for the 204 case). It adds a 15-second timeout, typed errors (`offline`, `rate-limited`, `auth` and so on) and a circuit breaker per host: after 3 failures in a row the host is left alone for a minute, or as long as its `Retry-After` header says. "Try again" and coming back online lift the pause.

## Storage

Everything stays in the browser:

- Connections and settings: `localStorage`, keys starting with `listening-stats:` (from the shared code) and `soundtrail:` (motion, sound and other choices of the web app; `soundtrail:compare-waiting` is the name from a compare link opened before there were plays, until that comparison was seen). Other open tabs follow a change through the `storage` event, except for the source, the period, the sorting and the language, which belong to one tab. What the browser refuses to save holds until the page is closed ([`choice.ts`](../src/shared/storage/choice.ts)). `sessionStorage` holds small things for one tab, such as the place on a page you come back to.
- A copy of the stats.fm and Last.fm connection (including the Last.fm API key) and the active source: IndexedDB database `listening-stats-credentials` ([`credential-mirror.ts`](../src/shared/storage/credential-mirror.ts)). Listening Stats added it because some Spotify updates cleared `localStorage`; it is restored from there at startup.
- Imported plays and the genres looked up for them: IndexedDB database `listening-stats`. Plays from private sessions carry `incognito: true`. The first start puts a one-time copy of the plays that were there into `listening-stats-backup`; the web app never reads it.
- A compact copy of all plays, so a visit doesn't read every row again: key `fast-history` in the `meta` store of `listening-stats-v3` ([`fast-history.ts`](../src/shared/storage/fast-history.ts)). It is only valid for the exact state of the rows it was made from. Exports and backups read the rows, never this copy.
- Results of online sources, at most 150, in the `cache` store of `listening-stats-v3`, so the last state can be read offline ([`cache.ts`](../src/app/query/cache.ts)). Results from a Spotify export aren't copied. Each result carries the days it is about (`span`), and `copySpan()` in [`data.ts`](../src/web/ui/data.ts) decides whether a copy still belongs to the period: a new day, week, month or year starts empty.
- Pictures found, as addresses: IndexedDB database `soundtrail-art`.
- The data trail (web build only): three keys in the `meta` store of `listening-stats-v3` ([`storage/data-trail.ts`](../src/shared/storage/data-trail.ts)). `data-trail-entries` keeps every entry of the export in short form, podcasts and private sessions included, so files imported one after another add up and none counts twice. `data-trail` holds the totals counted from them. `data-trail-key` is a random HMAC key that can't be read out. IP addresses are cut before saving (IPv4 to the first two numbers, IPv6 to the first two groups); a code made with that key only says whether the same address comes up again. Nothing is looked up, so an address never becomes a place or a provider. The username and user agent of older exports are not copied. Titles from private sessions are shown only on request.
- The service worker keeps the app's own files (see Build and deploy).

What removes it:

- "Disconnect" deletes a saved connection in both places, everything kept from that source, and the pictures found so far (they are looked up again when a page needs them).
- "Delete Spotify export" removes the plays with their copies, the data trail, the genres and the pictures that were looked up. "Reset" removes everything above except the app's own files.
- **What's new** ([`news.tsx`](../src/web/ui/sources/news.tsx)) holds the last handful of additions. With a new one, add it on top, drop the oldest and set `NEWEST` in [`news-seen.ts`](../src/web/ui/news-seen.ts). The details for a bug report come from [`report-core.ts`](../src/web/ui/report-core.ts): names and keys are taken out there.
- The Settings page exports a JSON backup or the plays as CSV; the Sources page imports both again. The backup holds plays, settings (animations, sound and who you last compared with included) and the data trail's entries (field `trail`: cut addresses and their codes, never the key). On import it never switches on a lookup, the language, another play threshold or a ListenBrainz name to compare with by itself; it asks. The CSV has a last column "Private Session" when any play is private.
- After an import the app asks the browser to keep its storage (`navigator.storage.persist`).

The `listening-stats` names come from the original project and were kept so backups stay compatible.

## Motion

One set of rules for everything that moves, so new pieces feel like the old ones. The code lives in [`fx/`](../src/web/ui/fx/); the brand book has the short version.

**What may move**

- Data, not chrome. Charts, numbers, the calendar and the share card may move. Controls change colour (120 ms). Exceptions: the knob of a switch slides (0.15 s), and the sheet from the bottom of a phone comes up in 0.25 s and follows the finger when dragged down. Menus at a button open without moving.
- Once, or as an answer. A piece plays when 40 px of it come into view (`Enter`, through an `IntersectionObserver`) or when you do something (hover, drag, import, change slide or period). It plays once per visit: coming back to a page shows the finished picture until the data changes. Nothing loops, except loading signs while something actually loads (the "Updating" dots, the load bar and an import's progress bar).
- One showpiece per page: the trail on the connect screen, every play a dot on Home, the story in Your year, the orbit on Artists, "Your trail together" on an artist's page, the ink on Genres, the line of months on a genre's page, the dial on Listening times, the trail on History, the trail of 50 dots on World charts, the two rings on Compare, the single play on Data trail, the card itself on Share. Tracks, Albums, the pages of a song or an album, Sources and Settings have none. Everything else is a short entrance.
- Up and in. Entrances rise or grow from their base and ease out. New motion takes one of the four curves and three times in [`numbers-roll.css`](../src/web/ui/styles/numbers-roll.css): `--ease-glide` (moves to a new place), `--ease-grow` (bars), `--ease-pop` (dots, small overshoot), `--ease-draw` (lines); `--time-short` 0.36 s, `--time-mid` 0.55 s, `--time-long` 0.75 s. In a re-sorted list rows glide to their new place, new ones fade in from the left (`useFlip`). No blur, no gradients, no shadows.
- Mint marks the one thing that matters in the moment (the peak bar, the ring on the latest value). Motion never adds a second Mint mark. The ring you read a chart with is Paper; in a ranking only the biggest climb is Mint.
- No View Transitions: the browser drops every click and scroll until they are over. The page change animates the new page itself ([`page-change.ts`](../src/web/ui/shell/page-change.ts)). A link with `data-fly` takes its picture along into the page and back. The time ruler and the status line stand still when they were there before.

**Timing**

| Piece | Duration | Stagger |
| --- | --- | --- |
| Bars, rows appearing | 0.55 to 0.75 s | 22 to 45 ms per item |
| Bars, list bars and lines going to new values | 0.36 to 0.55 s | none |
| Page change | 0.26 s, the picture 0.3 s | none |
| Lines that draw (week, history, artist) | 0.8 to 1.2 s | with or right after the dots |
| Year trail | 1.45 s walk, then 0.5 s to the biggest month | month by month |
| Hour dial | 1.7 s once round, lands on the strongest hour | 46 ms |
| Home's dots | 1 s to appear, 0.65 s to a new order | spread over 0.22 s and 0.45 s |
| Dots and rings popping in | 0.26 to 0.5 s | 30 to 120 ms |
| Numbers rolling up (`Roll`) | 0.75 s | per digit |
| Device lanes filling | 0.6 s | 45 ms per lane |
| Listening style by month (Your year) | 1.4 s | 60 ms per month |
| Orbit going to new places | 0.6 s; a thrown spin ends within 2 s | none |
| World charts' dots | 0.2 s each, 0.9 s in all | 14 ms per place |
| Compare's rings | 0.75 s to a new distance, 1.1 s at first | none |
| Compare's lines | 0.75 s, about 1.3 s in all | 30 ms per line |
| Slides in Your year | 0.3 s out, 0.45 s in | none |
| Data trail map: another view, a journey | 0.65 s, about 1.3 s | dot by dot |
| Data trail entry printing | 120 ms per line, about 2.1 s | line by line |
| Receipt printing | 140 ms per line, at most 2.2 s | line by line |
| Lineup arriving (preview) | 1.8 s | line by line, headliner last |
| Loading: one dot per page fetched | 0.25 s | none |
| Placeholders taking their colours | 0.24 s | 30 ms, at most 24 |
| Share video | 5 s in total | lists count down, number one from 2.6 s; other cards from 0.65 s to 3.05 s, then the finished card holds |

Keep a whole entrance at about 2 seconds or less (the year trail is done at 2.2 s). `Enter`'s `hold` must be longer than the last delay plus its duration, or the end of the entrance is cut.

**Switches and gates**

- The Animations switch in Settings and the system's reduced-motion setting turn the motion off. Every piece then shows its end state at once. (Three things follow only the system setting, not the switch: the colour change on controls, the knob of a switch, and the logo that draws itself in `index.html` while the app loads. The logo is pure HTML and CSS, and no script has read the switch by then.) In CSS, gate with `@media (prefers-reduced-motion: no-preference)` plus either `:root[data-motion="on"]` or the `.fx-wait`, `.fx-in`, `.fx-done` classes that `Enter` only sets while motion is on. In code, use `useMotion()`.
- Haptics (`haptic()`) belong to the same switch: a single 8 ms tick on page and slide changes and on the highest bar while a finger reads a chart, touch screens only.
- Sound is its own switch and off by default (`sound.ts`). It only answers reading a chart (mouse, finger or arrow keys) and pointing at or picking a country, never plays by itself, and goes to sleep after 3 s.
- Weak devices get a lighter version (`isLite()`, `useLite()`): two cores or fewer, 2 GB of memory or less, Data Saver, or most of 90 frames slower than 40 ms, sampled once 4 s after start (stalls over 250 ms don't count). Short entrances stay. Physics (ink and orbit snap instead of spring, and the ink is computed at half resolution), big staggered grids (`Enter heavy`, the calendar), the page's own entrance, the camera ride on the map and the entrance of Home's dots are skipped. Options says so under Animations.

**Checklist for a new animation**

1. Does it move data or answer an action? If not, leave it still.
2. Does the page already have a showpiece? Then make it a short entrance.
3. Gate it (see above) and check that the end state with motion off is the same picture.
4. Keep it to about 2 seconds and make sure it ends: no `infinite` unless it is a loading sign.
5. Test with the switch off, with `prefers-reduced-motion: reduce`, and on a phone.

## Build and deploy

| Command | Result |
| --- | --- |
| `pnpm build:web` | Production build of the web app in `dist-web/` |
| `pnpm dev:web` | Same, unminified |
| `pnpm lint` | Biome on `src/` and `test/` |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm check:i18n` | Every `t()`/`tn()` text has a line in every language file in `src/shared/i18n/`, with the same placeholders, and no line is unused. It also refuses a normal space before "%" and, in German, between a number and "Plays" and words the app says differently (the list is in the script), and a number written right beside `t("plays")` |
| `pnpm test` | Core tests in `test/`, in four time zones, in English and German; the other languages run `words.test.ts`. One combination: `TEST_TZ=UTC TEST_LANG=de pnpm test` |
| `pnpm test:browser` | After `pnpm build:web`: the built app in real browsers ([`test/browser/`](../test/browser/), Playwright). Once before: `pnpm exec playwright install`. One part of it: `pnpm test:browser motion --project chromium` |
| `pnpm check:size` | After `pnpm build:web`: what a first visit downloads, at most 208.5 kB of script and 26.5 kB of styles (gzip) |
| `node scripts/check-mutations.mjs` | Checks the core tests: breaks one rule of the app at a time, only in the bundle, and expects a test to fail. Takes several minutes and is not part of CI. With parts of file names behind it, only their rules: `node scripts/check-mutations.mjs import zip` |
| `pnpm check` | Lint, type check, `check:i18n`, `pnpm test` and `pnpm build` in one go; run it before a pull request |
| `pnpm build` | The Listening Stats Spicetify app in `dist/` (checked by CI, not deployed) |

Node's version stands in `.node-version`, pnpm's in `package.json` (`packageManager`); CI and Cloudflare read both from there.

`build.mjs --web` bundles `src/web/main.tsx` to `assets/app-[hash].js` and `assets/app-[hash].css`, and every `import()` (the pages, the texts of each language, the video encoder) to `assets/part-*.js`. The fonts also go to `assets/`. It writes those names into `index.html` and the service worker's precache list, copies [`src/web/_headers`](../src/web/_headers), and writes `.nojekyll` for GitHub Pages. A new release has new file names, so no cache can mix old and new files; only `index.html` is revalidated on every visit. The video encoder ([`mp4.ts`](../src/web/ui/mp4.ts), with [Mediabunny](https://github.com/Vanilagy/mediabunny), MPL-2.0) is loaded with the first video and is not in the precache list. Neither are the languages beside English and German: the worker stores the one that is read, and brings it along with the next release.

The service worker ([`sw.js`](../src/web/public/sw.js)) stores a release as a whole and keeps the one before. It asks the network for the page first and takes the stored one after 3 seconds or on a server error. A new release is used from the next page change on ([`update.tsx`](../src/web/ui/shell/update.tsx)), but not while an import runs (`holdUpdate()`).

The version shown in the app and used for release tags is `BRAND.version` in [`src/web/brand.ts`](../src/web/brand.ts) (`0.1.0-beta.1`). `package.json` still says `3.2`, the Listening Stats version, which is why the build prints "Built web v3.2"; that number is also written into exported backups, so it was left alone.

CI ([`ci.yml`](../.github/workflows/ci.yml)) runs lint, type check, `check:i18n`, the core tests, the Spicetify build, the web build and `check:size`. In a job per browser it also runs `test:browser`: every file in `test/browser/` in Chromium, and in Firefox and WebKit a short run through the app, the way Back and the address (`EVERYWHERE` in [`playwright.config.ts`](../playwright.config.ts)). The job runs in Playwright's own image, so whoever raises `@playwright/test` raises the image in `ci.yml` too. Some tests compare with numbers counted by a second program: after changing the test data run `python3 test/expected.py > test/expected.json` (the same for `expected-artist`, `expected-detail`, `expected-genres`, `expected-genre-detail`, `expected-habits` and `expected-online`), then `npx biome check --write test`.

Two places serve the app:

- **soundtrail.jorven.de**: Cloudflare Workers static assets, configured in [`wrangler.jsonc`](../wrangler.jsonc). Cloudflare builds and deploys every push to `main` (set up in the Cloudflare dashboard, not in this repo). Pull requests get a "Workers Builds" check but no preview URL (`preview_urls: false`). The deploy doesn't wait for CI, so merge only when the checks are green, and look at "Workers Builds" on `main` afterwards. `_headers` sets the security headers here. Its `connect-src` and `img-src` name every service the app talks to; a new service needs its host there, otherwise the browser blocks it (`test/headers.test.ts`).
- **hjorven.github.io/soundtrail**: GitHub Pages, from [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) once CI has passed on a push to `main`. GitHub Pages ignores `_headers`.

Publishing a GitHub release runs [`release.yml`](../.github/workflows/release.yml), which attaches `soundtrail-web.zip` with a SHA-256 checksum.

## Code from Listening Stats that the web app doesn't use

`src/extension/` (play tracker), `src/shared/tracker/`, `src/shared/playlists/` and most of `src/app/` belong to the Spicetify app. They still build with `pnpm build`, but nothing in `src/web/` imports them except the state, settings hook, formatting and query cache from `src/app/`. The same goes for `manifest.json` and the Spicetify `deploy` scripts in `package.json`.

## Other files in docs/

- [`brand/brand-book.html`](brand/brand-book.html): logo, colours, type and voice for Soundtrail. [`brand/ux-concepts.html`](brand/ux-concepts.html): the UX concepts the pages are built from.
- `screenshots/`: `home-en.webp`, `home-de.webp` (Home, 1600 x 1310 at double resolution) and `datatrail-map-en.webp`, `datatrail-map-de.webp` (the Data trail's country map) show Soundtrail with sample data and are used in the READMEs.
- `banner.svg`, `hero.webp`: README images, in the app's colours (Night, Paper, Mint).
