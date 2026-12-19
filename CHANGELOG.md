# Changelog

## Unreleased

### New
- **Data trail:** a page for what else Spotify's export keeps with every play: the device, the country, the IP address, why the play started and stopped, shuffle, offline and private session. It shows one entry line by line, then devices over time, countries, stays away from home, networks and reasons. The file is read in the browser as before. Only totals are saved, addresses are cut before saving, and "Delete Spotify export" removes them again. An export you imported earlier needs to be imported once more ([#18](https://github.com/hjorven/soundtrail/pull/18)).

### Changed
- **Data trail, countries as a map:** the countries are a map now instead of bars, with each country as a flat shape. The country with most plays is Mint, the others you played from are grey, and the map frames them, so a year in Europe shows Europe. Hover or tap a country for its share and plays; the first six stand beside the map with their share and light up together with it. Countries too small to see, such as Malta or Monaco, get a dot. The map is drawn from Natural Earth in the app, nothing is loaded from a map service.
- Notices (sample data, the beta note, the year recap) are plain panels now, without the Mint stripe down the side. A form error shows as a thicker Ember border on the field instead of a bar beside it.

### Fixed
- On wide screens (about 1900 px and up) the lines under the top artist on Home were squeezed into a narrow column, one word per line: the page margin was taken from their maximum width.
- Share cards cut long names short ("The Lantern Cl…") although a slightly smaller size fits them. Names now shrink to about three fifths before they are cut.
- In Settings, "Language" and "Week starts on" sat 2 px to the right of the other options.
- The artist page said "plays" in English in the German version.
- On phones, the "Artists" back link and the narrow number chips on Share are now big enough to tap (44 px).
- soundtrail.jorven.de could not reach any source: its Content-Security-Policy blocked requests to stats.fm, Last.fm and ListenBrainz and hid every cover ([#5](https://github.com/hjorven/soundtrail/pull/5)).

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
- Imported Spotify history shows initials instead of track and album covers.
- Tracking, auto playlists and likes need the Spotify desktop app and are not part of the web version.

Thanks to Xndr for the groundwork. Not affiliated with Spotify.

## Before Soundtrail

Soundtrail is a fork of [Listening Stats](https://github.com/Xndr2/listening-stats). Its history up to v3.2 is kept there.
