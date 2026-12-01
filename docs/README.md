# Soundtrail documentation

Soundtrail is a browser-only listening statistics app. This documentation covers the web build and its development workflow; it does not describe a Spicetify or Spotify desktop app.

## Links

- [Project README](../README.md): overview and development setup
- [Live web app](https://hjorven.github.io/soundtrail/)
- [Source project credit](https://github.com/Xndr2/listening-stats): the MIT-licensed project Soundtrail is based on

## Repository structure

| Path | Purpose |
|---|---|
| `src/web` | Browser entry point, HTML shell, and browser compatibility shim |
| `src/app` | Dashboard interface and app views |
| `src/shared` | Shared providers, storage, settings, and utilities |
| `src/extension` | Reference/inherited desktop integration code; not part of the Soundtrail web app build |
| `docs/screenshots` | Documentation images |
| `build.mjs` | Build logic, including the static web build |
| `.github/workflows/pages.yml` | GitHub Pages build and deployment workflow |

## Web build

Soundtrail is developed and published as a static browser app. `pnpm build:web` bundles the web entry point and writes the deployable site to `dist-web/`.

The GitHub Pages workflow installs dependencies with the pnpm lockfile, runs `pnpm build:web`, checks the generated files, and deploys `dist-web/`.

## Development workflow

1. Install dependencies with `pnpm install`.
2. Run `pnpm dev:web` to iterate on the web app.
3. Run `pnpm lint` and `pnpm typecheck` to check changes.
4. Run `pnpm build:web` to verify the production web build.

Generated `dist/` and `dist-web/` directories are build output, not source documentation.

## Documentation conventions

- Describe Soundtrail as a web app; do not present inherited desktop or Spicetify code as a Soundtrail feature.
- Keep project links pointed to `hjorven/soundtrail` and credit `Xndr2/listening-stats` only as the source project.
- Verify documented commands against `package.json` and `build.mjs` after build changes.
