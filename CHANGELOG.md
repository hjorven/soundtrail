# Changelog

## Unreleased

### New
- **Your year:** the current year as a story of up to ten slides (listening time, top artist, top five, top track, genres, your hours, the Year Trail and your best days). Move with taps, arrow keys or the progress bar; nothing advances on its own. In December a notice on Home points to it ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **Sample data:** a made-up history with invented artists, so every page can be tried before connecting anything ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **Compare:** how close your listening is to a friend's, through a link that carries your top artists or a ListenBrainz username ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **Artist pages** with plays per month and the artist's tracks in your top 100 ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **Rank changes** against the period before, an "On this day" shelf, and a listening type with plain sentences on Home ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **New connect screen** with a three-step Spotify export guide and a sample data button. The period stays in the link (`?period=`), and the app opens without a network once loaded ([#7](https://github.com/hjorven/soundtrail/pull/7)).
- **German:** the whole interface in German. It follows the browser language and can be switched under Settings, Options, Language ([#9](https://github.com/hjorven/soundtrail/pull/9)).
- **Share cards:** a festival lineup ([#7](https://github.com/hjorven/soundtrail/pull/7)) and a till receipt of your top tracks that prints line by line ([#10](https://github.com/hjorven/soundtrail/pull/10), [#16](https://github.com/hjorven/soundtrail/pull/16)). Every card can be saved as a 5-second video (MP4 or WebM, where the browser can record it) ([#11](https://github.com/hjorven/soundtrail/pull/11)).
- **After an import** the number of added plays rolls up, and a trail of dots lights up once ([#12](https://github.com/hjorven/soundtrail/pull/12)).
- **Sound:** an optional switch (off by default). Bars play a soft plucked note when you point at them, taller bars sound higher ([#13](https://github.com/hjorven/soundtrail/pull/13)).
- **Week by week:** Listening times shows the last 26 weeks as a trail line, dots before the chosen period and a solid line for it ([#14](https://github.com/hjorven/soundtrail/pull/14)).
- **Phones** give a short tick when you change page or slide, where the browser supports it ([#15](https://github.com/hjorven/soundtrail/pull/15)).
- **Weak devices** get a lighter version of the motion, and `docs/README.md` has a written motion guideline ([#17](https://github.com/hjorven/soundtrail/pull/17)).
- **Data trail:** a page for what else Spotify's export keeps with every play: the device, the country, the IP address, why the play started and stopped, shuffle, offline and private session. It shows one entry line by line, then devices over time, countries, stays away from home, networks and reasons. The file is read in the browser as before. Totals, up to 12 example entries and two short track lists are saved, addresses are cut before saving, and "Delete Spotify export" removes them again. An export you imported earlier needs to be imported once more ([#18](https://github.com/hjorven/soundtrail/pull/18)).
- **Settings** have their own page: Animations, Sound, genre lookups, covers and artist photos, 24-hour clock, language, first day of the week, backup, deleting the export and reset ([#22](https://github.com/hjorven/soundtrail/pull/22)).
- **Covers and artist photos** for Spotify imports, Last.fm and ListenBrainz. The browser looks them up by name at Spotify oEmbed, stats.fm (when allowed), MusicBrainz, the Cover Art Archive, Wikidata and Wikimedia Commons, for the first 50 items of each list, and keeps them in the browser. A switch in Settings turns this off. Genre lookups through stats.fm now also work for imported artists ([#28](https://github.com/hjorven/soundtrail/pull/28)). Turning the switch off now also drops lookups that were still waiting.
- **Your year for last year:** when last year has plays you can switch to it (Spotify export, Last.fm and sample data), and in January the page opens on the year that just ended, with its banner and share cards ([#31](https://github.com/hjorven/soundtrail/pull/31)).

### Changed
- The connect screen says what the cover lookup sends where (names to MusicBrainz, song ids to Spotify, pictures from the Cover Art Archive and Wikimedia) and that Settings can turn it off; "everything stays in your browser" now reads "keeps your plays in your browser".
- **Plays mean the same everywhere:** in a Spotify export a play is 30 seconds or longer. Sidebar, Sources and the import message count plays and name the skips separately, the Plays tile says so, and listening time adds up plays only ([#31](https://github.com/hjorven/soundtrail/pull/31)).
- Rank by time shows the time on artist and album cards and weighs the artist orbit by time; Compare says when the two periods differ; the streak is called "Current streak" and ends today or yesterday ([#31](https://github.com/hjorven/soundtrail/pull/31)).
- **Data trail, countries as a map:** the countries are a map now instead of bars, with each country as a flat shape. The country with most plays is Mint, the others you played from are grey, and the map frames them, so a year in Europe shows Europe. Hover or tap a country for its share and plays; the first six stand beside the map with their share and light up together with it. Countries too small to see, such as Malta or Monaco, get a dot. The map is drawn from Natural Earth in the app, nothing is loaded from a map service ([#26](https://github.com/hjorven/soundtrail/pull/26), [#27](https://github.com/hjorven/soundtrail/pull/27)).
- Notices (sample data, the beta note, the year recap) are plain panels now, without the Mint stripe down the side. A form error shows as a thicker Ember border on the field instead of a bar beside it ([#19](https://github.com/hjorven/soundtrail/pull/19), [#20](https://github.com/hjorven/soundtrail/pull/20)).
- Sources and Settings lay out their cards in a grid on wide screens ([#22](https://github.com/hjorven/soundtrail/pull/22)).
- Several files can be picked or dropped at once, for example the JSON files Safari unpacks from the zip ([#25](https://github.com/hjorven/soundtrail/pull/25)).
- `app.js` and `app.css` have hashed file names, so a browser or cache can no longer pair new code with old styles after a release ([#24](https://github.com/hjorven/soundtrail/pull/24)).
- Every sample artist's picture has its dot trail pointing the same way ([#21](https://github.com/hjorven/soundtrail/pull/21)).

### Fixed
- From the review of 19 December: several Spotify JSON files build one data trail from all of them; a file with only podcasts or videos gives a clear error instead of a stuck connect screen; "Look up with stats.fm" works; a play back home ends a journey; the receipt shows exactly the chosen number of items; no stale "No plays" right after an import; errors say Soundtrail instead of Listening Stats ([#31](https://github.com/hjorven/soundtrail/pull/31)).
- From a pass over every page against the brand book: #1's distance bar is Mint again, boxes on Panel pages are Raised, an artist page highlights Artists in the navigation, genre names start with a capital ([#23](https://github.com/hjorven/soundtrail/pull/23)).
- From code reviews, interaction tests and an accessibility scan: in All time every artist counted as new; stats.fm active days were off by one; a play threshold of 0 s became 30 s on import; disconnecting the active account left an empty page; Reset left some keys behind; Copy image failed in Safari; heading order ([#25](https://github.com/hjorven/soundtrail/pull/25)).
- From a click-through of every page, period, language and screen size: share cards in Square and Wide no longer overlap or leave space, Your year fits the screen with Back and Next always visible, charts fill their cards, the source menu is no longer hidden behind the tab bar on phones, long names hyphenate instead of breaking at a random letter, and "under 1%" replaces "0%" ([#29](https://github.com/hjorven/soundtrail/pull/29)).
- On wide screens (about 1900 px and up) the lines under the top artist on Home were squeezed into a narrow column, one word per line: the page margin was taken from their maximum width ([#27](https://github.com/hjorven/soundtrail/pull/27), [#29](https://github.com/hjorven/soundtrail/pull/29)).
- Share cards cut long names short ("The Lantern Cl…") although a slightly smaller size fits them. Names now shrink to about three fifths before they are cut ([#26](https://github.com/hjorven/soundtrail/pull/26)).
- In Settings, "Language" and "Week starts on" sat 2 px to the right of the other options ([#26](https://github.com/hjorven/soundtrail/pull/26)).
- The artist page said "plays" in English in the German version ([#19](https://github.com/hjorven/soundtrail/pull/19), [#20](https://github.com/hjorven/soundtrail/pull/20)).
- On phones, the "Artists" back link and the narrow number chips on Share are now big enough to tap (44 px) ([#19](https://github.com/hjorven/soundtrail/pull/19)).
- soundtrail.jorven.de could not reach any source: its Content-Security-Policy blocked requests to stats.fm, Last.fm and ListenBrainz and hid every cover ([#5](https://github.com/hjorven/soundtrail/pull/5)).

### Docs and hosting
- soundtrail.jorven.de is served by Cloudflare Workers and deployed on every push to `main` ([#2](https://github.com/hjorven/soundtrail/pull/2), [#4](https://github.com/hjorven/soundtrail/pull/4)).
- README rewritten: sources, what each page shows, how plays are counted, settings, and a privacy section that says which names go to which service for covers and genres and how to turn that off. Real screenshots of Home and the country map, banner and drawing in the app's colours ([#30](https://github.com/hjorven/soundtrail/pull/30) and the follow-up).
- The docs are in English in the jorven.de layout ([#6](https://github.com/hjorven/soundtrail/pull/6)), with a German README ([#8](https://github.com/hjorven/soundtrail/pull/8)).

## v0.1.0-beta.1 (1 December 2026)

First beta. Soundtrail shows your listening stats in the browser, with nothing to install. It is built on [Listening Stats](https://github.com/Xndr2/listening-stats) by Xndr and has its own interface.

This is a beta: it works, but expect rough edges. The release has the built web app as `soundtrail-web.zip`; unpack it and serve the folder with any static web server.

### New
- **Runs in any browser,** on desktop and phone. No Spotify desktop app, no Spicetify.
- **ListenBrainz** as a free source: just your username, no API key. Connect Spotify to ListenBrainz once and it records every play.
- **stats.fm, Last.fm and Spotify export** work as before. A Last.fm profile link or a key with spaces around it can be pasted as is.
- **New connect screen.** Pick your source, and the logo's trail fills in as you type and runs home when you are connected.
- **Home** with your top artist, the numbers for the period, artists, tracks, albums, genres and listening times.
- **Genres you can mix:** drag two genres together to see their combined share.
- **Artist orbit:** your top ten around you, closer means more plays.
- **Listening times** by hour and weekday and a 26-week calendar, each with a table of the exact numbers.
- **Share cards** for artists, tracks, albums, genres or numbers, in story, square or wide, in three colours, with a caption to copy.
- **Keyboard and screen reader support** throughout, and an Animations switch that turns all motion off.

### Fixed
- A stats.fm profile with private stats now says so when you connect, instead of showing an empty page.
- Rhythm charts for "Today" and "This week" no longer show a single bar; short periods use the last 4 weeks and say so.

### Known gaps
- ListenBrainz has no listening time, genres or artist photos, and no "Last 6 months". Its yearly stats can lag behind.
- Imported Spotify history shows initials instead of track and album covers. (Fixed since: covers and artist photos are looked up, see Unreleased and [#28](https://github.com/hjorven/soundtrail/pull/28).)
- Tracking, auto playlists and likes need the Spotify desktop app and are not part of the web version.

Thanks to Xndr for the groundwork. Not affiliated with Spotify.

## Before Soundtrail

Soundtrail is a fork of [Listening Stats](https://github.com/Xndr2/listening-stats). Its history up to v3.2 is kept there.
