<p align="center">
  <img src="docs/banner.svg" alt="Soundtrail: Your listening stats from stats.fm, Last.fm, ListenBrainz or a Spotify export." width="100%">
</p>

<p align="center">
  <a href="https://soundtrail.jorven.de/"><b>Open the app</b></a> ·
  <a href="https://jorven.de">jorven.de</a> ·
  <a href="#run-locally">Run locally</a>
</p>

<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

Your listening stats from stats.fm, Last.fm, ListenBrainz or a Spotify export, in the browser. No account, nothing to install.

Soundtrail is a beta (v0.1.0-beta.1). It is built on [Listening Stats](https://github.com/Xndr2/listening-stats) by Xndr, with its own browser interface and ListenBrainz as an extra source. Found a bug? [Open an issue](https://github.com/hjorven/soundtrail/issues/new/choose) and say which source and browser you used.

<p align="center">
  <img src="docs/screenshots/home-en.webp" alt="Soundtrail's Home page with sample data: the top artist of the last 4 weeks, two sentences about the period and tiles for listening time, plays, artists, tracks, active days, current streak, busiest hour, top genre and skips" width="100%">
</p>

## Sources

- **Spotify export:** Spotify's "Extended streaming history", read inside the browser, as the zip or as its JSON files (Safari unpacks the zip by itself). It has your whole history, so it is the most complete source.
- **ListenBrainz:** just a username, free. Connect Spotify to ListenBrainz once and it records every play from then on.
- **stats.fm:** a public profile.
- **Last.fm:** username and API key. Last.fm now only gives API keys to Last.fm Pro accounts.
- **Sample data:** a made-up history to look around before connecting anything. It stays one click away later.

Soundtrail's own backup (JSON) and spreadsheet (CSV) can be imported again, and so can a backup from Listening Stats. Soundtrail shows one source at a time; it doesn't merge them.

## What it shows

- **Eight periods,** from Today to All time. ListenBrainz offers seven, as it has no rolling 6-month range. The chosen period stays in the link.
- **Home:** your top artist, a few plain sentences about the period, your listening type, and tiles for listening time, plays, artists, tracks, active days, current streak, busiest hour, top genre and skips. Rank arrows show the change against the period before, and an "On this day" shelf shows what you played on this date one, two and five years ago (Spotify export, ListenBrainz and sample data).
- **Tracks, Artists and Albums,** ranked by plays or, where the source records it, by time, plus a page for each artist. **Genres** can be mixed: drag two together to see their combined share.
- **Listening times** by hour and weekday, a calendar of the last 26 weeks and the same weeks as a trail line, each with a table of the exact numbers.
- **History:** your recent plays.
- **Your year:** the year as a story of up to ten slides (listening time, top artist, top five, top track, genres, your busiest hour, the Year Trail with twelve months on one line, and your best days, between an opening and a closing slide). A slide is left out when the source has nothing for it. When last year has plays you can switch to it (Spotify export, Last.fm and sample data), and in January the page opens on the year that just ended.
- **Compare:** how close your listening is to a friend's, through a link or a ListenBrainz username. When the two periods differ, it says so.
- **Data trail:** what else Spotify's export keeps with every play. One play field by field, devices over time, the countries you played from on a map, stays away from home, IP addresses (shown cut off), why plays started and stopped, shuffle, offline and private sessions.
- **Share:** cards for artists, a festival lineup, a till receipt of your top tracks that prints line by line, your listening type, tracks, albums, genres or numbers. Three formats (1080x1920, 1080x1080, 1600x900) and three colour themes, as a picture or as a 5-second video (MP4 or WebM, where the browser can record it). The picture and the caption can be copied too.

<p align="center">
  <img src="docs/screenshots/datatrail-map-en.webp" alt="Data trail, Countries panel with sample data: a map of Europe with the Netherlands in Mint, the other countries played from in grey, and a list with the Netherlands at 94 percent" width="100%">
</p>

### How plays are counted

In a Spotify export, a play is anything you listened to for 30 seconds or longer. stats.fm, Last.fm and ListenBrainz count plays by their own rules. Shorter entries are kept as skips and counted separately, so an import of 43,000 entries can show fewer plays than entries; the import message and the Sources page say how many were skips. Listening time adds up the plays. Podcast episodes and other entries without a song name are left out of a Spotify export.

## Settings

Animations (also turns off the short tick on phones), Sound (off by default, where the browser can play sound: bars play a soft plucked note when you point at them), genre lookups for a Spotify export, covers and artist photos, 24-hour clock, language (follows the browser, English or German) and the first day of the week. Under "Your data": a backup (JSON) or spreadsheet (CSV) of your imported plays, deleting the Spotify export, and a reset of everything Soundtrail keeps in the browser.

Keyboard and screen readers work throughout, and the system's reduced-motion setting is respected. After the first visit the app also opens without a network.

## Privacy

Soundtrail has no server of its own and no account. Your plays, connections and settings stay in your browser (IndexedDB and `localStorage`). A Spotify export is read in the browser and never uploaded.

The browser does talk to other services directly:

- **Your source:** stats.fm, Last.fm or ListenBrainz, with the username (and for Last.fm the API key) you entered.
- **Covers and artist photos** (on by default): Spotify exports, Last.fm and ListenBrainz bring few or no pictures, so Soundtrail looks them up for the items on screen. It sends song, album and artist names to MusicBrainz and then the ids found there to the Cover Art Archive, Wikidata and Wikimedia Commons; Spotify track ids go to Spotify's oEmbed service. When stats.fm is connected or its genre lookup is on, artist photos are searched there first. Never your account, never your listening history as a whole. Results are kept in the browser, so each item is asked at most once a month. To turn it off: **Settings, Options, Load covers and artist photos**. With it off, no new lookups start.
- **Genres for a Spotify export** (off unless stats.fm is connected): artist names go to stats.fm's public search. Switch: **Settings, Options, Look up genres for your Spotify export**.
- **Compare:** the link you share carries your top 50 artists and top 10 genres with their counts, the period and the name you typed. Comparing with a ListenBrainz user asks ListenBrainz for that user's stats. Anyone with the link can read them.

The data trail keeps every entry of your Spotify export in short form in the browser: when it played and for how long, the title, the device, the country, why it started and ended, and the shuffle, skipped, offline and private session switches. That includes podcasts and private sessions; the page shows titles from private sessions only when you ask. This way files imported one after another add up and none counts twice. IP addresses are cut before anything is saved; in place of the full address a scrambled code only shows whether the same one comes up again. The data trail is not part of the backup file. Deleting the Spotify export in Settings removes all of it.

## The hard part

<p align="center">
  <img src="docs/hero.webp" alt="Drawing of four sources sending dots along lines into a record, ringed by 24 bars for the hours of the day" width="100%">
</p>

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
