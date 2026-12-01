<<<<<<< HEAD
# Changelog
=======
# Soundtrail v0.1.0-beta.1
First beta. Soundtrail shows your listening stats in the browser, with nothing to install. It is built on [Listening Stats](https://github.com/Xndr2/listening-stats) by Xndr and has its own interface.

This is a beta: it works, but expect rough edges. The zip below is the built web app; unpack it and serve the folder with any static web server.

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
- Imported Spotify history shows initials instead of covers.
- Tracking, auto playlists and likes need the Spotify desktop app and are not part of the web version.

Thanks to Xndr for the groundwork. Not affiliated with Spotify.

---

Below: the changelog of Listening Stats, which Soundtrail is built on.

# Listening Stats v3.2
Important update!
>>>>>>> feat/web-version

## Soundtrail beta

Soundtrail is a browser-only listening statistics app published with GitHub Pages.

- The web app is built from `src/web` and deployed as a static site.
- Supports listening data sources including ListenBrainz, stats.fm, Last.fm, and Spotify history imports.
- The original [Xndr2/listening-stats](https://github.com/Xndr2/listening-stats) project is acknowledged as the source/reference.

Soundtrail is not a Spicetify app. Any desktop integration code retained in the repository is not part of the Soundtrail web app.
