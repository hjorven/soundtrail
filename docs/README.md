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
| Code | `listenbrainz/` | `statsfm/` | `lastfm/` | `local/`, `src/shared/io/` |

Notes per source:

- **ListenBrainz** ([`client.ts`](../src/shared/providers/listenbrainz/client.ts), [`listenbrainz-provider.ts`](../src/shared/providers/listenbrainz/listenbrainz-provider.ts)). Public reads need no token. The API allows about 30 requests per 10 seconds. The client runs at most 4 at a time and pauses when the `X-RateLimit-Remaining` header gets low. Stats endpoints answer 204 until a user's stats are computed. Precomputed ranges (`this_week`, `this_month`, `month`, `this_year`, `all_time`) are used only when their start date matches the chosen period. Otherwise plays are counted from listens, 1,000 per page, at most 10 pages, and the result is marked partial past that. Stats days are UTC days and periods are local, so a play near midnight can land on the neighbouring day.
- **stats.fm** ([`statsfm/client.ts`](../src/shared/providers/statsfm/client.ts)). Only public profile data, no login. Every period is sent as an explicit `after`/`before` window. Connecting fails with a clear message if the profile hides its stats.
- **Last.fm** ([`lastfm/client.ts`](../src/shared/providers/lastfm/client.ts)). Last.fm reports rate limits as HTTP 200 with error 29. `bodyError` in [`http.ts`](../src/shared/net/http.ts) turns that into a failure so the circuit breaker notices. At most 4 calls run at once. Hour, weekday and calendar data come from paging through scrobbles, 200 per page, at most 15 pages. Since 1 December 2026 Last.fm only accepts API keys whose owner has Last.fm Pro, and the connect screen says so when a key is rejected.
- **Spotify export** ([`formats.ts`](../src/shared/io/formats.ts), [`zip.ts`](../src/shared/io/zip.ts), [`import.ts`](../src/shared/io/import.ts)). Reads `Streaming_History_Audio_*.json` (and older `endsong_*.json`) from the zip with the browser's `DecompressionStream`, no zip library. Limits: 300 MB per file, 200 entries, 200 MB per unpacked entry, 2 GB unpacked in total. The same import also takes one of those JSON files on its own, CSV play history from Listening Stats and JSON backups. A play counts as a duplicate when the same track already has a play starting within 90 seconds. Imported tracks and albums have no covers, so the UI shows initials.

All HTTP goes through `getJson` in [`http.ts`](../src/shared/net/http.ts) (ListenBrainz has its own fetch for the 204 case). It adds a 15-second timeout, typed errors (`offline`, `rate-limited`, `auth` and so on) and a circuit breaker per host: after 3 failures in a row the host is left alone for a minute.

## Storage

Everything stays in the browser:

- Connections and settings: `localStorage`, keys starting with `listening-stats:`.
- A copy of the stats.fm and Last.fm connection (including the Last.fm API key) and the active source: IndexedDB database `listening-stats-credentials` ([`credential-mirror.ts`](../src/shared/storage/credential-mirror.ts)). Listening Stats added it because some Spotify updates cleared `localStorage`; it is restored from there at startup.
- Imported plays: IndexedDB database `listening-stats-v3`.
- Removing a source in the app deletes its saved connection in both places.
- The Sources page exports a JSON backup (plays and settings) or the plays as CSV, and imports both again.

The `listening-stats` names come from the original project and were kept so backups stay compatible.

## Build and deploy

| Command | Result |
| --- | --- |
| `pnpm build:web` | Production build of the web app in `dist-web/` |
| `pnpm dev:web` | Same, unminified |
| `pnpm lint` | Biome on `src/` |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm build` | The Listening Stats Spicetify app in `dist/` (checked by CI, not deployed) |

`build.mjs --web` bundles `src/web/main.tsx` to `app.js` and `app.css` (the font goes to `assets/` with a hashed name), copies `index.html` and [`src/web/_headers`](../src/web/_headers), and writes `.nojekyll` for GitHub Pages.

The version shown in the app and used for release tags is `BRAND.version` in [`src/web/brand.ts`](../src/web/brand.ts) (`0.1.0-beta.1`). `package.json` still says `3.2`, the Listening Stats version, which is why the build prints "Built web v3.2"; that number is also written into exported backups, so it was left alone.

There are no automated tests yet. CI ([`ci.yml`](../.github/workflows/ci.yml)) runs lint, type check and the Spicetify build.

Two places serve the app:

- **soundtrail.jorven.de**: Cloudflare Workers static assets, configured in [`wrangler.jsonc`](../wrangler.jsonc). Cloudflare builds and deploys every push to `main` (set up in the Cloudflare dashboard, not in this repo). Pull requests get a "Workers Builds" check but no preview URL (`preview_urls: false`). `_headers` sets the security headers here. Its `connect-src` and `img-src` must allow outside `https:` hosts, otherwise the browser blocks every source and cover.
- **hjorven.github.io/soundtrail**: GitHub Pages, from [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) on pushes to `main` and `beta`. GitHub Pages ignores `_headers`.

Publishing a GitHub release runs [`release.yml`](../.github/workflows/release.yml), which attaches `soundtrail-web.zip` with a SHA-256 checksum.

## Code from Listening Stats that the web app doesn't use

`src/extension/` (play tracker), `src/shared/tracker/`, `src/shared/playlists/` and most of `src/app/` belong to the Spicetify app. They still build with `pnpm build`, but nothing in `src/web/` imports them except the state, settings hook, formatting and query cache from `src/app/`. The same goes for `manifest.json` and the Spicetify `deploy` scripts in `package.json`.

## Other files in docs/

- [`brand/brand-book.html`](brand/brand-book.html): logo, colours, type and voice for Soundtrail. [`brand/ux-concepts.html`](brand/ux-concepts.html): the UX concepts the pages are built from.
- `screenshots/`: images of the original Listening Stats desktop app, not of Soundtrail.
- `banner.svg`, `hero.webp`: README images.
