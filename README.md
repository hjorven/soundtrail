# Soundtrail

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Web app](https://img.shields.io/badge/web-app-blue)](https://hjorven.github.io/soundtrail/)

**Soundtrail** is a privacy-friendly listening statistics dashboard for **Spotify**, **stats.fm**, **Last.fm**, and local tracking. It runs as a Spicetify custom app or as a browser-only web app.

> **Beta:** Soundtrail is under active development. Features and saved data formats may change.

## Web app

Open the hosted web app:

**https://hjorven.github.io/soundtrail/**

The web app requires no Spotify desktop client or Spicetify installation. It can use:

- A public **stats.fm** profile
- A **Last.fm** username and API key
- Spotify Extended Streaming History exports
- JSON or CSV backups exported from the app

All data is processed in the browser and remains on the device unless it is sent to an external provider by a user-configured integration.

Desktop-only features are not available in the web app, including background local tracking, auto playlists, Spotify liked-song actions, and the Spotify context menu.

## Spicetify app

The desktop version integrates with Spotify through [Spicetify](https://spicetify.app/) and can provide richer, real-time features:

- Track, artist, album, and genre rankings
- Listening by hour, weekday, and week
- 26-week listening heatmaps
- Local listening history without an account
- stats.fm and Last.fm connections
- Automatic Spotify playlists
- Shareable track and artist cards
- Spotify streaming-history import and JSON/CSV backup
- Current-track play counts and trend insights

## Installation

### Linux and macOS

```bash
curl -fsSL https://raw.githubusercontent.com/hjorven/soundtrail/main/install.sh | bash
```

Do not run the installer with `sudo`. The script installs Spicetify for the current user when needed.

### Windows (PowerShell)

Run from a normal, non-administrator PowerShell:

```powershell
irm https://raw.githubusercontent.com/hjorven/soundtrail/main/install.ps1 | iex
```

The installers download the latest stable release, install it in the user Spicetify `CustomApps` directory, apply Spicetify configuration, and attempt automatic recovery if Spotify's backup data is stale.

Prerelease builds can be selected explicitly:

```bash
LISTENING_STATS_PRERELEASE=1 curl -fsSL https://raw.githubusercontent.com/hjorven/soundtrail/main/install.sh | bash
```

A prerelease is only selected if it is newer than the newest stable release.

### Manual installation

Download `listening-stats.zip` from the [GitHub Releases](https://github.com/hjorven/soundtrail/releases) page and extract it to your Spicetify custom-app directory. The resulting folder must contain `manifest.json`, `index.js`, `style.css`, and `extension.js`, then run:

```bash
spicetify config custom_apps listening-stats
spicetify apply
```

## Development

### Requirements

- Node.js with npm or pnpm
- Spicetify CLI for desktop testing
- Spotify desktop client for app deployment

### Setup

```bash
npm install
npm run typecheck
npm run lint
```

Or, if pnpm is preferred:

```bash
pnpm install
pnpm typecheck
pnpm lint
```

### Commands

| Command | Purpose |
|---|---|
| `npm run build` | Build the Spicetify app into `dist/` |
| `npm run build:prod` | Build a production Spicetify bundle |
| `npm run build:web` | Build the browser app into `dist-web/` |
| `npm run dev` | Watch and rebuild the Spicetify app |
| `npm run dev:web` | Build and watch the browser app |
| `npm run deploy` | Build and copy the app to Spicetify |
| `npm run deploy:files` | Copy an existing build to Spicetify |
| `npm run lint` | Run Biome checks |
| `npm run typecheck` | Run the TypeScript compiler |
| `npm run check` | Run lint, typecheck, and a build |

A local web build can be served with any static file server:

```bash
npm run build:web
python3 -m http.server 8080 --directory dist-web
```

Before submitting changes, run:

```bash
npm run check
```

For repository layout and web-development details, see [the documentation](docs/README.md).

## Contributing

Contributions are welcome. For bug reports or feature requests, open an issue on GitHub.

1. Fork the repository.
2. Create a focused feature or fix branch.
3. Run `npm run check` before opening a pull request.
4. Describe behavior changes and include screenshots for UI work.

## Credits

Soundtrail is based on **Xndr2/listening-stats** and is distributed under the MIT License.

## License

This project is licensed under the [MIT License](LICENSE).
