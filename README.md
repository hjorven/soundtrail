<p align="center">
  <img src="docs/banner.svg" alt="Soundtrail: Your listening stats from stats.fm, Last.fm, ListenBrainz or a Spotify export." width="100%">
</p>

<p align="center">
  <a href="https://soundtrail.jorven.de/"><b>Open the app</b></a> ·
  <a href="https://jorven.de">jorven.de</a> ·
  <a href="#run-locally">Run locally</a>
</p>

<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

Your listening stats from stats.fm, Last.fm, ListenBrainz or a Spotify export.

Soundtrail is a beta (v0.1.0-beta.1). It is built on [Listening Stats](https://github.com/Xndr2/listening-stats) by Xndr, with its own browser interface and ListenBrainz as an extra source. Found a bug? [Open an issue](https://github.com/hjorven/soundtrail/issues/new/choose) and say which source and browser you used.

<p align="center">
  <img src="docs/hero.webp" alt="Drawing of four sources sending dots along lines into a record, ringed by 24 bars for the hours of the day" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/home-en.webp" alt="Soundtrail's Home page with sample data: the top artist of the last 4 weeks, three sentences about the period and tiles for listening time, plays, artists, tracks, active days, streak, busiest hour, top genre and skips" width="100%">
</p>

## Features

- Four sources: ListenBrainz (username only), stats.fm (public profile), Last.fm (username and API key; Last.fm now only gives API keys to Last.fm Pro accounts) and Spotify's "Extended streaming history", read inside the browser as the zip or its JSON files. Soundtrail's own backup (JSON) and spreadsheet (CSV) can be imported again, and so can a backup from Listening Stats. Sample data lets you look around before connecting anything.
- Eight periods, from Today to All time. ListenBrainz offers seven, as it has no rolling 6-month range.
- Thirteen pages: Home, Your year, Tracks, Artists, Albums, Genres, Listening times, History, Compare, Share, Sources, Data trail and Settings, plus a page for each artist.
- Your year: the current year as a story of up to ten slides (listening time, top artist, top five, top track, genres, your hours, the Year Trail with twelve months on one line, and your best days, between an opening and a closing slide). A slide is left out when the source has nothing for it, so a Spotify export without genres has nine.
- Data trail: what else Spotify's export keeps with every play. Devices over time, countries on a map and stays away from home, IP addresses (shown cut off), why plays started and stopped, shuffle, offline and private sessions. Saved in the browser are totals, up to 12 example entries for the panel that shows a single play, the up to five tracks you played most in private sessions, and the up to five you skipped most.
- Compare: how close your listening is to a friend's, through a link that carries your top artists or a ListenBrainz username. Nothing goes through a server.
- Rank changes against the period before, an "On this day" shelf, and a listening type with plain sentences on Home.
- Listening times by hour and weekday, plus a calendar of the last 26 weeks and the same weeks as a trail line (dots before the chosen period, a solid line for it), each with a table of the exact numbers.
- Share cards for artists, a festival lineup, a till receipt of your top tracks that prints line by line, your listening type, tracks, albums, genres or totals in three formats (1080x1920, 1080x1080, 1600x900) and three colour themes, as a picture or as a 5-second video (MP4 or WebM, where the browser can record it). The picture and the caption can also be copied.
- Covers and artist photos that the source doesn't bring (Spotify export, Last.fm, ListenBrainz), looked up by name. Settings has a switch for it.
- Opens without a network once loaded, and the chosen period stays in the link.
- No account and no server of its own. Connections are saved in `localStorage`, imported plays in IndexedDB, and requests go straight from the browser to the source.
- Settings: Animations, Sound, genre lookups for a Spotify export, covers and artist photos, 24-hour clock, language and the first day of the week. Below that a backup (JSON) or spreadsheet (CSV) of your imported plays, deleting the Spotify export, and a reset of everything Soundtrail keeps in the browser.
- In English and German: it follows the browser language, and Settings, Options, Language switches it.
- Keyboard and screen reader support, and an Animations switch that turns all motion off.
- An optional Sound switch (off by default): bars play a soft plucked note when you point at them, taller bars sound higher.

## The hard part

Getting four APIs to fill the same dashboard. Each one fails differently. Last.fm reports rate limits as HTTP 200 with error code 29, so they used to count as successes while the hour, weekday and calendar widgets fired about 45 calls at once. Now at most 4 Last.fm calls run at a time and the hour and weekday widgets share one walk through the scrobbles ([`lastfm/client.ts`](src/shared/providers/lastfm/client.ts)). ListenBrainz answers 204 while it hasn't computed someone's stats yet, and its "this week" stats can still describe last week for about a day. So [`listenbrainz-provider.ts`](src/shared/providers/listenbrainz/listenbrainz-provider.ts) checks where each stats range starts and, if it doesn't match the chosen period, counts the plays from raw listens instead (up to 10 pages of 1,000, marked as partial beyond that). Every source implements the same small interface in [`types.ts`](src/shared/providers/types.ts), one method per widget. A source that can't answer a question leaves the method out, and the page shows a different widget in that slot.

## Tech stack

- TypeScript and React 18, bundled with esbuild ([`build.mjs`](build.mjs))
- Plain CSS with a self-hosted font (Figtree, OFL)
- No backend: IndexedDB and `localStorage` in the browser
- Hosting: Cloudflare Workers static assets at soundtrail.jorven.de, plus a GitHub Pages copy at [hjorven.github.io/soundtrail](https://hjorven.github.io/soundtrail/)
- Biome for linting, `tsc` for type checks

## Run locally

Requirements: Node.js 22 and pnpm.

```bash
git clone https://github.com/hjorven/soundtrail.git
cd soundtrail
pnpm install
pnpm build:web
python3 -m http.server 8000 -d dist-web
```

Then open http://localhost:8000. Use `pnpm dev:web` for a development build without minifying, and run the checks before a pull request:

```bash
pnpm check
pnpm build:web
```

`pnpm check` runs lint, type check, the German text check (`pnpm check:i18n`, every UI text needs a line in `src/shared/i18n/de.ts`) and the Spicetify build. CI runs the same steps and then builds the web app.

## Project structure

```text
soundtrail/
├── src/web/             Soundtrail itself: entry point, HTML shell, browser UI in ui/
├── src/web/shim.ts      Stand-in for the Spicetify global, so the shared code runs in a browser
├── src/shared/          Data layer from Listening Stats: providers, storage, import, periods
├── src/app/             The Listening Stats desktop dashboard; the web UI reuses its state and query cache
├── src/extension/       Spicetify play tracker from Listening Stats, not part of the web build
├── scripts/             i18n check and the generator for the world map data
├── docs/                Developer notes, brand book, README images
├── build.mjs            esbuild script; --web writes the site to dist-web/
└── install.sh, .ps1     Left over from Listening Stats: they install the Listening Stats Spicetify app, not Soundtrail
```

More detail on the data flow and each source: [docs/README.md](docs/README.md).

## Credits

Soundtrail started as a fork of [Listening Stats](https://github.com/Xndr2/listening-stats) by [Xndr](https://github.com/Xndr2), a Spicetify app for the Spotify desktop client. The stats.fm and Last.fm providers, local storage, the history import and most of `src/shared/` and `src/app/` come from there. Soundtrail adds the browser interface in `src/web/`, the ListenBrainz provider and the fixes listed in the [changelog](CHANGELOG.md). Not affiliated with Spotify, stats.fm, Last.fm or ListenBrainz.

## License

Released under the [MIT License](LICENSE), copyright Xndr, as inherited from Listening Stats.

---

<p align="center"><sub>Made in Berlin by <a href="https://jorven.de">Jorven</a></sub></p>
