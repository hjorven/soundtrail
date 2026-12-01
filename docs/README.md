# Soundtrail documentation

This directory contains developer documentation and project assets.

## User overview

- [README](../README.md): installation, features, and basic usage
- [Web app](https://hjorven.github.io/soundtrail/): browser-only dashboard
- [Releases](https://github.com/hjorven/soundtrail/releases): downloadable Spicetify bundles

## Repository structure

| Path | Purpose |
|---|---|
| `src/app` | Main React dashboard and Spotify custom-app UI |
| `src/extension` | Desktop-only background tracking and Spotify integration |
| `src/shared` | Providers, storage, settings, playlists, and shared utilities |
| `src/web` | Browser entry point and web-only Spicetify shim |
| `docs/screenshots` | Documentation images |
| `build.mjs` | Desktop, web, watch, and deployment build logic |
| `install.sh` | macOS/Linux installer |
| `install.ps1` | Windows PowerShell installer |

## Build modes

### Desktop custom app

`npm run build` creates a `dist/` directory containing:

- `manifest.json`
- `index.js`
- `style.css`
- `extension.js`

The app bundle reuses Spotify/Spicetify's React instance. The extension is intentionally built without React imports because it runs during Spotify startup.

### Browser build

`npm run build:web` creates `dist-web/`. The browser build bundles React and replaces the subset of Spotify APIs used by the UI with a web shim.

The desktop-only extension is not included in the web build.

## Development workflow

1. Install dependencies with `npm install`.
2. Run `npm run typecheck` and `npm run lint` for fast checks.
3. Use `npm run dev:web` for browser-development iteration.
4. Use `npm run dev` plus Spicetify for desktop integration work.
5. Finish with `npm run check`.

## Desktop live development

After Spicetify is configured for development, run:

```bash
npm run watch:deploy
```

For a one-time copy and apply cycle:

```bash
npm run deploy
```

Do not commit generated `dist/` or `dist-web/` output unless that is an intentional product change.

## Documentation conventions

- Keep links pointed to `hjorven/soundtrail`.
- Distinguish clearly between browser-only features and Spotify desktop features.
- Update installation instructions when release asset names or build output change.
- Verify commands against `package.json` and `build.mjs` after build-script changes.
