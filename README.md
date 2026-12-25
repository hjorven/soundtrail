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
  <img src="docs/screenshots/home-en.webp" alt="Soundtrail's Home page with sample data: the time ruler, the top artist of the last 4 weeks, two sentences about the period, every play as a dot by date, and tiles for listening time, plays, artists, tracks, active days, current streak, busiest hour, top genre and skips" width="100%">
</p>

## Sources

- **Spotify export:** Spotify's "Extended streaming history", read inside the browser, as the zip or as its JSON files (Safari unpacks the zip by itself). Drop the files or the unpacked folder anywhere in the window. It has your whole history, so it is the most complete source.
- **ListenBrainz:** just a username, free. Connect Spotify to ListenBrainz once and it records every play from then on. Up to 10,000 plays in a period are counted one by one, up to now and in your time zone. Above that Soundtrail shows ListenBrainz's own statistics and says how old they are and whether plays from an import are still missing or deleted ones still in there; their days begin at midnight UTC.
- **Spotify export and ListenBrainz together:** one switch on Sources adds the plays that only ListenBrainz has to your export, and every play counts once. ListenBrainz doesn't record listening time, so the joined history counts plays only; switched off, the time of your export is back.
- **stats.fm:** a public profile.
- **Last.fm:** username and API key. Last.fm now only gives API keys to Last.fm Pro accounts.
- **Sample data:** a made-up history to look around before connecting anything. It stands still until you reload the page and stays one click away later.

Soundtrail's own backup (JSON) and spreadsheet (CSV) can be imported again, and so can a backup from Listening Stats. Soundtrail shows one source at a time; it doesn't merge them.

## What it shows

- **Eight periods,** from Today to All time, on every page with a period. ListenBrainz offers seven, as it has no rolling 6-month range. With a Spotify export, Last.fm or the sample data you can also pick any days: drag along the **time ruler**, a line of your whole history at the top of the page. The chosen period stays in the link.
- **Home:** your top artist, a few plain sentences about the period that open to show the numbers behind them, your listening style, and tiles for listening time, plays, artists, tracks, active days, current streak, busiest hour, top genre and skips. With a Spotify export or the sample data, **every play is a dot** you can order by date, time of day or artist. "On this day" shows up to three earlier years in which you played something on today's date (Spotify export, Last.fm and sample data; ListenBrainz looks at the last five years), and now and then a milestone (Spotify export and sample data). Each of those days can be shared as a card.
- **Tracks, Artists and Albums,** ranked by plays or, where the source records it, by time, with arrows for the change against the period before. Every song, artist and album has a page. With a Spotify export or the sample data an artist's page shows your trail together, from the first play to now. The ten top artists circle around you: the closer, the more you play them. Tracks can be narrowed to what is new and what moved up (Spotify export, stats.fm and sample data, when there is a period before).
- **Genres** can be mixed: drag two together to see their combined share. A genre's share is its part of all plays, and an artist can have several genres, so the shares can add up to more than 100%. stats.fm without Plus only gives the order, so the tiles show ranks there. Every genre has a page with its share, songs and artists, and with a Spotify export or the sample data also a line of its months.
- **Listening times:** the day as a dial of 24 hours, an average per weekday, a calendar of 26 weeks and the same weeks as a trail line, each with a table of the exact numbers. A period under two weeks is too short for a pattern, so the dial and the weekdays then measure the 28 days that end with it and name them. With a Spotify export or the sample data, one button shows the time before.
- **History:** your latest plays, up to 500, as a trail. With a Spotify export or the sample data it shows the pauses in between, with the other sources how far apart two plays are.
- **Your year:** the year as a story: listening time and how it compares with last year, top artist, top five, who was new, top track, genres, your busiest hour, the Year Trail with twelve months on one line, your biggest days and, with a Spotify export or the sample data, your listening style month by month. Tap, swipe or use the arrow keys. A slide is left out when the source has nothing for it. You can switch to every year with plays (Spotify export, Last.fm and sample data), and in January the page opens on the year that just ended.
- **World charts:** what the people on stats.fm play most, with your own plays beside every entry. No stats.fm account needed. Only its users are counted, not the whole world.
- **Copy list:** Tracks, Artists, Albums, Genres and World charts as plain text, for a message or a note.
- **Compare:** how close your listening is to a friend's, through a link or a ListenBrainz username, or to your own in another period. It always counts plays, not listening time. A line for every artist you share shows both places. When the two periods differ, it says so.
- **Data trail:** what else Spotify's export keeps with every play. One play field by field, the months you used each device, the countries you played from on a map, stays away from home, IP addresses (shown cut off), why plays started and stopped, shuffle, offline and private sessions.
- **Share:** cards for your artists, everything at a glance, a festival lineup, a till receipt of your top tracks that prints line by line, a tour through the months of a year (Spotify export, Last.fm and sample data), your listening style as a figure drawn from your numbers, a day from an earlier year, tracks, albums, genres or numbers. Three formats (1080x1920, 1080x1080, 1600x900) and three colour themes, as a picture or as a 5-second video (MP4 where the browser can encode it, otherwise what it can record). The picture and the caption can be copied too.

Charts can be read with the mouse, a finger or the arrow keys.

<p align="center">
  <img src="docs/screenshots/datatrail-map-en.webp" alt="Data trail, Countries panel with sample data: a map of Europe with the Netherlands in Mint, the other countries played from in grey, and a list with the Netherlands at 94 percent" width="100%">
</p>

### How plays are counted

In a Spotify export, a play is anything you listened to for 30 seconds or longer. stats.fm, Last.fm and ListenBrainz count plays by their own rules. Shorter entries are kept as skips and counted separately, so an import of 43,000 entries can show fewer plays than entries; the report after the import and the Sources page say how many were skips. Listening time adds up the plays. Podcast episodes, music videos and other entries without a song name are left out of a Spotify export. A song counts by title and artist, so its single and its album version are one song. When an export ends in the middle of a day, the time before is counted up to the same point too, so the missing hours don't look like a drop. Plays from private sessions count unless you switch that off in Settings.

## Settings

Under "Options": language (follows the browser: English, German, Spanish, French, Italian, Dutch, Polish or Portuguese), 24-hour clock, first day of the week, Animations (also turns off the short tick on phones), Sound (off by default: charts play a soft plucked note while you read them) and whether private sessions count. "What's new" lists the latest additions. "What leaves this device" lists every service with what it gets, and has the switches for genre lookups and for covers and artist photos. Under "Your data": a backup (JSON) or spreadsheet (CSV) of your imported plays, deleting the Spotify export, and a reset of everything Soundtrail keeps in the browser.

Keyboard and screen readers work throughout, and the system's reduced-motion setting is respected. After the first visit the app also opens without a network.

## Privacy

Soundtrail has no server of its own and no account. Your plays, connections and settings stay in your browser (IndexedDB and `localStorage`). A Spotify export is read in the browser and never uploaded.

The browser does talk to other services directly:

- **Your source:** stats.fm, Last.fm or ListenBrainz, with the username (and for Last.fm the API key) you entered and the period you look at. stats.fm also gets your time zone, so hours and days fit your clock. If you join ListenBrainz with a Spotify export, it is asked for all your plays there; they are copied into this browser and deleted when you switch that off, disconnect ListenBrainz or delete the export.
- **Covers and artist photos** (on by default): Spotify exports, Last.fm and ListenBrainz bring few or no pictures, so Soundtrail looks them up for the items on screen. It sends song, album and artist names to MusicBrainz and then the ids and file names found there to the Cover Art Archive, Wikidata and Wikimedia Commons; Spotify track ids go to Spotify's oEmbed service. When stats.fm is connected or its genre lookup is on, artist photos are searched there first. When several artists share a name, up to five of their album names go to MusicBrainz too. Never your account, never your listening history as a whole. Results are kept in the browser, and what wasn't found is asked again after a month at the earliest, unless you press "Search again". To turn it off: **Settings, What leaves this device, Load covers and artist photos**. Running lookups then stop and no new ones start; pictures already found stay and still load from their servers.
- **Genres for a Spotify export** (off unless stats.fm is connected): the names of the artists you played go to stats.fm's public search. Switch: **Settings, What leaves this device, Look up genres for your Spotify export**.
- **Pictures:** every picture on a page loads from the server it lies on (Spotify, stats.fm, Last.fm, the Cover Art Archive or Wikimedia), which sees your IP address like any website.
- **World charts:** opening the page asks stats.fm for the chart you see (kind and period), without an account. Which of its entries you know is worked out in your browser.
- **Compare:** the link you share carries your top 50 artists and top 10 genres with their counts (with a Spotify export the genres only once all artists have been looked up), the period with its first and last day (from stats.fm without Plus the order of the artists instead of counts), the name you typed and, where it applies, a note that the numbers are sample data or that ListenBrainz wasn't done counting. Anyone with the link can read them. Comparing with a ListenBrainz user asks ListenBrainz for that user's stats, again whenever you change the period; the name is remembered in your browser. If you open someone's link before you have plays of your own, their name is kept until you have seen the comparison.

Results from stats.fm, Last.fm and ListenBrainz are kept in the browser as copies (at most 150), so you can read the last state offline.

The data trail keeps every entry of your Spotify export in short form in the browser: when it played and for how long, the title, the device, the country, why it started and ended, and the shuffle, skipped, offline and private session switches. That includes podcasts and private sessions; the page shows titles from private sessions only when you ask. This way files imported one after another add up and none counts twice. IP addresses are cut before anything is saved; in place of the full address a scrambled code only shows whether the same one comes up again. The backup file (JSON) from Settings contains all of this too, with the addresses cut in the same way, and who you last compared with (the name or the link), so keep it somewhere safe. Deleting the Spotify export in Settings removes the plays, the data trail and the genres and covers looked up for them. Who you last compared with stays until you press "Compare with someone else" or reset Soundtrail.

## The hard part

<p align="center">
  <img src="docs/hero.webp" alt="Drawing of four sources sending dots along lines into a record, ringed by 24 bars for the hours of the day" width="100%">
</p>

Getting four APIs to fill the same dashboard. Each one fails differently. Last.fm reports rate limits as HTTP 200 with error code 29, so they used to count as successes while the hour, weekday and calendar widgets fired about 45 calls at once. Now at most 4 Last.fm calls run at a time and the hour and weekday widgets share one walk through the scrobbles ([`lastfm/client.ts`](src/shared/providers/lastfm/client.ts)). ListenBrainz answers 204 while it hasn't computed someone's stats yet, and its "this week" stats can still describe last week for about a day. So [`listenbrainz-provider.ts`](src/shared/providers/listenbrainz/listenbrainz-provider.ts) counts the raw listens itself, up to 10 pages of 1,000. Only above that does it take the stats, after checking that their range starts where the chosen period starts, and the page says how old they are. Every source implements the same small interface in [`types.ts`](src/shared/providers/types.ts), one method per widget. A source that can't answer a question leaves the method out, and the page shows a different widget in that slot.

## Tech stack

- TypeScript and React 18, bundled with esbuild ([`build.mjs`](build.mjs))
- Plain CSS with a self-hosted font (Figtree, OFL)
- No backend: IndexedDB and `localStorage` in the browser
- Hosting: Cloudflare Workers static assets at soundtrail.jorven.de, plus a GitHub Pages copy at [hjorven.github.io/soundtrail](https://hjorven.github.io/soundtrail/)
- Biome for linting, `tsc` for type checks

## Run locally

Requirements: Node.js 22 and pnpm. The exact versions stand in `.node-version` and in `package.json` under `packageManager`.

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
pnpm check:size
```

`pnpm check` runs lint, type check, the check of the translations (`pnpm check:i18n`, every UI text needs a line in each language file under `src/shared/i18n/`), the core tests (`pnpm test`) and the Spicetify build. `pnpm check:size` fails when a first visit would have to download too much. CI runs the same steps.

## Project structure

```text
soundtrail/
├── src/web/             Soundtrail itself: entry point, HTML shell, browser UI in ui/
├── src/web/shim.ts      Stand-in for the Spicetify global, so the shared code runs in a browser
├── src/shared/          Data layer from Listening Stats: providers, storage, import, periods
├── src/app/             The Listening Stats desktop dashboard; the web UI reuses its state and query cache
├── src/extension/       Spicetify play tracker from Listening Stats, not part of the web build
├── test/                Core tests, run in four time zones, in English and German, and a short part in every language
├── scripts/             Check of the translations, size check, a check of the core tests (check-mutations.mjs) and the generator for the world map data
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
