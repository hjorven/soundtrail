# Soundtrail developer notes

How the web app is put together, what each source can and can't do, and how it gets deployed. For setup commands see the [project README](../README.md#run-locally).

## From source to page

1. [`src/web/main.tsx`](../src/web/main.tsx) imports [`shim.ts`](../src/web/shim.ts) first. The shared code was written for Spicetify and reads a global `Spicetify` object. The shim provides React, a toast, the clipboard and links that open the Spotify web player. Everything Spotify-internal (player, Liked Songs, playlists) stays undefined, and the code already treats that as "not available on this client".
2. The UI in [`src/web/ui/`](../src/web/ui/) asks the active provider one small question per widget through hooks in [`data.ts`](../src/web/ui/data.ts). Results go through the query cache from `src/app/query/`. Switching periods keeps the old numbers on screen, marked as updating, until the new ones arrive.
3. The provider ([`src/shared/providers/`](../src/shared/providers/)) turns that question into API calls, or into a query on imported plays for the local source.

The contract is [`types.ts`](../src/shared/providers/types.ts): `summary`, `topTracks`, `topArtists`, `topAlbums`, `topGenres`, `recent`, `hourly`, `weekday`, `daily` and `playCount`. A provider that can't answer one leaves the method out. `supports(provider, name)` tells the UI to show something else instead.

## Sources

| | ListenBrainz | stats.fm | Last.fm | Spotify export |
| --- | --- | --- | --- | --- |
| Needs | Username | Public profile | Username and API key | The zip from Spotify |
| Periods | 7 (no "Last 6 months") | 8 | 8 | 8 |
| Listening time | No | Yes | No | Yes |
| Rank by minutes | No | stats.fm Plus only | No | Yes |
| Play counts per item | Yes | stats.fm Plus only | Yes | Yes |
| Genres | No | Yes | No | Looked up on request through stats.fm's public search (only artist names are sent) |
| Covers and artist photos | Covers yes, photos looked up | Yes | Looked up (Last.fm only sends a placeholder) | Looked up |
| Code | `listenbrainz/` | `statsfm/` | `lastfm/` | `local/`, `src/shared/io/` |

**Covers** ([`art.ts`](../src/shared/enrichment/art.ts), [`with-art.ts`](../src/shared/enrichment/with-art.ts)). The web build fills in pictures a source didn't bring, only for the first 50 items of a list on screen, straight from the browser: covers of songs and albums with a Spotify track id through Spotify's oEmbed endpoint, otherwise a MusicBrainz search by name and the Cover Art Archive. Artist photos come from stats.fm's search by exact name when stats.fm is allowed, otherwise from MusicBrainz and the image Wikidata lists (Wikimedia Commons). MusicBrainz gets at most one request a second. Results and misses are kept in the IndexedDB database `soundtrail-art`, misses are asked again after 30 days, and the reset deletes it. The setting "Load covers and artist photos" (on by default) turns all of it off. An item with no match keeps its initial.

Notes per source:

- **ListenBrainz** ([`client.ts`](../src/shared/providers/listenbrainz/client.ts), [`listenbrainz-provider.ts`](../src/shared/providers/listenbrainz/listenbrainz-provider.ts)). Public reads need no token. The API allows about 30 requests per 10 seconds. The client runs at most 4 at a time and pauses when the `X-RateLimit-Remaining` header gets low. Stats endpoints answer 204 until a user's stats are computed. Precomputed ranges (`this_week`, `this_month`, `month`, `this_year`, `all_time`) are used only when their start date matches the chosen period. Otherwise plays are counted from listens, 1,000 per page, at most 10 pages, and the result is marked partial past that. Stats days are UTC days and periods are local, so a play near midnight can land on the neighbouring day.
- **stats.fm** ([`statsfm/client.ts`](../src/shared/providers/statsfm/client.ts)). Only public profile data, no login. Every period is sent as an explicit `after`/`before` window. Connecting fails with a clear message if the profile hides its stats.
- **Last.fm** ([`lastfm/client.ts`](../src/shared/providers/lastfm/client.ts)). Last.fm reports rate limits as HTTP 200 with error 29. `bodyError` in [`http.ts`](../src/shared/net/http.ts) turns that into a failure so the circuit breaker notices. At most 4 calls run at once. Hour, weekday and calendar data come from paging through scrobbles, 200 per page, at most 15 pages. Since 1 December 2026 Last.fm only accepts API keys whose owner has Last.fm Pro, and the connect screen says so when a key is rejected.
- **Spotify export** ([`formats.ts`](../src/shared/io/formats.ts), [`zip.ts`](../src/shared/io/zip.ts), [`import.ts`](../src/shared/io/import.ts)). Reads `Streaming_History_Audio_*.json` (and older `endsong_*.json`) from the zip with the browser's `DecompressionStream`, no zip library. Limits: 300 MB per file, 200 entries, 200 MB per unpacked entry, 2 GB unpacked in total. The same import also takes one of those JSON files on its own, CSV play history from Listening Stats and JSON backups. A play counts as a duplicate when the same track already has a play starting within 90 seconds. Imported files have no covers and no artist ids, so pictures are looked up (see Covers below). The same files hold more than the play: the device, the country, the IP address, why a play started and ended, shuffle, offline and private session. The web build counts these into the data trail while it imports ([`data-trail.ts`](../src/shared/io/data-trail.ts)). For that it also reads `Streaming_History_Video_*.json`, which add no plays. What is kept of it is listed under Storage.

All HTTP goes through `getJson` in [`http.ts`](../src/shared/net/http.ts) (ListenBrainz has its own fetch for the 204 case). It adds a 15-second timeout, typed errors (`offline`, `rate-limited`, `auth` and so on) and a circuit breaker per host: after 3 failures in a row the host is left alone for a minute.

## Storage

Everything stays in the browser:

- Connections and settings: `localStorage`, keys starting with `listening-stats:`.
- A copy of the stats.fm and Last.fm connection (including the Last.fm API key) and the active source: IndexedDB database `listening-stats-credentials` ([`credential-mirror.ts`](../src/shared/storage/credential-mirror.ts)). Listening Stats added it because some Spotify updates cleared `localStorage`; it is restored from there at startup.
- Imported plays: IndexedDB database `listening-stats-v3`.
- The data trail (web build only): one record of totals, about 13 KB, under the key `data-trail` in the `meta` store of `listening-stats-v3` ([`storage/data-trail.ts`](../src/shared/storage/data-trail.ts)). It holds counts per device, country, network and reason, the stays away from the home country, and up to 12 sample entries. IP addresses are cut before saving (IPv4 to the first two numbers, IPv6 to the first two groups); whole addresses are only counted while the file is read. Nothing is looked up, so an address never becomes a place or a provider. There is no log per play, and the username and user agent of older exports are not copied. Plays from private sessions are never sample entries; their five most played titles are kept and shown only on request. The record is in no backup file, "Delete Spotify export" and "Reset" remove it, and an export imported before the page existed has no trail until it is imported once more.
- Removing a source in the app deletes its saved connection in both places.
- The Settings page exports a JSON backup (plays and settings) or the plays as CSV; the Sources page imports both again.

The `listening-stats` names come from the original project and were kept so backups stay compatible.

## Motion

One set of rules for everything that moves, so new pieces feel like the old ones. The code lives in [`fx.tsx`](../src/web/ui/fx.tsx); the brand book has the short version.

**What may move**

- Data, not chrome. Charts, numbers, the calendar and the share card may move. Controls change colour (120 ms); the one exception is the knob of a switch, which slides (0.15 s).
- Once, or as an answer. A piece plays when it first comes into view (`Enter`, through an `IntersectionObserver`) or when you do something (hover, drag, import, change slide). Nothing loops, except loading signs while something actually loads (the "Updating" dots, the load bar and an import's progress bar).
- One showpiece per page: the ink on Genres, the orbit on Artists, the trail on the connect screen, the story in Your year, the single play on Data trail. Everything else is a short entrance.
- Up and in. Entrances rise or grow from their base and ease out, most with a small overshoot (for example `cubic-bezier(0.3, 1.4, 0.5, 1)`); lines that draw use `cubic-bezier(0.4, 0, 0.2, 1)`. New rows in a re-sorted list slide in from the left (`useFlip`). No blur, no gradients, no shadows.
- Mint marks the one thing that matters in the moment (the peak bar, the ring on the latest value). Motion never adds a second Mint mark.

**Timing**

| Piece | Duration | Stagger |
| --- | --- | --- |
| Bars, rows | 0.6 to 0.75 s | 22 to 45 ms per item |
| Lines that draw (year trail, week trail) | 0.8 to 1.6 s | with or right after the dots |
| Dots and rings popping in | 0.26 to 0.5 s | 30 to 120 ms |
| Numbers rolling up (`Roll`) | 0.7 s | per digit |
| Receipt printing | 140 ms per line, at most 2.2 s | line by line |
| Data trail entry printing | 120 ms per line, about 2.1 s | line by line |
| Share video | 5 s in total | content from 0.65 s to about 3.6 s, then the finished card holds |

Keep a whole entrance at about 2 seconds or less (the year trail's ring, the longest, lands at 2.3 s). `Enter`'s `hold` must be longer than the last delay plus its duration, or the end of the entrance is cut.

**Switches and gates**

- The Animations switch in Settings and the system's reduced-motion setting turn the motion off. Every piece then shows its end state at once. (Two small things follow only the system setting: colour transitions on controls and the trail on the connect screen, which shows before Options exist.) In CSS, gate with `@media (prefers-reduced-motion: no-preference)` plus either `:root[data-motion="on"]` or the `.fx-wait`, `.fx-in`, `.fx-done` classes that `Enter` only sets while motion is on. In code, use `useMotion()`.
- Haptics (`haptic()`) belong to the same switch: a single 8 ms tick on page and slide changes, touch screens only.
- Sound is its own switch and off by default (`sound.ts`). It only answers a hover.
- Weak devices get a lighter version (`isLite()`, `useLite()`): two cores or fewer, 2 GB of memory or less, Data Saver, or most of 90 frames slower than 40 ms, sampled once 4 s after start (stalls over 250 ms don't count). Short entrances stay. Physics (ink and orbit snap instead of spring, and the ink is computed at half resolution), big staggered grids (`Enter heavy`, the calendar) and the page crossfade are skipped. Options says so under Animations.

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
| `pnpm lint` | Biome on `src/` |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm check:i18n` | Every `t()`/`tn()` text has a German line in `src/shared/i18n/de.ts`, and no German line is unused |
| `pnpm check` | Lint, type check, `check:i18n` and `pnpm build` in one go; run it before a pull request |
| `pnpm build` | The Listening Stats Spicetify app in `dist/` (checked by CI, not deployed) |

`build.mjs --web` bundles `src/web/main.tsx` to `assets/app-[hash].js` and `assets/app-[hash].css` (the font also goes to `assets/` with a hashed name), writes those names into `index.html` and the service worker's precache list, copies [`src/web/_headers`](../src/web/_headers), and writes `.nojekyll` for GitHub Pages. A new release has new file names, so no cache can mix old and new files; only `index.html` is revalidated on every visit.

The version shown in the app and used for release tags is `BRAND.version` in [`src/web/brand.ts`](../src/web/brand.ts) (`0.1.0-beta.1`). `package.json` still says `3.2`, the Listening Stats version, which is why the build prints "Built web v3.2"; that number is also written into exported backups, so it was left alone.

There are no automated tests yet. CI ([`ci.yml`](../.github/workflows/ci.yml)) runs lint, type check, `check:i18n`, the Spicetify build and the web build, and checks that the built files exist.

Two places serve the app:

- **soundtrail.jorven.de**: Cloudflare Workers static assets, configured in [`wrangler.jsonc`](../wrangler.jsonc). Cloudflare builds and deploys every push to `main` (set up in the Cloudflare dashboard, not in this repo). Pull requests get a "Workers Builds" check but no preview URL (`preview_urls: false`). `_headers` sets the security headers here. Its `connect-src` and `img-src` must allow outside `https:` hosts, otherwise the browser blocks every source and cover.
- **hjorven.github.io/soundtrail**: GitHub Pages, from [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) on pushes to `main` and `beta`. GitHub Pages ignores `_headers`.

Publishing a GitHub release runs [`release.yml`](../.github/workflows/release.yml), which attaches `soundtrail-web.zip` with a SHA-256 checksum.

## Code from Listening Stats that the web app doesn't use

`src/extension/` (play tracker), `src/shared/tracker/`, `src/shared/playlists/` and most of `src/app/` belong to the Spicetify app. They still build with `pnpm build`, but nothing in `src/web/` imports them except the state, settings hook, formatting and query cache from `src/app/`. The same goes for `manifest.json` and the Spicetify `deploy` scripts in `package.json`.

## Other files in docs/

- [`brand/brand-book.html`](brand/brand-book.html): logo, colours, type and voice for Soundtrail. [`brand/ux-concepts.html`](brand/ux-concepts.html): the UX concepts the pages are built from.
- `screenshots/`: `home-en.webp`, `home-de.webp` (Home, 1600 x 1000) and `datatrail-map-en.webp`, `datatrail-map-de.webp` (the Data trail's country map) show Soundtrail with sample data and are used in the READMEs. The other images show the original Listening Stats desktop app, not Soundtrail.
- `banner.svg`, `hero.webp`: README images, in the app's colours (Night, Paper, Mint).
